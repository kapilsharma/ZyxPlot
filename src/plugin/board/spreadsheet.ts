/**
 * A board as a spreadsheet (#18): card titles laid out on the board's grid, for
 * sharing with people who don't use Zyx Plot. Note text never goes out.
 *
 *  - One header row per column level (Part ▸ Chapter …), then the row of column
 *    names. A group's label sits over the first of its columns; CSV can't merge
 *    cells, so the rest of its span is left blank.
 *  - One row per board row, with its name in the first column. A "Group" column
 *    comes first when any exported row is in a row group.
 *  - Each card's title sits in the first exported column of its span. Two or more
 *    cards in one cell are joined there, one per line.
 *
 * The Manuscript row is always left out: its cells are prose, not titles. Row
 * and column groups are exported expanded, whatever is collapsed on the board.
 *
 * Pure: no Obsidian API, so the tests drive it directly and the Excel writer
 * (#19) can reuse the grid.
 */
import type { Board, Project } from '@shared/types'
import type { BoardData } from '@shared/ipc'
import { isManuscriptCard } from '@shared/manuscript'
import { levelLabel, rowLabel } from '@shared/project'
import {
  buildColumnLayout,
  buildRowLayout,
  timelinePositions,
  withCardFilters,
  withFilters
} from '@renderer/components/board/grid-utils'

/** A sheet: rows of cells, every row the same length. */
export type Sheet = string[][]

/** What the board view is filtering right now (the filter bar, see BoardUi). */
export interface BoardFilters {
  rowFilter: Set<string>
  colFilter: Set<string>
  statusFilter: Set<string>
  progressFilter: Set<string>
  /** Status ids the project defines, so an unknown status counts as "none". */
  statusIds: Set<string>
}

/**
 * The board to export. `filters` given: what the board shows now, with its
 * hidden rows and columns, row-kind toggles and filter bar. `null`: everything
 * on the board.
 */
export function boardForExport(data: BoardData, filters: BoardFilters | null): Board {
  const board = data.board
  if (!filters) {
    return { ...board, hiddenRows: [], hiddenCols: [], hidePlotRows: false, hideCharacterRows: false }
  }
  return withCardFilters(
    withFilters(board, filters.rowFilter, filters.colFilter),
    data.notes,
    filters.statusIds,
    filters.statusFilter,
    filters.progressFilter
  )
}

type Labels = Pick<Project, 'rowLabel' | 'timelineLabel' | 'timelineLevelLabels'>

/** Lay `board` (from {@link boardForExport}) out as a sheet of card titles. */
export function buildBoardSheet(data: BoardData, board: Board, project: Labels): Sheet {
  const expanded: Board = { ...board, collapsedColGroups: [], collapsedRowGroups: [] }
  const cols = buildColumnLayout(expanded, data.timeline, data.colGroups)
  const rows = buildRowLayout(expanded, data.characters).lines.flatMap((l) => (l.kind === 'row' ? [l] : []))

  const withGroup = rows.some((r) => r.group !== null)
  const lead = withGroup ? 2 : 1
  const width = lead + cols.slots.length
  const blank = (): string[] => new Array<string>(width).fill('')

  const sheet: Sheet = []
  // Column levels: one row per depth, its level name just left of the columns.
  cols.headersByDepth.forEach((headers, depth) => {
    const line = blank()
    line[lead - 1] = levelLabel(project, depth)
    for (const h of headers) line[lead + h.startIndex] = h.node.label
    sheet.push(line)
  })
  const names = blank()
  if (withGroup) names[0] = 'Group'
  names[lead - 1] = rowLabel(project)
  cols.slots.forEach((slot, i) => {
    if (slot.kind === 'col') names[lead + i] = slot.unit.label
  })
  sheet.push(names)

  const positions = timelinePositions(data.timeline, data.colGroups)
  const titleOf = new Map(data.notes.flatMap((n) => (n.uid ? [[n.uid, n] as const] : [])))
  for (const row of rows) {
    const line = blank()
    if (withGroup) line[0] = row.group ?? ''
    line[lead - 1] = row.char.name
    const cells = new Map<number, string[]>()
    const cards = board.cards
      .filter((c) => c.rowId === row.char.id && !isManuscriptCard(c))
      .map((card, i) => ({ card, i, start: Math.min(pos(positions, card.colStart), pos(positions, card.colEnd)) }))
      .sort((a, b) => a.start - b.start || a.i - b.i)
    for (const { card } of cards) {
      const slot = firstSlot(card.colStart, card.colEnd, positions, cols.slotOfUnit, data.timeline)
      if (slot === null) continue
      const note = titleOf.get(card.noteUid)
      const title = note?.title?.trim() || (note?.image ? '(image)' : '(untitled)')
      const list = cells.get(slot)
      if (list) list.push(title)
      else cells.set(slot, [title])
    }
    for (const [slot, titles] of cells) line[lead + slot] = titles.join('\n')
    sheet.push(line)
  }
  return sheet
}

const pos = (positions: Map<string, number>, id: string): number => positions.get(id) ?? Number.POSITIVE_INFINITY

/** The first exported column within a card's span, or null when all of it is hidden. */
function firstSlot(
  colStart: string,
  colEnd: string,
  positions: Map<string, number>,
  slotOfUnit: Map<string, number>,
  timeline: BoardData['timeline']
): number | null {
  const a = positions.get(colStart)
  const b = positions.get(colEnd)
  if (a == null || b == null) return null
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  let best: number | null = null
  for (const unit of timeline) {
    const p = positions.get(unit.id)
    const slot = slotOfUnit.get(unit.id)
    if (p == null || slot == null || p < lo || p > hi) continue
    if (best === null || slot < best) best = slot
  }
  return best
}

/**
 * Excel and Sheets read a cell starting with `=`, `+`, `-` or `@` as a formula,
 * so a title like "- Opening" would show as an error (and a crafted one could
 * run). A leading apostrophe makes it plain text.
 */
function asText(cell: string): string {
  return /^[=+\-@]/.test(cell) ? `'${cell}` : cell
}

function quoted(cell: string, delimiter: string): string {
  return cell.includes('"') || cell.includes('\n') || cell.includes('\r') || cell.includes(delimiter)
    ? `"${cell.replace(/"/g, '""')}"`
    : cell
}

/** CSV as spreadsheets expect it: CRLF between rows, quotes doubled inside quoted cells. */
export function toCsv(sheet: Sheet): string {
  return sheet.map((row) => row.map((c) => quoted(asText(c), ',')).join(',')).join('\r\n') + '\r\n'
}

/** Tab-separated, for the clipboard. A tab inside a title becomes a space. */
export function toTsv(sheet: Sheet): string {
  return sheet.map((row) => row.map((c) => quoted(asText(c.replace(/\t/g, ' ')), '\t')).join('\t')).join('\n') + '\n'
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * An HTML table, for the clipboard: Excel and Google Sheets both paste it as
 * cells and keep a cell's several titles on separate lines. The `mso-` styles
 * are Excel's: without `mso-data-placement` a `<br>` starts a new row, and
 * `mso-number-format` stops a title like "1/2" turning into a date.
 */
export function toHtmlTable(sheet: Sheet): string {
  const rows = sheet
    .map((row) => `<tr>${row.map((c) => `<td style="mso-number-format:'\\@'">${escapeHtml(c).replace(/\n/g, '<br style="mso-data-placement:same-cell">')}</td>`).join('')}</tr>`)
    .join('')
  return `<table>${rows}</table>`
}
