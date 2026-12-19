import type { Board } from '@shared/types'

/**
 * Which preset the board is showing (#96), so the Presets dropdown can name it.
 * Pure (no Obsidian imports), so it is unit-tested.
 *
 * A preset is in use when its hidden rows and columns are the board's, in any
 * order. Ids that name no row or column any more (`known`) are left out on both
 * sides, so a deleted row doesn't stop a preset from matching. When several
 * presets match, the first one wins; when none does, the result is null.
 */
export function presetInUse(board: Pick<Board, 'hiddenRows' | 'hiddenCols' | 'presets'>, known: ReadonlySet<string>): string | null {
  const key = (ids: readonly string[]): string => [...new Set(ids.filter((id) => known.has(id)))].sort().join('\n')
  const rows = key(board.hiddenRows)
  const cols = key(board.hiddenCols)
  return board.presets.find((p) => key(p.hiddenRows) === rows && key(p.hiddenCols) === cols)?.name ?? null
}
