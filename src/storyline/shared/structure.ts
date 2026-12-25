/**
 * Story structures on a board (Zyx Plot #139, #140): Hero's Journey, Save the
 * Cat. A structure is a guide drawn above the Manuscript row: beats are bars laid
 * over the board's own columns, acts are worked out from their beats.
 *
 * Every structure used on a board is kept in `board.json` → `structures`, with
 * its own placements, renames and hints; `structure` names the one shown. So
 * switching away and back loses nothing. Labels and hints are copied into the
 * board, so a reader needs no list of built-in structures to draw them.
 *
 * This file is the format: types, lenient reading, and the spans a reader draws.
 * The built-in structures and spreading beats over columns are Zyx Plot's own
 * (`src/core/structures.ts`).
 */
import type { Board } from './types'
import { normalizeProgress } from './cardProgress'

/** One act of a two-level structure: "Act 1", "Departure". Drawn from its beats. */
export interface StructureAct {
  id: string
  label: string
}

/**
 * One beat: "Catalyst", "The Ordeal". Placed like a calendar-row bar: from
 * `colStart` to `colEnd` in board column order, optionally starting and ending
 * part-way into those columns (`startAt` / `endAt`, 0–100, as Zyx Plot #74).
 * Without `colStart` / `colEnd` the beat is unplaced and not drawn.
 */
export interface StructureBeat {
  /** Stable within its structure; never shown. */
  id: string
  label: string
  /** Id of the {@link StructureAct} it belongs to. Absent in a one-level structure. */
  act?: string
  /** What the beat is for, in a sentence: the bar's hover text. */
  hint?: string
  colStart?: string
  colEnd?: string
  startAt?: number
  endAt?: number
}

/** A structure as saved on one board. */
export interface BoardStructure {
  /** Which structure it came from: `save-the-cat`, `heros-journey`. One per id on a board. */
  id: string
  name: string
  /** Top → bottom order. Empty for a one-level structure. */
  acts: StructureAct[]
  /** In story order. */
  beats: StructureBeat[]
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)

/** A beat as read from disk, or null when it has no id. Placement kept only when whole. */
function normalizeBeat(raw: unknown, actIds: Set<string>): StructureBeat | null {
  if (!isObject(raw)) return null
  const id = text(raw.id)
  if (!id) return null
  const act = text(raw.act)
  const hint = text(raw.hint)
  const colStart = text(raw.colStart)
  const colEnd = text(raw.colEnd)
  const placed = colStart !== undefined && colEnd !== undefined
  const startAt = placed ? normalizeProgress(raw.startAt) : undefined
  const endAt = placed ? normalizeProgress(raw.endAt) : undefined
  return {
    id,
    label: text(raw.label) ?? id,
    ...(act !== undefined && actIds.has(act) ? { act } : {}),
    ...(hint !== undefined ? { hint } : {}),
    ...(placed ? { colStart, colEnd } : {}),
    // 0 at the start and 100 at the end are the defaults, so they are not written.
    ...(startAt !== undefined && startAt > 0 ? { startAt } : {}),
    ...(endAt !== undefined && endAt < 100 ? { endAt } : {})
  }
}

function normalizeStructure(raw: unknown): BoardStructure | null {
  if (!isObject(raw)) return null
  const id = text(raw.id)
  if (!id) return null
  const acts: StructureAct[] = []
  for (const a of Array.isArray(raw.acts) ? raw.acts : []) {
    const actId = isObject(a) ? text(a.id) : undefined
    if (!actId || acts.some((x) => x.id === actId)) continue
    acts.push({ id: actId, label: text((a as Record<string, unknown>).label) ?? actId })
  }
  const actIds = new Set(acts.map((a) => a.id))
  const beats: StructureBeat[] = []
  for (const b of Array.isArray(raw.beats) ? raw.beats : []) {
    const beat = normalizeBeat(b, actIds)
    if (beat && !beats.some((x) => x.id === beat.id)) beats.push(beat)
  }
  return { id, name: text(raw.name) ?? id, acts, beats }
}

/**
 * A board's `structure` and `structures`, read leniently, as keys to spread in.
 * Broken entries are dropped, the first of two with one id wins, and a shown id
 * with no saved structure reads as none. Both keys are left out when unused, so
 * a board without a structure is written back exactly as before.
 */
export function withStructures(raw: { structure?: unknown; structures?: unknown }): Pick<Board, 'structure' | 'structures'> {
  const structures: BoardStructure[] = []
  for (const s of Array.isArray(raw.structures) ? raw.structures : []) {
    const st = normalizeStructure(s)
    if (st && !structures.some((x) => x.id === st.id)) structures.push(st)
  }
  const shown = text(raw.structure)
  return {
    ...(shown !== undefined && structures.some((s) => s.id === shown) ? { structure: shown } : {}),
    ...(structures.length > 0 ? { structures } : {})
  }
}

/** The structure the board shows, or null for None. */
export function shownStructure(board: Pick<Board, 'structure' | 'structures'>): BoardStructure | null {
  if (!board.structure) return null
  return board.structures?.find((s) => s.id === board.structure) ?? null
}

/** True when the beat has columns to sit on (whether those columns exist is the board's matter). */
export function isPlaced(beat: StructureBeat): beat is StructureBeat & { colStart: string; colEnd: string } {
  return beat.colStart !== undefined && beat.colEnd !== undefined
}

/**
 * Where something sits, in column units along the board's full column order:
 * `from` 2.4 is 40% into the third column, `to` 5 is the end of the fifth.
 */
export interface ColumnRange {
  from: number
  to: number
}

/**
 * A beat's range in column units, or null when it is unplaced or a column it
 * names isn't on the board. `positions` is the full column order (id → index),
 * as `timelinePositions` gives it. Read either way round, like a card's span:
 * when the end column comes first, the insets are ignored.
 */
export function beatRange(beat: StructureBeat, positions: Map<string, number>): ColumnRange | null {
  if (!isPlaced(beat)) return null
  const a = positions.get(beat.colStart)
  const b = positions.get(beat.colEnd)
  if (a === undefined || b === undefined) return null
  if (a > b) return { from: b, to: a + 1 }
  const start = (beat.startAt ?? 0) / 100
  const end = (beat.endAt ?? 100) / 100
  // A same-column bar whose end isn't after its start covers the whole column (as #74).
  if (a === b && end <= start) return { from: a, to: a + 1 }
  return { from: a + start, to: b + end }
}

/**
 * A beat after columns are deleted (Zyx Plot #144). Beats are a guide and never
 * go with a column, unlike a card whose first or last column is deleted:
 *
 * - its first or last column gone: that end moves inward, to the next column of
 *   its span still there, and loses its inset;
 * - every column of its span gone: it moves to the next column after it (the
 *   one before it at the end of the book), whole; with none left, it is unplaced;
 * - anything else, a middle column included, needs nothing: the span shrinks.
 *
 * `order` is the board's full column order *before* the delete. A beat on a
 * column `order` doesn't know (removed outside Zyx Plot) is left as it is.
 */
export function beatAfterDelete(beat: StructureBeat, gone: ReadonlySet<string>, order: readonly string[]): StructureBeat {
  if (!isPlaced(beat) || (!gone.has(beat.colStart) && !gone.has(beat.colEnd))) return beat
  const a = order.indexOf(beat.colStart)
  const b = order.indexOf(beat.colEnd)
  if (a < 0 || b < 0) return beat
  const { colStart: _s, colEnd: _e, startAt, endAt, ...rest } = beat
  const [lo, hi] = a <= b ? [a, b] : [b, a]
  // Insets belong to an end only while it stays where it was, and only the right way round.
  const forward = a <= b
  const left = order.slice(lo, hi + 1).filter((id) => !gone.has(id))
  if (left.length > 0) {
    const colStart = left[0]
    const colEnd = left[left.length - 1]
    return {
      ...rest,
      colStart,
      colEnd,
      ...(forward && startAt !== undefined && colStart === beat.colStart ? { startAt } : {}),
      ...(forward && endAt !== undefined && colEnd === beat.colEnd ? { endAt } : {})
    }
  }
  const next = order.slice(hi + 1).find((id) => !gone.has(id)) ?? [...order.slice(0, lo)].reverse().find((id) => !gone.has(id))
  return next === undefined ? rest : { ...rest, colStart: next, colEnd: next }
}

/**
 * Every saved structure of a board after columns are deleted (Zyx Plot #144),
 * shown or not, so switching back later finds no broken beats. Unchanged
 * (the same array) when no beat sat on a deleted column.
 */
export function structuresAfterDelete(
  structures: BoardStructure[] | undefined,
  gone: ReadonlySet<string>,
  order: readonly string[]
): BoardStructure[] | undefined {
  if (!structures || gone.size === 0) return structures
  let changed = false
  const next = structures.map((s) => {
    const beats = s.beats.map((b) => beatAfterDelete(b, gone, order))
    if (beats.every((b, i) => b === s.beats[i])) return s
    changed = true
    return { ...s, beats }
  })
  return changed ? next : structures
}

/** An act as drawn: the span of its placed beats. */
export interface ActSpan {
  act: StructureAct
  range: ColumnRange
}

/**
 * Each act from the start of its first placed beat to the end of its last, in
 * the structure's act order. An act with no beat on the board isn't listed.
 */
export function actSpans(structure: BoardStructure, positions: Map<string, number>): ActSpan[] {
  const out: ActSpan[] = []
  for (const act of structure.acts) {
    let range: ColumnRange | null = null
    for (const beat of structure.beats) {
      if (beat.act !== act.id) continue
      const r = beatRange(beat, positions)
      if (!r) continue
      range = range ? { from: Math.min(range.from, r.from), to: Math.max(range.to, r.to) } : r
    }
    if (range) out.push({ act, range })
  }
  return out
}
