/**
 * Zyx Plot #88: merge two characters into one.
 *
 * The schema 5 upgrade (#82) never merges two boards' characters that share an
 * id — they may be one person or two — so it renames one (`mina-harker-2`).
 * Authors can also make duplicates by hand. This folds `drop` into `keep`:
 * everything that pointed at `drop` points at `keep`, and `drop`'s file goes.
 *
 * Pure: the IPC handler does the reading and writing.
 */
import type { Board, Character, View } from './types'

const dedupe = (ids: string[]): string[] => [...new Set(ids)]
const swap = (dropId: string, keepId: string) => (id: string): string => (id === dropId ? keepId : id)

/**
 * The kept character after the merge. Its own fields win; a field it leaves
 * empty is taken from `drop`, so nothing either of them knew is lost. A family
 * link between the two of them (one the other's spouse, say) is dropped: a
 * person can't be their own spouse or parent.
 */
export function mergedCharacter(keep: Character, drop: Character): Character {
  const out: Record<string, unknown> = { ...keep }
  for (const [key, value] of Object.entries(drop)) {
    if (key === 'id' || key === 'hasNote') continue
    if (out[key] === undefined) out[key] = value
  }
  if (drop.custom || keep.custom) out.custom = { ...(drop.custom ?? {}), ...(keep.custom ?? {}) }
  if (keep.tags || drop.tags) out.tags = dedupe([...(keep.tags ?? []), ...(drop.tags ?? [])])
  const merged = out as unknown as Character
  merged.id = keep.id
  const me = new Set([keep.id, drop.id])
  if (merged.father && me.has(merged.father)) delete merged.father
  if (merged.mother && me.has(merged.mother)) delete merged.mother
  const spouse = dedupe([...(keep.spouse ?? []), ...(drop.spouse ?? [])]).filter((s) => !me.has(s))
  if (spouse.length) merged.spouse = spouse
  else delete merged.spouse
  delete merged.hasNote
  return merged
}

/** Everyone else whose family links named `drop`: they now name `keep`. */
export function mergeReferences(all: Character[], keepId: string, dropId: string): Character[] {
  const out: Character[] = []
  const to = swap(dropId, keepId)
  for (const c of all) {
    if (c.id === keepId || c.id === dropId) continue
    const touches = c.father === dropId || c.mother === dropId || (c.spouse?.includes(dropId) ?? false)
    if (!touches) continue
    const next: Character = { ...c }
    if (c.father) next.father = to(c.father)
    if (c.mother) next.mother = to(c.mother)
    if (c.spouse) next.spouse = dedupe(c.spouse.map(to))
    out.push(next)
  }
  return out
}

/** True when a board names `id` anywhere a row is referenced. */
export function boardNames(board: Board, id: string): boolean {
  return (
    (board.members?.includes(id) ?? false) ||
    board.cards.some((c) => c.rowId === id) ||
    board.rowOrder.includes(id) ||
    board.rowGroupOrder.includes(id) ||
    board.hiddenRows.includes(id) ||
    board.presets.some((p) => p.hiddenRows.includes(id)) ||
    id in (board.rowGroups ?? {})
  )
}

/**
 * A board after the merge: `drop`'s cards, membership, place in the order,
 * hidden state and presets become `keep`'s. Where both had a place, `keep`'s
 * stays. `keep`'s group on this board wins; if it had none, `drop`'s is taken.
 */
export function mergeOnBoard(board: Board, keepId: string, dropId: string): Board {
  const to = swap(dropId, keepId)
  const groups = { ...(board.rowGroups ?? {}) }
  if (groups[keepId] === undefined && groups[dropId] !== undefined) groups[keepId] = groups[dropId]
  delete groups[dropId]
  const { rowGroups: _old, ...rest } = board
  return {
    ...rest,
    members: board.members ? dedupe(board.members.map(to)) : null,
    cards: board.cards.map((c) => (c.rowId === dropId ? { ...c, rowId: keepId } : c)),
    rowOrder: dedupe(board.rowOrder.map(to)),
    rowGroupOrder: dedupe(board.rowGroupOrder.map(to)),
    hiddenRows: dedupe(board.hiddenRows.map(to)),
    presets: board.presets.map((p) => ({ ...p, hiddenRows: dedupe(p.hiddenRows.map(to)) })),
    ...(Object.keys(groups).length > 0 ? { rowGroups: groups } : {})
  }
}

/** True when a tree names `id`. */
export function viewNames(view: View, id: string): boolean {
  return (
    view.root === id ||
    (view.members?.includes(id) ?? false) ||
    view.hidden.includes(id) ||
    view.collapsed.includes(id) ||
    id in (view.overrides ?? {})
  )
}

/** A tree after the merge. A hand-placed position of `keep` stays; `drop`'s is used only if `keep` had none. */
export function mergeInView(view: View, keepId: string, dropId: string): View {
  const to = swap(dropId, keepId)
  const overrides = { ...view.overrides }
  if (overrides[keepId] === undefined && overrides[dropId] !== undefined) overrides[keepId] = overrides[dropId]
  delete overrides[dropId]
  return {
    ...view,
    root: view.root === dropId ? keepId : view.root,
    members: view.members ? dedupe(view.members.map(to)) : null,
    hidden: dedupe(view.hidden.map(to)),
    collapsed: dedupe(view.collapsed.map(to)),
    overrides
  }
}

/** `keep`'s note with `drop`'s appended under a heading, so no note is lost. Empty notes add nothing. */
export function mergedNote(keepBody: string, dropBody: string, dropName: string): string {
  const extra = dropBody.trim()
  if (!extra) return keepBody
  const head = keepBody.replace(/\s+$/, '')
  return `${head ? `${head}\n\n` : ''}## Merged from ${dropName}\n\n${extra}\n`
}
