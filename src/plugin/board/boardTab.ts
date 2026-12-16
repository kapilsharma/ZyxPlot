import type { Board } from '@shared/types'

/** The hint at the top of every board tab's tooltip. */
export const BOARD_TAB_HINT = 'Drag to reorder · double-click or right-click to edit name and description · right-click to delete'

/**
 * A board tab's tooltip (#34): the hint, then `---` and the board's description
 * if it has one, and how far along it is (#63). Plain text, shown as written
 * (line breaks kept, no Markdown).
 */
export function boardTabTitle(board: Pick<Board, 'description' | 'progress'>): string {
  const description = board.description?.trim()
  const parts = [BOARD_TAB_HINT]
  if (description || board.progress !== undefined) parts.push('---')
  if (description) parts.push(description)
  if (board.progress !== undefined) parts.push(`${board.progress}% complete`)
  return parts.join('\n')
}
