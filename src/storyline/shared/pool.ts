/**
 * Zyx Plot #83 (schema 5): one pool of characters per project.
 *
 * Every row file lives in `<project>/characters/`, and each board picks the ones
 * it uses with `board.members`. The one thing about a row that differs between
 * boards is its group (#85), kept in `board.rowGroups`. These helpers turn the
 * pool into what a board sees, the same way for the loader and for a focused
 * reload, so a patched snapshot always equals a fresh read.
 *
 * Pure: no filesystem.
 */
import type { Board, Character, View } from './types'

/** A character as the pool holds it: no `group`, which is per board. */
export function withoutGroup(c: Character): Character {
  if (c.group === undefined) return c
  const { group: _perBoard, ...rest } = c
  return rest
}

/** The pool as one board sees it: each character's `group` from `board.rowGroups`. */
export function boardCast(pool: Character[], board: Board): Character[] {
  const groups = board.rowGroups ?? {}
  return pool.map((c) => {
    const group = groups[c.id]
    return group ? { ...c, group } : c
  })
}

/**
 * `rowGroups` with `id` in `group` (a blank group removes it). The key is left
 * out of the board when no row has a group, so a board that never used groups
 * is written back without it.
 */
export function withRowGroup(board: Board, id: string, group: string | undefined): Board {
  const next = { ...(board.rowGroups ?? {}) }
  const label = group?.trim()
  if (label) next[id] = label
  else delete next[id]
  const { rowGroups: _old, ...rest } = board
  return Object.keys(next).length > 0 ? { ...rest, rowGroups: next } : rest
}

/** Code-unit order, the same as the loader's `Array.prototype.sort()` over file stems. */
const byId = <T extends { id: string }>(a: T, b: T): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * Trees in the loader's order: those `order` lists first, in that order, then
 * any others in id order. Same array back when nothing moved.
 */
export function orderViews(views: View[], order: string[]): View[] {
  const present = new Map(views.map((v) => [v.id, v]))
  const listed = order.filter((id) => present.has(id))
  const listedSet = new Set(listed)
  const rest = views.filter((v) => !listedSet.has(v.id)).sort(byId)
  const next = [...listed.map((id) => present.get(id)!), ...rest]
  return next.every((v, i) => views[i] === v) ? views : next
}
