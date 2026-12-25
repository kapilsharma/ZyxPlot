/**
 * Bars that start and end inside a column (#74), on calendar rows: a card's
 * `startAt` / `endAt` in board.json, 0–100 (% of its first / last column).
 * No Obsidian dependency, so it is unit-tested.
 *
 * A position along the board is a column (by its place in the board's full
 * column order) and a percentage into it; `column × 100 + percent` puts them
 * on one line, so 60% into column 2 is 260.
 */
import type { Card } from '@shared/types'
import { cardInsets } from '@renderer/components/board/grid-utils'

/**
 * Anything placed like a calendar-row bar: a card, or a story-structure beat
 * (#142), which has the same four keys.
 */
export type Bar = Pick<Card, 'colStart' | 'colEnd' | 'startAt' | 'endAt'>

/** Bars snap to tenths of a column. */
export const INSET_STEP = 10

/** A fraction of a column (0–1) to the nearest step, as a percentage. */
export function snapPercent(frac: number): number {
  return Math.min(100, Math.max(0, Math.round((frac * 100) / INSET_STEP) * INSET_STEP))
}

/** The card with these insets, leaving out the defaults (0 at the start, 100 at the end) so board.json stays as it was. */
export function withInsets<T extends Bar>(card: T, startAt: number | undefined, endAt: number | undefined): T {
  const { startAt: _s, endAt: _e, ...rest } = card
  return {
    ...rest,
    ...(startAt !== undefined && startAt > 0 ? { startAt } : {}),
    ...(endAt !== undefined && endAt < 100 ? { endAt } : {})
  } as T
}

/**
 * A bar from its start and end on the `column × 100 + percent` line: the start
 * in the column it falls in (0–90%), the end in the one it falls at the end of
 * (10–100%).
 */
function fromPositions<T extends Bar>(bar: T, start: number, end: number, order: readonly string[]): T {
  const startCol = Math.min(order.length - 1, Math.floor(start / 100))
  const endCol = Math.max(0, Math.ceil(end / 100) - 1)
  return withInsets({ ...bar, colStart: order[startCol], colEnd: order[endCol] }, start - startCol * 100, end - endCol * 100)
}

/** Where a bar starts and ends on the `column × 100 + percent` line, or null when a column it names isn't in `order`. */
export function barPositions(bar: Bar, order: readonly string[]): { start: number; end: number } | null {
  const first = order.indexOf(bar.colStart)
  const last = order.indexOf(bar.colEnd)
  if (first < 0 || last < 0) return null
  const insets = cardInsets(bar)
  return { start: first * 100 + Math.round(insets.start * 100), end: last * 100 + Math.round(insets.end * 100) }
}

/**
 * The bar moved along the board by `delta` (column × 100 + percent units), its
 * length kept; it stops at either end of the board. #142: dragging a beat.
 */
export function movedBar<T extends Bar>(bar: T, delta: number, order: readonly string[]): T {
  const at = barPositions(bar, order)
  if (!at) return bar
  const len = at.end - at.start
  const start = Math.max(0, Math.min(order.length * 100 - len, at.start + delta))
  return fromPositions(bar, start, start + len, order)
}

/**
 * The card after dragging one end of its bar to `percent` into column `unitId`.
 * The bar never turns inside out: it stays at least one step long.
 * `order` is the board's full column order (hidden columns too).
 */
export function resizedBar<T extends Bar>(card: T, edge: 'start' | 'end', unitId: string, percent: number, order: readonly string[]): T {
  const at = order.indexOf(unitId)
  const now = barPositions(card, order)
  if (at < 0 || !now) return card
  let { start, end } = now
  const pos = at * 100 + percent
  if (edge === 'start') start = Math.min(pos, end - INSET_STEP)
  else end = Math.max(pos, start + INSET_STEP)
  start = Math.max(0, start)
  end = Math.min(order.length * 100, end)
  return fromPositions(card, start, end, order)
}

/** The card with insets typed in a form (whole numbers, %), kept the right way round: the end at least a step after the start in one column. */
export function positionedBar<T extends Bar>(card: T, startAt: number, endAt: number): T {
  if (card.colStart === card.colEnd && endAt <= startAt) endAt = Math.min(100, startAt + INSET_STEP)
  if (card.colStart === card.colEnd && endAt <= startAt) startAt = endAt - INSET_STEP
  return withInsets(card, startAt, endAt)
}
