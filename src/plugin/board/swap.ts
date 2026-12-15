/**
 * Swapping a board's rows and columns (#40, phase 1 #42): chapters as rows and
 * characters as columns. Pure (no Obsidian imports), so it is unit-tested.
 *
 * The grid draws a swapped board as the same grid transposed: each element's
 * grid row and column trade places, and so do the other properties that run
 * along one axis (sticky offset, size, stacking margin, self-alignment). The
 * layout engine (lines × slots) doesn't change at all.
 *
 * Which boards are swapped is a Zyx Plot setting, saved per project and board
 * in the plugin's data, never in the project's files: StoryLine and the
 * published site don't see it.
 */

/** Settings key for one board of one project. */
export const swapKey = (root: string, boardId: string): string => `${root.replace(/^\/+|\/+$/g, '')}::${boardId}`

export function isSwapped(list: readonly string[], root: string, boardId: string): boolean {
  return list.includes(swapKey(root, boardId))
}

/** The list with this board swapped or not. */
export function withSwapped(list: readonly string[], root: string, boardId: string, on: boolean): string[] {
  const key = swapKey(root, boardId)
  const rest = list.filter((k) => k !== key)
  return on ? [...rest, key] : rest
}

/**
 * A project folder was renamed or moved: carry its boards' settings along. A
 * project inside the moved folder moves too.
 */
export function movedSwaps(list: readonly string[], oldRoot: string, newRoot: string): string[] {
  const from = oldRoot.replace(/^\/+|\/+$/g, '')
  const to = newRoot.replace(/^\/+|\/+$/g, '')
  if (from === '' || from === to) return [...list]
  return list.map((key) => {
    const at = key.lastIndexOf('::')
    const root = key.slice(0, at)
    if (root === from) return `${to}${key.slice(at)}`
    if (root.startsWith(`${from}/`)) return `${to}${key.slice(from.length)}`
    return key
  })
}

/** The style properties that trade places on a swapped board. */
const PAIRS: [string, string][] = [
  ['gridRow', 'gridColumn'],
  ['top', 'left'],
  ['height', 'width'],
  ['marginTop', 'marginLeft'],
  ['alignSelf', 'justifySelf']
]

/** A grid element's style, transposed for a swapped board. */
export function swapStyle<T extends Record<string, string | undefined>>(style: T): T {
  const out: Record<string, string | undefined> = { ...style }
  for (const [a, b] of PAIRS) {
    const va = style[a]
    const vb = style[b]
    delete out[a]
    delete out[b]
    if (vb !== undefined) out[a] = vb
    if (va !== undefined) out[b] = va
  }
  return out as T
}
