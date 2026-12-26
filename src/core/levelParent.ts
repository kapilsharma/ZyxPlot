/**
 * #167: where a new column group of a given level goes. In a project with the
 * levels Range › Culture › Century › Year, a new Culture belongs inside a
 * Range, and a new Century inside a Culture; only the top level (Range) has no
 * parent. No Obsidian dependency, so it is unit-tested.
 */
import type { ColumnRef, ColumnTree } from '@shared/columns'

/** Every group, depth first in display order, with its depth (0 = top level). */
function groupsInOrder(tree: ColumnTree): { id: string; depth: number }[] {
  const out: { id: string; depth: number }[] = []
  const walk = (parentId: string | null, depth: number): void => {
    for (const item of tree.childrenOf(parentId)) {
      if (item.kind !== 'node') continue
      out.push({ id: item.node.id, depth })
      walk(item.node.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

/** The groups under `id` (at any depth), in display order. */
function groupsUnder(tree: ColumnTree, id: string): string[] {
  const out: string[] = []
  const walk = (parentId: string): void => {
    for (const item of tree.childrenOf(parentId)) {
      if (item.kind !== 'node') continue
      out.push(item.node.id)
      walk(item.node.id)
    }
  }
  walk(id)
  return out
}

/**
 * The group a new group at `level` goes inside: `null` for the top level, a
 * group id of the level above, or `undefined` when the level above has no group
 * yet (add one of those first).
 *
 * With a column or group selected, the one at the level above that holds it, or
 * the last such group inside it when it is higher up; otherwise the last group
 * of the level above, where a new one is most often wanted.
 */
export function parentForLevel(tree: ColumnTree, level: number, selected: ColumnRef | null): string | null | undefined {
  if (level <= 0) return null
  const above = level - 1
  const all = groupsInOrder(tree)
  const atAbove = all.filter((g) => g.depth === above).map((g) => g.id)
  if (atAbove.length === 0) return undefined
  if (selected) {
    // The selected item itself, or the group of the level above that holds it.
    let ref: ColumnRef | null = selected
    while (ref) {
      if (ref.kind === 'node' && tree.depthOf(ref) === above && tree.node(ref.id)) return ref.id
      const parent = tree.parentOf(ref)
      ref = parent ? { kind: 'node', id: parent } : null
    }
    // A group higher up: the last group of the level above inside it.
    if (selected.kind === 'node' && tree.node(selected.id) && tree.depthOf(selected) < above) {
      const inside = groupsUnder(tree, selected.id).filter((id) => tree.depthOf({ kind: 'node', id }) === above)
      if (inside.length > 0) return inside[inside.length - 1]
    }
  }
  return atAbove[atAbove.length - 1]
}
