import type { Board, Card, Character } from '@shared/types'
import { orderedRowBlockKeys, reorderRowBlocks, reorderRowMember, visibleRows } from '@renderer/components/board/grid-utils'
import { positionedBar } from '../../core/barInsets'

/**
 * Moving things on the board without dragging (#48): drag and drop doesn't
 * work with touch in Obsidian's mobile app, and a menu item is handy on
 * desktop too. Pure, so it is unit-tested; the drag handlers use the same
 * rules, so a move by menu lands where the same drag would.
 */

/**
 * A card moved to start at `colId` on `rowId`, keeping how many columns it
 * spans (cut short at the last column), as dropping it there does.
 */
export function movedCard(card: Card, rowId: string, colId: string, columnOrder: readonly string[]): Card {
  const a = columnOrder.indexOf(card.colStart)
  const b = columnOrder.indexOf(card.colEnd)
  const width = Math.abs(b - a)
  const start = columnOrder.indexOf(colId)
  const end = Math.min(columnOrder.length - 1, start + width)
  return { ...card, rowId, colStart: colId, colEnd: columnOrder[end] }
}

/**
 * A card that covers the columns from `first` to `last` (#204), given in either
 * order, as dragging its edges does. A calendar-row bar keeps how far into its
 * columns it starts and ends, unless that would turn it inside out.
 */
export function spannedCard(card: Card, first: string, last: string, columnOrder: readonly string[]): Card {
  const a = columnOrder.indexOf(first)
  const b = columnOrder.indexOf(last)
  if (a < 0 || b < 0) return card
  const next = { ...card, colStart: columnOrder[Math.min(a, b)], colEnd: columnOrder[Math.max(a, b)] }
  if (card.startAt === undefined && card.endAt === undefined) return next
  return positionedBar(next, card.startAt ?? 0, card.endAt ?? 100)
}

/**
 * Move a row one place up or down (#48), as dragging its header does: inside
 * its row group, or, for a row in no group, among the top-level rows and
 * groups. The board with the new order, or null when it can't move that way
 * (first or last, or not shown).
 */
export function movedRow(board: Board, characters: Character[], rowId: string, dir: -1 | 1): Board | null {
  const rows = visibleRows(board, characters)
  const row = rows.find((c) => c.id === rowId)
  if (!row) return null
  const group = row.group ?? null
  if (group !== null) {
    const members = rows.filter((c) => (c.group ?? null) === group)
    const i = members.findIndex((c) => c.id === rowId)
    const other = members[i + dir]
    if (!other) return null
    // "Put the first before the second" is how a drop reorders.
    const [first, second] = dir < 0 ? [rowId, other.id] : [other.id, rowId]
    return { ...board, rowOrder: reorderRowMember(board, characters, first, second) }
  }
  const keys = orderedRowBlockKeys(board, characters)
  const i = keys.indexOf(rowId)
  const other = keys[i + dir]
  if (i < 0 || other === undefined) return null
  const [first, second] = dir < 0 ? [rowId, other] : [other, rowId]
  return { ...board, rowGroupOrder: reorderRowBlocks(board, characters, first, second) }
}

/** The board ids with `id` one place left (-1) or right (1), or null at an end. */
export function movedBoard(ids: readonly string[], id: string, dir: -1 | 1): string[] | null {
  const i = ids.indexOf(id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= ids.length) return null
  const next = [...ids]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}
