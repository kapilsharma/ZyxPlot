import type { Board, Card, Character, ColumnGroup, Note, Place, Project, TimelineUnit } from '@shared/types'
import { timelineLevelLabels } from '@shared/project'
import { isCalendarRow, isPlotRow } from '@shared/types'
import { buildColumnTree, orderedLeaves } from '@shared/columns'
import { normalizeProgress } from '@shared/cardProgress'
import { knownPlaceIds, placeIcon } from '@shared/places'
import { withRowGroup } from '@shared/pool'
import {
  MANUSCRIPT_ROW_ID,
  cellKey,
  isManuscriptCard,
  manuscriptCells,
  type ManuscriptCell
} from '@shared/manuscript'
import { actSpans, type BoardStructure, type ColumnRange } from '@shared/structure'

// Every column function takes the board's `colGroups` last, defaulting to none: a
// flat board (no groups) is the common case and is the same walk with nothing to
// descend into. The column order is the tree's depth-first walk (Issue #104), not
// a sort on `order` — that number is only meaningful among siblings.

/** Columns visible on a board, in display order, minus hidden. */
export function visibleColumns(
  board: Board,
  timeline: TimelineUnit[],
  colGroups: ColumnGroup[] = []
): TimelineUnit[] {
  return orderedLeaves(colGroups, timeline).filter((u) => !board.hiddenCols.includes(u.id))
}

/** Full column order as id→position, used to resolve spans across hidden cols. */
export function timelinePositions(
  timeline: TimelineUnit[],
  colGroups: ColumnGroup[] = []
): Map<string, number> {
  return new Map(orderedLeaves(colGroups, timeline).map((u, i) => [u.id, i]))
}

/** Ordered column ids (low→high), for width-preserving moves/resizes. */
export function orderedColumnIds(timeline: TimelineUnit[], colGroups: ColumnGroup[] = []): string[] {
  return orderedLeaves(colGroups, timeline).map((u) => u.id)
}

/**
 * The board's cast, in display order — `rowOrder` first, then the rest by name.
 *
 * Membership is `board.members` when set. `null` means a board written before
 * v0.6.0, where having a character file *was* being on the board, so it keeps
 * that meaning: everyone. Hidden rows are still members — hiding is temporary,
 * not-a-member is "this character isn't in this story".
 */
export function boardMembers(board: Board, characters: Character[]): Character[] {
  const allowed = board.members
  const pool = allowed ? characters.filter((c) => allowed.includes(c.id)) : characters

  const byId = new Map(pool.map((c) => [c.id, c]))
  const seen = new Set<string>()
  const ordered: Character[] = []
  for (const id of board.rowOrder) {
    const c = byId.get(id)
    if (c) {
      ordered.push(c)
      seen.add(id)
    }
  }
  const rest = pool.filter((c) => !seen.has(c.id)).sort((a, b) => a.name.localeCompare(b.name))
  return [...ordered, ...rest]
}

/** The row groups on this board, in no particular order (#164). */
export function rowGroupNames(board: Board, characters: Character[]): string[] {
  const names = new Set<string>()
  for (const c of boardMembers(board, characters)) if (c.group) names.add(c.group)
  return [...names]
}

/**
 * Each column group's depth — 0 for a top-level group (a Novel), 1 for a group
 * under it (a Chapter), and so on (#164). Read through the column tree so a
 * broken or cyclic parent lands where the board draws it.
 */
export function colGroupDepths(colGroups: ColumnGroup[]): Map<string, number> {
  const tree = buildColumnTree(colGroups, [])
  return new Map(colGroups.map((g) => [g.id, tree.depthOf({ kind: 'node', id: g.id })]))
}

/** The depths that hold at least one column group, shallowest first (#164). */
export function colGroupLevels(colGroups: ColumnGroup[]): number[] {
  return [...new Set(colGroupDepths(colGroups).values())].sort((a, b) => a - b)
}

/**
 * The menu text for collapsing the column groups at each depth (#164), named by
 * the project's column levels: "Collapse Novel", "Collapse Chapter". A depth the
 * levels don't name (it would borrow the leaf's label, e.g. "Chapter" for what
 * is really an Act) falls back to plain wording.
 */
export function columnLevelItems(
  project: Pick<Project, 'timelineLabel' | 'timelineLevelLabels'> | undefined,
  levels: number[]
): { depth: number; label: string }[] {
  const names = project ? timelineLevelLabels(project) : []
  return levels.map((depth) => {
    const named = depth < names.length - 1 ? names[depth] : undefined
    const label = named
      ? `Collapse ${named}`
      : levels.length === 1
        ? 'Collapse all columns'
        : `Collapse level ${depth + 1}`
    return { depth, label }
  })
}

/** The board with every row group collapsed, or every one expanded (#164). */
export function withAllRowGroups(board: Board, characters: Character[], collapse: boolean): Board {
  return { ...board, collapsedRowGroups: collapse ? rowGroupNames(board, characters) : [] }
}

/**
 * The board's columns shown at one group level (#164): every group at `depth`
 * collapsed and every other group open, so "Collapse Chapter" shows one column
 * per chapter even if a Novel above was folded. `null` opens every group.
 */
export function withColumnsAtLevel(board: Board, colGroups: ColumnGroup[], depth: number | null): Board {
  if (depth === null) return { ...board, collapsedColGroups: [] }
  const depths = colGroupDepths(colGroups)
  return { ...board, collapsedColGroups: colGroups.filter((g) => depths.get(g.id) === depth).map((g) => g.id) }
}

/**
 * Characters in the board's folder that are *not* on its grid — the pool the
 * "+ Character" picker offers. Empty for a legacy (`members: null`) board,
 * because everyone is already a row there.
 */
export function nonMembers(board: Board, characters: Character[]): Character[] {
  if (!board.members) return []
  const on = new Set(board.members)
  return characters.filter((c) => !on.has(c.id)).sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Rows drawn on a board: its cast, minus the ones hidden for now — whether hidden
 * one at a time (`hiddenRows`) or by kind through the toolbar toggles (Issue #119).
 */
export function visibleRows(board: Board, characters: Character[]): Character[] {
  return boardMembers(board, characters).filter((c) => {
    if (board.hiddenRows.includes(c.id)) return false
    // Zyx Plot #72: calendar rows have their own switch (the timeline band), so
    // hiding plot rows leaves them be.
    if (board.hidePlotRows && isPlotRow(c) && !isCalendarRow(c)) return false
    if (board.hideCharacterRows && !isPlotRow(c)) return false
    return true
  })
}

/**
 * The board as seen through the transient board filters (Issue #140).
 *
 * Each filter is a set of *excluded* ids; folding them into `hiddenRows` /
 * `hiddenCols` lets every existing hide/layout rule apply unchanged — a filtered
 * row drops out, a card whose whole span is filtered away disappears, a group
 * left with no visible columns collapses. Returns the board untouched when
 * nothing is filtered, so the common case allocates nothing and the layout memo
 * keeps its identity.
 */
export function withFilters(
  board: Board,
  rowFilter: Set<string>,
  colFilter: Set<string>
): Board {
  if (rowFilter.size === 0 && colFilter.size === 0) return board
  const union = (base: string[], extra: Set<string>): string[] => {
    if (extra.size === 0) return base
    const seen = new Set(base)
    return [...base, ...[...extra].filter((id) => !seen.has(id))]
  }
  return {
    ...board,
    hiddenRows: union(board.hiddenRows, rowFilter),
    hiddenCols: union(board.hiddenCols, colFilter)
  }
}

/**
 * The filter key for "no value" in the Status and % complete filters (#182). Not
 * a status id anyone could pick: ids are slugs, and this has a space in it.
 */
export const FILTER_NONE = 'none '

/**
 * Which Status / % complete filter entry a card's note falls under (#182). A
 * status the project no longer defines shows no icon, so it counts as none. An
 * off-step progress someone typed by hand (35) goes to its nearest step.
 */
export function cardFilterKeys(
  note: Pick<Note, 'status' | 'progress'> | undefined,
  statusIds: Set<string>
): { status: string; progress: string } {
  const status = note?.status && statusIds.has(note.status) ? note.status : FILTER_NONE
  const progress = note?.progress == null ? FILTER_NONE : String(Math.round(note.progress / 10) * 10)
  return { status, progress }
}

/**
 * The board minus the cards whose note is filtered out by Status or % complete
 * (#182). Unlike {@link withFilters} this hides single cards, not whole rows or
 * columns, so the plot keeps its shape and a filtered-out card leaves an empty
 * cell. Returns the same board object when nothing is filtered.
 */
export function withCardFilters(
  board: Board,
  notes: Note[],
  statusIds: Set<string>,
  statusFilter: Set<string>,
  progressFilter: Set<string>
): Board {
  if (statusFilter.size === 0 && progressFilter.size === 0) return board
  const byUid = new Map(notes.map((n) => [n.uid, n]))
  return {
    ...board,
    cards: board.cards.filter((c) => {
      const keys = cardFilterKeys(byUid.get(c.noteUid), statusIds)
      return !statusFilter.has(keys.status) && !progressFilter.has(keys.progress)
    })
  }
}

/**
 * The board minus the cards whose place is filtered out (Zyx Plot #115). A place
 * that no longer exists counts as none. Manuscript cards have no place, so they
 * always stay. Returns the same board object when nothing is filtered.
 */
export function withPlaceFilter(board: Board, notes: Note[], places: Place[], placeFilter: Set<string>): Board {
  if (placeFilter.size === 0) return board
  const byUid = new Map(notes.map((n) => [n.uid, n]))
  return {
    ...board,
    cards: board.cards.filter((c) => {
      if (isManuscriptCard(c)) return true
      // A card with several places (#124) stays while any of them is ticked.
      const ids = knownPlaceIds(byUid.get(c.noteUid), places)
      return (ids.length > 0 ? ids : [FILTER_NONE]).some((id) => !placeFilter.has(id))
    })
  }
}

/**
 * The board with `members` turned into a concrete list, so the first curating
 * action on a legacy board converts it rather than silently doing nothing.
 * Returns the board unchanged when it already has a list.
 */
export function withMaterializedMembers(board: Board, characters: Character[]): Board {
  if (board.members) return board
  return { ...board, members: boardMembers(board, characters).map((c) => c.id) }
}

/** The board with `id` added to its cast (materializing a legacy board first). */
export function addBoardMember(board: Board, characters: Character[], id: string): Board {
  const next = withMaterializedMembers(board, characters)
  if (next.members!.includes(id)) return next
  return { ...next, members: [...next.members!, id] }
}

/**
 * The board with `id` taken off its grid. The character file is untouched — this
 * is "not in this story", not a delete — so its cards go, along with its place in
 * the order and any stale hidden/row entries.
 */
export function removeBoardMember(board: Board, characters: Character[], id: string): Board {
  // Zyx Plot #85: the row's group on this board goes too.
  const next = withRowGroup(withMaterializedMembers(board, characters), id, undefined)
  return {
    ...next,
    members: next.members!.filter((m) => m !== id),
    cards: next.cards.filter((c) => c.rowId !== id),
    rowOrder: next.rowOrder.filter((r) => r !== id),
    rowGroupOrder: next.rowGroupOrder.filter((k) => k !== id),
    hiddenRows: next.hiddenRows.filter((r) => r !== id)
  }
}

/** Resolve a card's backing note by its stable uid (rename-safe). */
export function noteForCard(notes: Note[], noteUid: string): Note | undefined {
  return notes.find((n) => n.uid === noteUid)
}

/**
 * The inclusive range of column slots to render for a horizontally-scrolled
 * board (#150). Columns are a fixed `colW` and start after the sticky row-header
 * of width `headerW`, so the visible range is pure arithmetic — no measuring of
 * individual columns. `overscan` extra columns are kept on each side so a scroll
 * never shows a blank edge before the next recompute.
 *
 * With no measured `clientWidth` (first mount, or a test environment that does
 * no layout) every column is returned, so nothing is ever missing when the
 * board can't be measured.
 */
export function columnWindow(
  scrollLeft: number,
  clientWidth: number,
  headerW: number,
  colW: number,
  slotCount: number,
  overscan: number
): { first: number; last: number } {
  if (slotCount <= 0) return { first: 0, last: -1 }
  if (!clientWidth || colW <= 0) return { first: 0, last: slotCount - 1 }
  const first = Math.min(
    slotCount - 1,
    Math.max(0, Math.floor((scrollLeft - headerW) / colW) - overscan)
  )
  const last = Math.min(
    slotCount - 1,
    Math.ceil((scrollLeft + clientWidth - headerW) / colW) + overscan
  )
  return { first, last: Math.max(first, last) }
}

/**
 * The inclusive range of row *lines* to render for a vertically-scrolled board
 * (#157, follow-up to #150). Unlike columns, rows aren't a fixed height — an
 * expanded card or name makes a row grow — so the caller passes `tops`, the
 * cumulative pixel offsets of every line: `tops[i]` is line `i`'s top and
 * `tops[i + 1]` its bottom, both in the grid's own (content) coordinates, with
 * `tops[0]` the height of the sticky header band and `tops[n]` the full height.
 * `overscan` extra lines are kept on each side so a scroll shows no gap.
 *
 * With no measured `clientHeight` (first mount, or a test environment that does
 * no layout) every line is returned, so nothing is missing when unmeasurable.
 */
export function rowWindow(
  scrollTop: number,
  clientHeight: number,
  tops: number[],
  overscan: number
): { first: number; last: number } {
  const n = tops.length - 1
  if (n <= 0) return { first: 0, last: -1 }
  if (!clientHeight) return { first: 0, last: n - 1 }
  const viewTop = scrollTop
  const viewBottom = scrollTop + clientHeight
  let first = 0
  while (first < n && tops[first + 1] <= viewTop) first++
  let last = n - 1
  while (last > 0 && tops[last] >= viewBottom) last--
  first = Math.max(0, first - overscan)
  last = Math.min(n - 1, last + overscan)
  return { first, last: Math.max(first, last) }
}

export function truncate(text: string, max = 60): string {
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

export interface ResolvedSpan {
  startIdx: number
  endIdx: number
}

/**
 * Resolve a card's column span to visible-column indices, honouring the
 * show/hide rules (§8.2): anchor to the first/last visible column within the
 * span's range; return null if the whole span is hidden. Pure helper used in
 * tests and as the basis for the grouped layout's column placement.
 */
export function resolveSpan(
  colStart: string,
  colEnd: string,
  visibleCols: TimelineUnit[],
  positions: Map<string, number>
): ResolvedSpan | null {
  const a = positions.get(colStart)
  const b = positions.get(colEnd)
  if (a == null || b == null) return null
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  const within = visibleCols.filter((c) => {
    const p = positions.get(c.id)
    return p != null && p >= lo && p <= hi
  })
  if (within.length === 0) return null
  const startIdx = visibleCols.findIndex((c) => c.id === within[0].id)
  const endIdx = visibleCols.findIndex((c) => c.id === within[within.length - 1].id)
  return { startIdx, endIdx }
}

// ── Grouping layout ──────────────────────────────────────────────────────────

/**
 * Gather an ordered list into blocks keyed by `group`. All members of a group
 * are collected into one block (so e.g. all "Fae" rows sit together), and
 * blocks are emitted in order of each group's first appearance. Ungrouped
 * items each form their own solo block.
 */
function gatherBlocks<T>(items: T[], groupOf: (t: T) => string | undefined): Array<{ group: string | null; members: T[] }> {
  const order: string[] = []
  const map = new Map<string, { group: string | null; members: T[] }>()
  let solo = 0
  for (const item of items) {
    const g = groupOf(item)
    const key = g ?? `__solo_${solo++}`
    if (!map.has(key)) {
      order.push(key)
      map.set(key, { group: g ?? null, members: [] })
    }
    map.get(key)!.members.push(item)
  }
  return order.map((k) => map.get(k)!)
}

export type ColSlot =
  | {
      kind: 'col'
      index: number
      unit: TimelineUnit
      /** How many groups sit above this column (0 = top level). */
      depth: number
    }
  /** A whole collapsed group, drawn as one narrow column. */
  | { kind: 'colGroup'; index: number; node: ColumnGroup; members: TimelineUnit[] }

export interface ColHeader {
  node: ColumnGroup
  /** The header row this sits on: 0 = topmost. Equal to the group's depth in the tree. */
  depth: number
  startIndex: number
  span: number
  collapsed: boolean
}

export interface ColumnLayout {
  slots: ColSlot[]
  /**
   * Header cells by row — index 0 is the topmost row. Its length is how many header
   * rows the board needs above the column labels: 0 for a flat board, so a project
   * that uses one level never gives up any space to the others.
   */
  headersByDepth: ColHeader[][]
  /** Visible unit id → slot index (collapsed members map to their group's slot). */
  slotOfUnit: Map<string, number>
  /** Number of header rows above the column labels (0 = flat). */
  depth: number
}

export function buildColumnLayout(
  board: Board,
  timeline: TimelineUnit[],
  colGroups: ColumnGroup[] = []
): ColumnLayout {
  const tree = buildColumnTree(colGroups, timeline)
  const hidden = new Set(board.hiddenCols)
  const collapsed = new Set(board.collapsedColGroups)

  // The visible columns under each group, so a group whose columns are all hidden
  // can drop out entirely instead of leaving an empty header.
  const leaves = new Map<string, TimelineUnit[]>()
  const leavesUnder = (nodeId: string): TimelineUnit[] => {
    const known = leaves.get(nodeId)
    if (known) return known
    const out: TimelineUnit[] = []
    for (const item of tree.childrenOf(nodeId)) {
      if (item.kind === 'unit') {
        if (!hidden.has(item.unit.id)) out.push(item.unit)
      } else {
        out.push(...leavesUnder(item.node.id))
      }
    }
    leaves.set(nodeId, out)
    return out
  }

  const slots: ColSlot[] = []
  const headersByDepth: ColHeader[][] = []
  const slotOfUnit = new Map<string, number>()
  const addHeader = (h: ColHeader): void => {
    while (headersByDepth.length <= h.depth) headersByDepth.push([])
    headersByDepth[h.depth].push(h)
  }

  const walk = (parentId: string | null, depth: number): void => {
    for (const item of tree.childrenOf(parentId)) {
      if (item.kind === 'unit') {
        if (hidden.has(item.unit.id)) continue
        const index = slots.length
        slots.push({ kind: 'col', index, unit: item.unit, depth })
        slotOfUnit.set(item.unit.id, index)
        continue
      }
      const members = leavesUnder(item.node.id)
      if (members.length === 0) continue
      const startIndex = slots.length
      if (collapsed.has(item.node.id)) {
        // A collapsed group is one slot whatever is inside it, nested groups included.
        slots.push({ kind: 'colGroup', index: startIndex, node: item.node, members })
        members.forEach((m) => slotOfUnit.set(m.id, startIndex))
        addHeader({ node: item.node, depth, startIndex, span: 1, collapsed: true })
      } else {
        walk(item.node.id, depth + 1)
        addHeader({ node: item.node, depth, startIndex, span: slots.length - startIndex, collapsed: false })
      }
    }
  }
  walk(null, 0)

  return { slots, headersByDepth, slotOfUnit, depth: headersByDepth.length }
}

export type RowLine =
  | { kind: 'row'; index: number; char: Character; group: string | null }
  /**
   * The built-in Manuscript row (#204): line 0 when shown, or the line just
   * after the calendar rows (Zyx Plot #71, the timeline band).
   */
  | { kind: 'manuscript'; index: number }
  /** Zyx Plot #73: the Dates row, each column's dates; line 0, atop the timeline band. */
  | { kind: 'dates'; index: number }
  /** Zyx Plot #122: the Place row, where each column happens; under the Dates row. */
  | { kind: 'places'; index: number }
  /**
   * Zyx Plot #141: the story structure's Acts row (two-level structures only) and
   * Beats row, thin, after the calendar rows and above the Manuscript row.
   */
  | { kind: 'acts'; index: number }
  | { kind: 'beats'; index: number }
  | { kind: 'groupHeader'; index: number; group: string }
  | { kind: 'groupRow'; index: number; group: string; members: Character[] }

export interface RowLayout {
  lines: RowLine[]
  /** Character id → line index (collapsed members map to their group's row line). */
  lineOfChar: Map<string, number>
  hasGroups: boolean
  /**
   * How many lines at the top belong to calendar rows (Zyx Plot #71): the
   * timeline band, which sits above the Manuscript row. 0 when there are none.
   */
  bandLines: number
}

/**
 * A line drawn thin, as Gantt bars (Zyx Plot #71): a calendar row, or a folded
 * row group of calendar rows.
 */
export function isBandLine(line: RowLine): boolean {
  if (line.kind === 'dates' || line.kind === 'places' || line.kind === 'acts' || line.kind === 'beats') return true
  if (line.kind === 'row') return isCalendarRow(line.char)
  if (line.kind === 'groupRow') return isCalendarRow(line.members[0])
  return false
}

/** Top-level block key for a row block: group label, or the char id when ungrouped. */
function rowBlockKey(block: { group: string | null; members: Character[] }): string {
  return block.group ?? block.members[0].id
}

export function buildRowLayout(board: Board, characters: Character[]): RowLayout {
  const visible = visibleRows(board, characters)
  // Members within a group follow `visible` (rowOrder then name); blocks are
  // gathered together, then sequenced by `rowGroupOrder` (stable for the rest).
  // Zyx Plot #71: calendar rows sit in the timeline band, above the Manuscript
  // row. One in a group that also holds other rows leaves that group for the
  // band; a group of calendar rows only stays a group there.
  const mixed = new Set(
    visible
      .filter((c) => c.group != null && isCalendarRow(c))
      .map((c) => c.group!)
      .filter((g) => visible.some((o) => o.group === g && !isCalendarRow(o)))
  )
  const groupOf = (c: Character): string | undefined => (c.group != null && isCalendarRow(c) && mixed.has(c.group) ? undefined : c.group)
  const gathered = gatherBlocks(visible, groupOf)
  const goIndex = (key: string): number => {
    const i = board.rowGroupOrder.indexOf(key)
    return i < 0 ? Infinity : i
  }
  // Plot blocks always sort above character blocks (Issue #119), regardless of
  // `rowGroupOrder` — so the high-level planning threads stay pinned at the top
  // even after the order is hand-edited. Within each kind the usual order holds.
  // Zyx Plot #60: calendar rows (periods) above every other plot row.
  const kindRank = (b: { members: Character[] }): number => (isCalendarRow(b.members[0]) ? -1 : isPlotRow(b.members[0]) ? 0 : 1)
  const blocks = gathered
    .map((b, i) => ({ b, i }))
    .sort(
      (x, y) =>
        kindRank(x.b) - kindRank(y.b) ||
        goIndex(rowBlockKey(x.b)) - goIndex(rowBlockKey(y.b)) ||
        x.i - y.i
    )
    .map((o) => o.b)

  const lines: RowLine[] = []
  const lineOfChar = new Map<string, number>()
  let hasGroups = false
  let bandLines = 0

  for (const block of blocks) {
    if (block.group != null) {
      hasGroups = true
      const collapsed = board.collapsedRowGroups.includes(block.group)
      if (collapsed) {
        const index = lines.length
        lines.push({ kind: 'groupRow', index, group: block.group, members: block.members })
        block.members.forEach((c) => lineOfChar.set(c.id, index))
      } else {
        lines.push({ kind: 'groupHeader', index: lines.length, group: block.group })
        for (const char of block.members) {
          const index = lines.length
          lines.push({ kind: 'row', index, char, group: block.group })
          lineOfChar.set(char.id, index)
        }
      }
    } else {
      const char = block.members[0]
      const index = lines.length
      lines.push({ kind: 'row', index, char, group: null })
      lineOfChar.set(char.id, index)
    }
    if (kindRank(block) < 0) bandLines = lines.length
  }

  return { lines, lineOfChar, hasGroups, bandLines }
}

/** First index in a non-decreasing array whose value is >= target. */
function lowerBound(sorted: number[], target: number): number {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid] < target) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Visible units within a card's [colStart..colEnd] range, in display order.
 *
 * `visible` is already in ascending full-order position and `visPositions` holds
 * those positions in step, so the range is a binary-search slice rather than a
 * scan of every column — O(log cols) per card instead of O(cols) (#132).
 */
function unitsInSpan(
  colStart: string,
  colEnd: string,
  visible: TimelineUnit[],
  positions: Map<string, number>,
  visPositions: number[]
): TimelineUnit[] {
  const a = positions.get(colStart)
  const b = positions.get(colEnd)
  if (a == null || b == null) return []
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  return visible.slice(lowerBound(visPositions, lo), lowerBound(visPositions, hi + 1))
}

/**
 * Space an image card's frame takes beyond its picture (Issue #218): its 3px
 * padding and 2px border, top and bottom. Kept in step with `.board-card.image-card`.
 */
export const IMAGE_CARD_CHROME = 10

/**
 * Outer height of an image card on the board (#218): the picture at its
 * configured maximum, scaled by zoom, plus a one-line caption when the title
 * sits below it, plus the frame. Pure, so a row's height is known before any
 * image has loaded — the row window needs exact offsets.
 */
export function imageCardHeight(
  maxHeight: number,
  zoom: number,
  title: 'right' | 'below' | 'none',
  cardFont: number
): number {
  const picture = Math.round(maxHeight * zoom)
  // The title's line box (line-height 1.25) plus the gap above it.
  const caption = title === 'below' ? Math.ceil(cardFont * 1.25) + 3 : 0
  return picture + caption + IMAGE_CARD_CHROME
}

export interface PlacedCard {
  card: Card
  note: Note | undefined
  lineIndex: number
  startSlot: number
  endSlot: number
  colour: string
  /**
   * Zyx Plot #74: where the bar starts inside its first slot and ends inside its
   * last, as fractions of those slots (0 and 1 = whole slots, as for every card
   * not on a calendar row).
   */
  startFrac: number
  endFrac: number
  /**
   * Which level within the row this card sits on (Issue #66).
   *
   * 0 for a card that shares its span with nothing. Cards on the same row whose
   * column spans overlap get successive levels and are drawn stacked, so a cell
   * can hold more than one card instead of them landing on top of each other.
   */
  stackIndex: number
  /**
   * Zyx Plot #154: how many levels the cluster of overlapping cards this card
   * belongs to uses. A row is as deep as its deepest cluster; a shallower one
   * is drawn in the middle of the row rather than at its top. Absent means one.
   */
  clusterDepth?: number
}

export interface BoardLayout {
  cols: ColumnLayout
  rows: RowLayout
  fullCards: PlacedCard[]
  /**
   * Marker counts for collapsed regions, keyed `lineIndex:slotIndex`. A card
   * counts in every collapsed cell its span covers, so a spanning card is not
   * missed by the cells after its first (#161).
   */
  markers: Map<string, number>
  /**
   * Cards drawn read-only inside collapsed cells where they are the only card
   * (#161), in place of a "1" marker. Each spans one run of adjacent collapsed
   * cells it alone occupies, so one card may appear as more than one entry.
   */
  loneCards: PlacedCard[]
  /**
   * How many stack levels each row line needs (Issue #66). Keyed by
   * `lineIndex`; absent means one. The grid uses it to grow the row track.
   */
  stackDepth: Map<number, number>
  /**
   * Row lines holding at least one image card (Issue #218), shown or lone. The
   * grid gives these lines the taller image card height, worked out rather than
   * measured, so the row window's offsets stay exact.
   */
  imageLines: Set<number>
  /** The Manuscript row's cells (#204); null when the row isn't shown. */
  manuscript: ManuscriptLayout | null
  /** The Place row (Zyx Plot #122); null when it isn't shown. */
  placeRow: PlaceRowLayout | null
  /** The story structure's rows (Zyx Plot #141); null when the board shows none. */
  structure: StructureLayout | null
}

/**
 * A story-structure bar placed on the board's slots (Zyx Plot #141): a beat, or
 * an act drawn from its beats. Placed like a calendar-row bar, except that it
 * runs across a folded column group rather than folding into it: a guide should
 * stay visible.
 */
export interface PlacedStructureBar {
  id: string
  label: string
  /** The beat's hint; acts have none. */
  hint?: string
  /** Position of its act in the structure's acts (the bar's colour); -1 for none. */
  actIndex: number
  startSlot: number
  endSlot: number
  startFrac: number
  endFrac: number
  /** Level within its line where bars overlap, as cards (#66). */
  stackIndex: number
  /** Levels its cluster of overlapping bars uses, as cards (Zyx Plot #154). */
  clusterDepth?: number
}

export interface StructureLayout {
  structure: BoardStructure
  /** The Acts line; null for a one-level structure or when no act has a placed beat. */
  actsLine: number | null
  beatsLine: number
  acts: PlacedStructureBar[]
  /** Beats on screen, in story order. Unplaced ones, and those whose columns are all hidden or gone, aren't here. */
  beats: PlacedStructureBar[]
}

/** A card counted in a Place row cell: its title and the row it is on. */
export interface PlaceRowCard {
  title: string
  row: string
}

/** One column's (or folded group's) Place row cell (Zyx Plot #122). */
export interface PlaceRowCell {
  slot: number
  /** The places of the cards in it, each once, in the order of the project's list. */
  places: Place[]
  /** For each of those places, the cards there, in board order. */
  cards: Map<string, PlaceRowCard[]>
}

export interface PlaceRowLayout {
  lineIndex: number
  /** Only the slots with a place; the rest are empty cells. */
  cells: PlaceRowCell[]
}

/**
 * Whether the Place row (Zyx Plot #122) has anything to show on this board: a
 * card with a place the project has. All the board's cards count, not only those
 * on screen, so filtering never makes the row come and go. Manuscript cards and
 * calendar-row bars are left out, as in the row.
 */
export function boardHasPlacedCards(board: Board, characters: Character[], notes: Note[], places: Place[]): boolean {
  if (places.length === 0) return false
  const byUid = new Map(notes.map((n) => [n.uid, n]))
  const calendar = new Set(characters.filter(isCalendarRow).map((c) => c.id))
  return board.cards.some((c) => !isManuscriptCard(c) && !calendar.has(c.rowId) && knownPlaceIds(byUid.get(c.noteUid), places).length > 0)
}

/** The text of a Place row cell: "🏠 Home, 📚 Library". */
export function placeRowText(cell: Pick<PlaceRowCell, 'places'>): string {
  return cell.places.map((p) => `${placeIcon(p)} ${p.name}`).join(', ')
}

/** A Place row cell's hover tip: who is where, a line per place. */
export function placeRowTip(cell: PlaceRowCell): string {
  return cell.places
    .map((p) => `${placeIcon(p)} ${p.name}: ${(cell.cards.get(p.id) ?? []).map((c) => (c.row ? `${c.title} (${c.row})` : c.title)).join(', ')}`)
    .join('\n')
}

/** A Manuscript-row cell placed on the board's slots (#204). */
export interface PlacedManuscriptCell extends ManuscriptCell {
  key: string
  startSlot: number
  endSlot: number
  /**
   * Every slot it covers is a collapsed group, so it is drawn as part of that
   * group's collapsed cell — counted or shown as a lone card — not on its own.
   */
  folded: boolean
  /** A card already holds this cell's prose; it is drawn instead of the empty cell. */
  filled: boolean
}

export interface ManuscriptLayout {
  lineIndex: number
  /** Cells with at least one visible column, in board order. */
  cells: PlacedManuscriptCell[]
  /**
   * Collapsed-group slots that an unfolded cell spans across — a Novel cell over
   * a collapsed Chapter. The cell is drawn over them, so they get no collapsed
   * cell of their own on this row.
   */
  coveredSlots: Set<number>
}

/**
 * Put the Manuscript row on top of the rows, shifting every line below it down
 * one. Zyx Plot #71: calendar rows (the timeline band) stay above it.
 */
function withManuscriptLine(rows: RowLayout): RowLayout {
  const at = rows.bandLines
  const shift = (i: number): number => (i < at ? i : i + 1)
  const lines: RowLine[] = [
    ...rows.lines.slice(0, at),
    { kind: 'manuscript', index: at },
    ...rows.lines.slice(at).map((line) => ({ ...line, index: line.index + 1 }))
  ]
  const lineOfChar = new Map([...rows.lineOfChar].map(([id, i]) => [id, shift(i)]))
  lineOfChar.set(MANUSCRIPT_ROW_ID, at)
  return { lines, lineOfChar, hasGroups: rows.hasGroups, bandLines: rows.bandLines }
}

/**
 * Zyx Plot #141: put the story structure's lines (Acts, if any, then Beats) just
 * after the calendar rows, as part of the band, so the Manuscript row follows them.
 */
function withStructureLines(rows: RowLayout, acts: boolean): RowLayout {
  const at = rows.bandLines
  const n = acts ? 2 : 1
  const shift = (i: number): number => (i < at ? i : i + n)
  const added: RowLine[] = acts
    ? [{ kind: 'acts', index: at }, { kind: 'beats', index: at + 1 }]
    : [{ kind: 'beats', index: at }]
  const lines: RowLine[] = [
    ...rows.lines.slice(0, at),
    ...added,
    ...rows.lines.slice(at).map((line) => ({ ...line, index: line.index + n }))
  ]
  const lineOfChar = new Map([...rows.lineOfChar].map(([id, i]) => [id, shift(i)]))
  return { lines, lineOfChar, hasGroups: rows.hasGroups, bandLines: rows.bandLines + n }
}

/** Zyx Plot #122: put the Place row on line 0, atop the timeline band, shifting every line down one. */
function withPlacesLine(rows: RowLayout): RowLayout {
  const lines: RowLine[] = [{ kind: 'places', index: 0 }, ...rows.lines.map((line) => ({ ...line, index: line.index + 1 }))]
  const lineOfChar = new Map([...rows.lineOfChar].map(([id, i]) => [id, i + 1]))
  return { lines, lineOfChar, hasGroups: rows.hasGroups, bandLines: rows.bandLines + 1 }
}

/** Zyx Plot #73: put the Dates row on line 0, atop the timeline band, shifting every line down one. */
function withDatesLine(rows: RowLayout): RowLayout {
  const lines: RowLine[] = [{ kind: 'dates', index: 0 }, ...rows.lines.map((line) => ({ ...line, index: line.index + 1 }))]
  const lineOfChar = new Map([...rows.lineOfChar].map(([id, i]) => [id, i + 1]))
  return { lines, lineOfChar, hasGroups: rows.hasGroups, bandLines: rows.bandLines + 1 }
}

/**
 * Zyx Plot #74: where a card starts in its first column and ends in its last,
 * as fractions 0–1, read leniently from `startAt` / `endAt` (`"60%"` is 60;
 * anything else is the whole column). A card in one column whose end isn't
 * after its start is drawn whole.
 */
export function cardInsets(card: Pick<Card, 'colStart' | 'colEnd' | 'startAt' | 'endAt'>): { start: number; end: number } {
  const start = (normalizeProgress(card.startAt) ?? 0) / 100
  const end = (normalizeProgress(card.endAt) ?? 100) / 100
  if (card.colStart === card.colEnd && end <= start) return { start: 0, end: 1 }
  return { start, end }
}

/** Where a bar sits on the board's slots: whole slots plus the shares of its first and last. */
interface SlotSpan {
  startSlot: number
  endSlot: number
  startFrac: number
  endFrac: number
}

/**
 * A structure bar's place on the slots (Zyx Plot #141), or null when every
 * column it covers is hidden or gone. Insets count only where the bar really
 * starts (ends) in that column, as for calendar-row cards; a folded group it
 * crosses is simply part of the bar.
 */
function structureSpan(
  span: Pick<Card, 'colStart' | 'colEnd' | 'startAt' | 'endAt'>,
  cols: ColumnLayout,
  visible: TimelineUnit[],
  positions: Map<string, number>,
  visPositions: number[]
): SlotSpan | null {
  const within = unitsInSpan(span.colStart, span.colEnd, visible, positions, visPositions)
  const slots = within.map((u) => cols.slotOfUnit.get(u.id)).filter((i): i is number => i != null)
  if (slots.length === 0) return null
  const startSlot = Math.min(...slots)
  const endSlot = Math.max(...slots)
  const insets = cardInsets(span)
  const first = cols.slots[startSlot]
  const last = cols.slots[endSlot]
  return {
    startSlot,
    endSlot,
    startFrac: first.kind === 'col' && first.unit.id === span.colStart ? insets.start : 0,
    endFrac: last.kind === 'col' && last.unit.id === span.colEnd ? insets.end : 1
  }
}

/**
 * A range in column units (`@shared/structure`) as columns and insets, so an act
 * is placed exactly like a beat: 2.4 → 40% into the third column.
 */
function rangeAsSpan(range: ColumnRange, leafIds: string[]): Pick<Card, 'colStart' | 'colEnd' | 'startAt' | 'endAt'> {
  const last = leafIds.length - 1
  const a = Math.max(0, Math.min(last, Math.floor(range.from)))
  const b = Math.max(a, Math.min(last, Math.ceil(range.to) - 1))
  const startAt = Math.round((range.from - a) * 100)
  const endAt = Math.round((range.to - b) * 100)
  return {
    colStart: leafIds[a],
    colEnd: leafIds[b],
    ...(startAt > 0 ? { startAt } : {}),
    ...(endAt < 100 ? { endAt } : {})
  }
}

/**
 * The story structure's bars on this board's slots (Zyx Plot #141): every beat
 * with a place on screen, and each act from its first placed beat to its last.
 */
function placeStructure(
  structure: BoardStructure,
  cols: ColumnLayout,
  visible: TimelineUnit[],
  positions: Map<string, number>,
  visPositions: number[],
  leafIds: string[]
): { acts: PlacedStructureBar[]; beats: PlacedStructureBar[] } {
  const actIndex = new Map(structure.acts.map((a, i) => [a.id, i]))
  const beats: PlacedStructureBar[] = []
  for (const beat of structure.beats) {
    if (beat.colStart === undefined || beat.colEnd === undefined) continue
    if (!positions.has(beat.colStart) || !positions.has(beat.colEnd)) continue
    const at = structureSpan(beat as Pick<Card, 'colStart' | 'colEnd' | 'startAt' | 'endAt'>, cols, visible, positions, visPositions)
    if (!at) continue
    beats.push({
      id: beat.id,
      label: beat.label,
      ...(beat.hint ? { hint: beat.hint } : {}),
      actIndex: beat.act !== undefined ? (actIndex.get(beat.act) ?? -1) : -1,
      ...at,
      stackIndex: 0
    })
  }
  const acts: PlacedStructureBar[] = []
  for (const { act, range } of actSpans(structure, positions)) {
    const at = structureSpan(rangeAsSpan(range, leafIds), cols, visible, positions, visPositions)
    if (at) acts.push({ id: act.id, label: act.label, actIndex: actIndex.get(act.id) ?? -1, ...at, stackIndex: 0 })
  }
  return { acts, beats }
}

export const markerKey = (lineIndex: number, slotIndex: number): string => `${lineIndex}:${slotIndex}`

/**
 * Assign each card on a row a stack level, so overlapping cards sit above one
 * another rather than on top of each other (Issue #66).
 *
 * Classic greedy interval colouring: take the cards left to right and drop each
 * onto the first level whose previous card has already ended. Cards that do not
 * overlap therefore stay on level 0 and a board that never stacks looks exactly
 * as it did before.
 *
 * Zyx Plot #154: it also sets each card's `clusterDepth`, the levels used by
 * its cluster: the run of cards linked by overlaps. A cluster starts with every
 * level free, so its levels are 0 to clusterDepth - 1.
 *
 * Mutates `stackIndex` and `clusterDepth` in place and returns the depth needed.
 */
function assignStackLevels(cards: (SlotSpan & { stackIndex: number; clusterDepth?: number })[]): number {
  // Zyx Plot #74: by where the bars really start and end, so two bars sharing a
  // column without overlapping (0–40% and 60–100%) sit on one level.
  const from = (pc: SlotSpan): number => pc.startSlot + pc.startFrac
  const to = (pc: SlotSpan): number => pc.endSlot + pc.endFrac
  const ordered = [...cards].sort((a, b) => from(a) - from(b) || to(a) - to(b))
  /** Where each level's last bar ends. */
  const levelEnds: number[] = []
  let cluster: typeof cards = []
  let clusterEnd = -Infinity
  const closeCluster = (): void => {
    const depth = Math.max(1, ...cluster.map((c) => c.stackIndex + 1))
    for (const c of cluster) c.clusterDepth = depth
    cluster = []
  }

  for (const pc of ordered) {
    if (from(pc) >= clusterEnd) closeCluster()
    let level = levelEnds.findIndex((end) => end <= from(pc))
    if (level === -1) level = levelEnds.length
    levelEnds[level] = to(pc)
    pc.stackIndex = level
    cluster.push(pc)
    clusterEnd = Math.max(clusterEnd, to(pc))
  }
  closeCluster()
  return Math.max(1, levelEnds.length)
}

/**
 * Compute the full board layout: column slots/headers, row lines, placed cards,
 * and marker counts for cards that fall inside a collapsed group.
 *
 * `manuscriptLevel` is the project's Manuscript-row depth (#204); null, or a
 * board that hides the row, leaves it out.
 */
export function buildBoardLayout(
  board: Board,
  characters: Character[],
  timeline: TimelineUnit[],
  notes: Note[],
  colGroups: ColumnGroup[] = [],
  manuscriptLevel: number | null = null,
  /** Zyx Plot #73: draw the Dates row. */
  datesRow = false,
  /** Zyx Plot #122: the project's places, to draw the Place row; null leaves it out. */
  placeRow: Place[] | null = null,
  /** Zyx Plot #141: the story structure to draw (`shownStructure`); null leaves it out. */
  structure: BoardStructure | null = null
): BoardLayout {
  const cols = buildColumnLayout(board, timeline, colGroups)
  const showManuscript = manuscriptLevel !== null && !board.hideManuscriptRow
  const positions = timelinePositions(timeline, colGroups)
  const visible = visibleColumns(board, timeline, colGroups)
  const visPositions = visible.map((u) => positions.get(u.id)!)
  // Placed first, so the Acts line is only added when an act has something to show.
  const structureBars = structure
    ? placeStructure(structure, cols, visible, positions, visPositions, orderedColumnIds(timeline, colGroups))
    : null
  const baseRows = buildRowLayout(board, characters)
  const withStructure = structureBars ? withStructureLines(baseRows, structureBars.acts.length > 0) : baseRows
  const withMs = showManuscript ? withManuscriptLine(withStructure) : withStructure
  // The Dates row goes on top, the Place row just under it.
  const withPlaces = placeRow ? withPlacesLine(withMs) : withMs
  const rows = datesRow ? withDatesLine(withPlaces) : withPlaces
  const cells = showManuscript ? manuscriptCells(colGroups, timeline, manuscriptLevel) : []
  const cellByKey = new Map(cells.map((c) => [cellKey(c.ref), c]))
  // Lookups built once, so the per-card loop stays O(1) in notes and O(log cols)
  // in columns rather than scanning both for every card (#132).
  const noteByUid = new Map(notes.map((n) => [n.uid, n]))
  const charById = new Map(characters.map((c) => [c.id, c]))
  const collapsedColSlot = new Set(
    cols.slots.filter((s) => s.kind === 'colGroup').map((s) => s.index)
  )
  // The Manuscript row has no character to take a colour from (#204); it has a
  // theme colour of its own.
  const colourOf = (rowId: string): string =>
    rowId === MANUSCRIPT_ROW_ID ? 'var(--manuscript-colour)' : (charById.get(rowId)?.colour ?? '#888')

  const fullCards: PlacedCard[] = []
  const markers = new Map<string, number>()
  const addMarker = (line: number, slot: number): void => {
    const k = markerKey(line, slot)
    markers.set(k, (markers.get(k) ?? 0) + 1)
  }
  /** Cards that fell into collapsed cells, with the collapsed slots they cover. */
  const collapsedHits: { card: Card; lineIndex: number; slots: number[] }[] = []
  /** Zyx Plot #122: the cards on screen with a place, and the slots each covers. */
  const placeHits: { card: Card; slots: number[] }[] = []

  for (const stored of board.cards) {
    // A manuscript card spans its cell as the columns stand now, not where it
    // sat when created; one whose cell is not at the current level isn't drawn.
    let card = stored
    const manuscript = isManuscriptCard(stored)
    if (manuscript) {
      const cell = stored.cell && cellByKey.get(cellKey(stored.cell))
      if (!cell) continue
      card = { ...stored, colStart: cell.unitIds[0], colEnd: cell.unitIds[cell.unitIds.length - 1] }
    }
    const lineIndex = rows.lineOfChar.get(card.rowId)
    if (lineIndex == null) continue // character hidden
    const within = unitsInSpan(card.colStart, card.colEnd, visible, positions, visPositions)
    if (within.length === 0) continue // whole span hidden

    const slotIdxs = within.map((u) => cols.slotOfUnit.get(u.id)!).filter((i) => i != null)
    if (slotIdxs.length === 0) continue
    const startSlot = Math.min(...slotIdxs)
    const endSlot = Math.max(...slotIdxs)
    // Calendar rows are periods, not events, and manuscript cards are prose: neither is somewhere.
    const rowChar = charById.get(card.rowId)
    if (placeRow && !manuscript && !(rowChar && isCalendarRow(rowChar))) placeHits.push({ card, slots: [...new Set(slotIdxs)] })

    const rowCollapsed = rows.lines[lineIndex].kind === 'groupRow'
    // A manuscript cell is coarser than a collapse inside it (a Novel over a
    // folded Chapter), so it folds away only once every slot it covers has.
    const colCollapsed = manuscript
      ? slotIdxs.every((i) => collapsedColSlot.has(i))
      : slotIdxs.some((i) => collapsedColSlot.has(i))

    if (rowCollapsed || colCollapsed) {
      // A collapsed row hides the whole card, so it counts across its span; on
      // an open row only the collapsed columns it crosses are summarised.
      const slots = [...new Set(slotIdxs)]
        .filter((i) => rowCollapsed || collapsedColSlot.has(i))
        .sort((a, b) => a - b)
      slots.forEach((i) => addMarker(lineIndex, i))
      collapsedHits.push({ card, lineIndex, slots })
    } else {
      // Zyx Plot #74: a calendar row's bar may start and end inside a column,
      // when that column is the one it really starts (ends) in, not a hidden one's neighbour.
      const period = charById.get(card.rowId)
      const insets = period && isCalendarRow(period) ? cardInsets(card) : { start: 0, end: 1 }
      const first = cols.slots[startSlot]
      const last = cols.slots[endSlot]
      fullCards.push({
        card,
        note: noteByUid.get(card.noteUid),
        lineIndex,
        startSlot,
        endSlot,
        startFrac: first.kind === 'col' && first.unit.id === card.colStart ? insets.start : 0,
        endFrac: last.kind === 'col' && last.unit.id === card.colEnd ? insets.end : 1,
        colour: colourOf(card.rowId),
        stackIndex: 0
      })
    }
  }

  // Stack levels are per row line, so each line is coloured independently.
  const stackDepth = new Map<number, number>()
  const byLine = new Map<number, PlacedCard[]>()
  for (const pc of fullCards) {
    const list = byLine.get(pc.lineIndex)
    if (list) list.push(pc)
    else byLine.set(pc.lineIndex, [pc])
  }
  for (const [lineIndex, cards] of byLine) {
    const depth = assignStackLevels(cards)
    if (depth > 1) stackDepth.set(lineIndex, depth)
  }

  // A card alone in a collapsed cell is shown rather than counted (#161). Runs
  // of adjacent cells it alone fills merge into one card, so a chapter card
  // across two collapsed chapters reads as one card, not two.
  const loneCards: PlacedCard[] = []
  for (const hit of collapsedHits) {
    let runStart = -1
    let prev = -1
    const flush = (): void => {
      if (runStart === -1) return
      loneCards.push({
        card: hit.card,
        note: noteByUid.get(hit.card.noteUid),
        lineIndex: hit.lineIndex,
        startSlot: runStart,
        endSlot: prev,
        startFrac: 0,
        endFrac: 1,
        colour: colourOf(hit.card.rowId),
        stackIndex: 0
      })
      runStart = -1
    }
    for (const slot of hit.slots) {
      const alone = markers.get(markerKey(hit.lineIndex, slot)) === 1
      if (!alone || slot !== prev + 1) flush()
      if (alone && runStart === -1) runStart = slot
      prev = slot
    }
    flush()
  }

  let manuscriptLayout: ManuscriptLayout | null = null
  if (showManuscript) {
    const filled = new Set(
      fullCards.flatMap((pc) => (isManuscriptCard(pc.card) && pc.card.cell ? [cellKey(pc.card.cell)] : []))
    )
    const placed: PlacedManuscriptCell[] = []
    const coveredSlots = new Set<number>()
    for (const cell of cells) {
      const within = unitsInSpan(
        cell.unitIds[0],
        cell.unitIds[cell.unitIds.length - 1],
        visible,
        positions,
        visPositions
      )
      if (within.length === 0) continue // every column of the cell is hidden
      const slots = within.map((u) => cols.slotOfUnit.get(u.id)!)
      const startSlot = Math.min(...slots)
      const endSlot = Math.max(...slots)
      const folded = slots.every((i) => collapsedColSlot.has(i))
      if (!folded) slots.filter((i) => collapsedColSlot.has(i)).forEach((i) => coveredSlots.add(i))
      const key = cellKey(cell.ref)
      placed.push({ ...cell, key, startSlot, endSlot, folded, filled: filled.has(key) })
    }
    manuscriptLayout = { lineIndex: rows.lineOfChar.get(MANUSCRIPT_ROW_ID)!, cells: placed, coveredSlots }
  }

  const imageLines = new Set<number>()
  for (const pc of fullCards) if (pc.note?.image) imageLines.add(pc.lineIndex)
  for (const pc of loneCards) if (pc.note?.image) imageLines.add(pc.lineIndex)

  let placeRowLayout: PlaceRowLayout | null = null
  if (placeRow) {
    const order = new Map(placeRow.map((p, i) => [p.id, i]))
    const bySlot = new Map<number, Map<string, PlaceRowCard[]>>()
    for (const hit of placeHits) {
      // Every place the card happens in (#124); one the project no longer has is no place.
      const ids = knownPlaceIds(noteByUid.get(hit.card.noteUid), placeRow)
      if (ids.length === 0) continue
      const entry: PlaceRowCard = {
        title: noteByUid.get(hit.card.noteUid)?.title ?? '',
        row: charById.get(hit.card.rowId)?.name ?? ''
      }
      for (const slot of hit.slots) {
        let at = bySlot.get(slot)
        if (!at) bySlot.set(slot, (at = new Map<string, PlaceRowCard[]>()))
        for (const id of ids) {
          const list = at.get(id)
          if (list) list.push(entry)
          else at.set(id, [entry])
        }
      }
    }
    const cells: PlaceRowCell[] = [...bySlot]
      .sort((a, b) => a[0] - b[0])
      .map(([slot, cards]) => ({
        slot,
        places: [...cards.keys()].sort((a, b) => order.get(a)! - order.get(b)!).map((id) => placeRow[order.get(id)!]),
        cards
      }))
    placeRowLayout = { lineIndex: rows.lines.find((l) => l.kind === 'places')!.index, cells }
  }

  let structureLayout: StructureLayout | null = null
  if (structure && structureBars) {
    const beatsLine = rows.lines.find((l) => l.kind === 'beats')!.index
    const actsLine = rows.lines.find((l) => l.kind === 'acts')?.index ?? null
    const beatsDepth = assignStackLevels(structureBars.beats)
    if (beatsDepth > 1) stackDepth.set(beatsLine, beatsDepth)
    const actsDepth = assignStackLevels(structureBars.acts)
    if (actsLine !== null && actsDepth > 1) stackDepth.set(actsLine, actsDepth)
    structureLayout = { structure, actsLine, beatsLine, acts: structureBars.acts, beats: structureBars.beats }
  }

  return { cols, rows, fullCards, markers, loneCards, stackDepth, imageLines, manuscript: manuscriptLayout, placeRow: placeRowLayout, structure: structureLayout }
}

// ── Reordering (custom row/group sort, persisted in board JSON) ──────────────

/**
 * New `rowOrder` after moving `draggedId` to sit immediately before
 * `targetId`. Only reorders within the same group; cross-group drops are a
 * no-op (regrouping is done by editing the character's `group`). Returns the
 * full visible order so the saved `rowOrder` is authoritative.
 */
export function reorderRowMember(
  board: Board,
  characters: Character[],
  draggedId: string,
  targetId: string
): string[] {
  const visible = visibleRows(board, characters)
  const dragged = visible.find((c) => c.id === draggedId)
  const target = visible.find((c) => c.id === targetId)
  if (!dragged || !target || dragged.id === target.id) return board.rowOrder
  if ((dragged.group ?? null) !== (target.group ?? null)) return board.rowOrder

  const ids = visible.map((c) => c.id).filter((id) => id !== draggedId)
  const at = ids.indexOf(targetId)
  if (at < 0) return board.rowOrder
  ids.splice(at, 0, draggedId)
  return ids
}

/** Top-level block keys (group labels + ungrouped char ids) in display order. */
export function orderedRowBlockKeys(board: Board, characters: Character[]): string[] {
  const { lines } = buildRowLayout(board, characters)
  const keys: string[] = []
  for (const line of lines) {
    if (line.kind === 'groupHeader' || line.kind === 'groupRow') keys.push(line.group)
    else if (line.kind === 'row' && line.group == null) keys.push(line.char.id)
  }
  return keys
}

/**
 * New `rowGroupOrder` after moving the `draggedKey` block to sit immediately
 * before the `targetKey` block.
 */
export function reorderRowBlocks(
  board: Board,
  characters: Character[],
  draggedKey: string,
  targetKey: string
): string[] {
  if (draggedKey === targetKey) return board.rowGroupOrder
  const keys = orderedRowBlockKeys(board, characters).filter((k) => k !== draggedKey)
  const at = keys.indexOf(targetKey)
  if (at < 0) return board.rowGroupOrder
  keys.splice(at, 0, draggedKey)
  return keys
}
