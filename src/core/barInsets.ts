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

/** Bars snap to tenths of a column. */
export const INSET_STEP = 10

/** A fraction of a column (0–1) to the nearest step, as a percentage. */
export function snapPercent(frac: number): number {
  return Math.min(100, Math.max(0, Math.round((frac * 100) / INSET_STEP) * INSET_STEP))
}

/** The card with these insets, leaving out the defaults (0 at the start, 100 at the end) so board.json stays as it was. */
export function withInsets(card: Card, startAt: number | undefined, endAt: number | undefined): Card {
  const { startAt: _s, endAt: _e, ...rest } = card
  return {
    ...rest,
    ...(startAt !== undefined && startAt > 0 ? { startAt } : {}),
    ...(endAt !== undefined && endAt < 100 ? { endAt } : {})
  }
}

/**
 * The card after dragging one end of its bar to `percent` into column `unitId`.
 * The bar never turns inside out: it stays at least one step long.
 * `order` is the board's full column order (hidden columns too).
 */
export function resizedBar(card: Card, edge: 'start' | 'end', unitId: string, percent: number, order: readonly string[]): Card {
  const at = order.indexOf(unitId)
  const first = order.indexOf(card.colStart)
  const last = order.indexOf(card.colEnd)
  if (at < 0 || first < 0 || last < 0) return card
  const insets = cardInsets(card)
  let start = first * 100 + Math.round(insets.start * 100)
  let end = last * 100 + Math.round(insets.end * 100)
  const pos = at * 100 + percent
  if (edge === 'start') start = Math.min(pos, end - INSET_STEP)
  else end = Math.max(pos, start + INSET_STEP)
  start = Math.max(0, start)
  end = Math.min(order.length * 100, end)
  // The start is in the column it falls in (0–90%); the end in the one it falls at the end of (10–100%).
  const startCol = Math.min(order.length - 1, Math.floor(start / 100))
  const endCol = Math.max(0, Math.ceil(end / 100) - 1)
  return withInsets({ ...card, colStart: order[startCol], colEnd: order[endCol] }, start - startCol * 100, end - endCol * 100)
}

/** The card with insets typed in a form (whole numbers, %), kept the right way round: the end at least a step after the start in one column. */
export function positionedBar(card: Card, startAt: number, endAt: number): Card {
  if (card.colStart === card.colEnd && endAt <= startAt) endAt = Math.min(100, startAt + INSET_STEP)
  if (card.colStart === card.colEnd && endAt <= startAt) startAt = endAt - INSET_STEP
  return withInsets(card, startAt, endAt)
}
