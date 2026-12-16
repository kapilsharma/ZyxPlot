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

/** A board's key after its project folder moved from `from` to `to` (both normalized). */
function movedKey(key: string, from: string, to: string): string {
  const at = key.lastIndexOf('::')
  const root = key.slice(0, at)
  if (root === from) return `${to}${key.slice(at)}`
  if (root.startsWith(`${from}/`)) return `${to}${key.slice(from.length)}`
  return key
}

const trimSlashes = (p: string): string => p.replace(/^\/+|\/+$/g, '')

/**
 * A project folder was renamed or moved: carry its boards' settings along. A
 * project inside the moved folder moves too.
 */
export function movedSwaps(list: readonly string[], oldRoot: string, newRoot: string): string[] {
  const from = trimSlashes(oldRoot)
  const to = trimSlashes(newRoot)
  if (from === '' || from === to) return [...list]
  return list.map((key) => movedKey(key, from, to))
}

/** The same for a per-board value, such as a swapped board's chapter-column width (#43). */
export function movedSwapValues<T>(values: Readonly<Record<string, T>>, oldRoot: string, newRoot: string): Record<string, T> {
  const from = trimSlashes(oldRoot)
  const to = trimSlashes(newRoot)
  if (from === '' || from === to) return { ...values }
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [movedKey(k, from, to), v]))
}

/**
 * Chapter-row heights on a swapped board (#43). Each row starts at `base`; a
 * card that needs more room (an image card) makes the rows it spans tall
 * enough between them, shared evenly; a measured height (a row grown by an
 * expanded card) wins when it is larger.
 */
export function slotSizes(
  count: number,
  base: number,
  needs: readonly { start: number; end: number; size: number }[],
  measured: (index: number) => number | undefined
): number[] {
  const sizes = new Array<number>(count).fill(base)
  for (const n of needs) {
    const start = Math.max(0, n.start)
    const end = Math.min(count - 1, n.end)
    if (end < start) continue
    let sum = 0
    for (let i = start; i <= end; i++) sum += sizes[i]
    if (sum >= n.size) continue
    const each = n.size / (end - start + 1)
    for (let i = start; i <= end; i++) sizes[i] = Math.max(sizes[i], each)
  }
  for (let i = 0; i < count; i++) {
    const m = measured(i)
    if (m !== undefined && m > sizes[i]) sizes[i] = m
  }
  return sizes
}

/** Running offsets from `start`: `tops[i]` is where item `i` begins, `tops[n]` where the last ends. */
export function offsets(start: number, sizes: readonly number[]): number[] {
  const tops = new Array<number>(sizes.length + 1)
  tops[0] = start
  for (let i = 0; i < sizes.length; i++) tops[i + 1] = tops[i] + sizes[i]
  return tops
}

/** The style properties that trade places on a swapped board. */
const PAIRS: [string, string][] = [
  ['gridRow', 'gridColumn'],
  ['top', 'left'],
  ['height', 'width'],
  ['marginTop', 'marginLeft'],
  // #74: a calendar-row bar's inset at its end.
  ['marginBottom', 'marginRight'],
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
