/**
 * The calendar view of a board (#60): what goes where. No Obsidian or DOM, so it
 * is unit-tested; `src/plugin/board/calendarBoard.ts` draws it.
 *
 * The rows are the grid's own row layout (order, groups, collapse, hidden rows
 * and filters all apply). Calendar rows (periods) are pinned above the rest.
 * Columns are not drawn: a card is placed by its `date` / `end` only, and a card
 * without a readable date goes to the "Not dated" tray.
 */
import type { BoardData } from '@shared/ipc'
import type { Board, Character } from '@shared/types'
import { isCalendarRow, isPlotRow } from '@shared/types'
import { isManuscriptCard } from '@shared/manuscript'
import { buildRowLayout, noteForCard, type RowLine } from '@renderer/components/board/grid-utils'
import type { Calendar } from './calendars'
import { afterOf, atOf, cardSpan, compareAt, coarser, isPointSpan, lifeOf, precisionOf, spanEndExcl, type DatePoint, type Span } from './dates'
import { BREAK_PX, buildScale, fitPpy, packLanes, type Breaks, type Interval, type TimeScale } from './timeScale'

/** A card on the calendar. */
export interface CalItem {
  cardId: string
  noteId: string
  title: string
  span: Span
  /** Start and length along the time axis, px. */
  t: number
  len: number
  /** A single year: drawn as a point, not a bar. */
  point: boolean
  lane: number
  /** The row's colour, for the bar's edge. */
  colour: string
  /** The note's own colour (#38), if any. */
  noteColor?: string
}

export interface CalLine {
  line: RowLine
  /** Calendar rows are pinned at the top. */
  pinned: boolean
  items: CalItem[]
  lanes: number
  /** A person's life across the row, px along the time axis. */
  life: { t: number; len: number } | null
}

export interface CalendarLayout {
  scale: TimeScale | null
  lines: CalLine[]
  /** Cards with no readable date. */
  undated: { cardId: string; noteId: string; title: string }[]
}

/** How much room a label needs along the time axis, for lane packing (px). */
const labelRoom = (title: string, swapped: boolean): number => (swapped ? 22 : Math.min(220, 16 + title.length * 7))

/**
 * Lay out `board` (already filtered, with hidden rows applied). `ppy` null fits
 * the dates into `fitWidth` px.
 */
export function calendarLayout(
  data: BoardData,
  board: Board,
  calendars: readonly Calendar[],
  opts: { ppy: number | null; breaks: Breaks; fitWidth: number; swapped: boolean }
): CalendarLayout {
  const rows = buildRowLayout(board, data.characters)
  const byId = new Map(data.characters.map((c) => [c.id, c]))

  // Every card with its span (or none), and every visible person's life.
  const placed: { cardId: string; noteId: string; title: string; line: number; span: Span | null; colour: string; noteColor?: string }[] = []
  for (const card of board.cards) {
    if (isManuscriptCard(card)) continue
    const line = rows.lineOfChar.get(card.rowId)
    const note = noteForCard(data.notes, card.noteUid)
    if (line === undefined || !note) continue
    placed.push({
      cardId: card.id,
      noteId: note.id,
      title: note.title,
      line,
      span: cardSpan(note, calendars),
      colour: byId.get(card.rowId)?.colour ?? '#888888',
      noteColor: note.color
    })
  }
  const lives = new Map<number, Interval>()
  for (const l of rows.lines) {
    if (l.kind !== 'row' || isPlotRow(l.char)) continue
    const life = lifeOf(l.char, calendars)
    if (life.born === null && life.died === null) continue
    // #103: from the day of birth, when it is known, to the end of the day of death.
    const first = life.born ?? life.died!
    const last = life.died ?? life.born!
    lives.set(l.index, { start: atOf(first), end: atOf(last), endExcl: afterOf(last) })
  }

  const spans = placed.filter((p) => p.span).map((p) => ({ start: p.span!.start, end: p.span!.end, endExcl: spanEndExcl(p.span!) }))
  const axisItems = [...spans, ...lives.values()]
  // #105: a card dated to the month or day makes the axis fine. Only cards: a birthday
  // alone (often a full date) leaves a board of year dates exactly as it was.
  const fine = placed.some((p) => p.span && (p.span.from || p.span.to))
  const ppy = opts.ppy ?? fitPpy(axisItems, opts.breaks, opts.fitWidth, BREAK_PX, fine)
  const scale = buildScale(axisItems, ppy, opts.breaks, BREAK_PX, fine)

  const lines: CalLine[] = rows.lines.map((line) => {
    const pinned = line.kind === 'row' && isCalendarRow(line.char)
    if (!scale) return { line, pinned, items: [], lanes: 1, life: null }
    const mine = placed
      .filter((p) => p.line === line.index && p.span)
      .map((p) => {
        const t = scale.x(p.span!.start)
        const len = Math.max(0, scale.x(spanEndExcl(p.span!)) - t)
        return { ...p, span: p.span!, t, len, point: isPointSpan(p.span!) }
      })
      .sort((a, b) => a.t - b.t || b.len - a.len)
    const lanesOf = packLanes(mine.map((m) => ({ x0: m.t, x1: m.t + Math.max(m.point ? 12 : m.len, labelRoom(m.title, opts.swapped)) })))
    const items: CalItem[] = mine.map((m, i) => ({
      cardId: m.cardId,
      noteId: m.noteId,
      title: m.title,
      span: m.span,
      t: m.t,
      len: m.len,
      point: m.point,
      lane: lanesOf[i],
      colour: m.colour,
      ...(m.noteColor ? { noteColor: m.noteColor } : {})
    }))
    const life = lives.get(line.index)
    return {
      line,
      pinned,
      items,
      lanes: Math.max(1, ...lanesOf.map((l) => l + 1)),
      life: life ? { t: scale.x(life.start), len: scale.x(life.endExcl!) - scale.x(life.start) } : null
    }
  })
  // Pinned first, keeping their order; the rest after, keeping theirs.
  const ordered = [...lines.filter((l) => l.pinned), ...lines.filter((l) => !l.pinned)]
  const undated = placed.filter((p) => !p.span).map((p) => ({ cardId: p.cardId, noteId: p.noteId, title: p.title }))
  return { scale, lines: ordered, undated }
}

/** The board with its calendar rows hidden too (#60: hidden per board, on the grid and the calendar alike). */
export function withCalendarRowsHidden(board: Board, characters: readonly Character[]): Board {
  const ids = characters.filter(isCalendarRow).map((c) => c.id).filter((id) => !board.hiddenRows.includes(id))
  return ids.length ? { ...board, hiddenRows: [...board.hiddenRows, ...ids] } : board
}

/** The character a line is about, for ages in the hover tip; null for groups. */
export function lineCharacter(line: RowLine): Character | null {
  return line.kind === 'row' ? line.char : null
}

/**
 * Whole years between a birth and a date, for "Age 18" in the hover tip; null
 * without a birth. Rounded down, at the coarser precision of the two (#103): a
 * card dated `2002` for someone born `1984-06-12` is 18, as it was before.
 */
export function ageAt(born: DatePoint | null, at: DatePoint): number | null {
  if (born === null) return null
  const years = at.year - born.year
  const p = coarser(precisionOf(born), precisionOf(at))
  if (p === 'year') return years
  // Before the birthday in that year: a year less.
  return compareAt({ ...at, year: born.year }, born, p) < 0 ? years - 1 : years
}
