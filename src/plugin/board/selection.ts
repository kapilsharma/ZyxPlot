/**
 * Which cards are "selected" on a board (#148): the cards of the note being
 * edited. Pure, so it is unit-tested; the board view feeds it the file of the
 * active editor and passes the answer to the grid.
 */
import type { BoardData } from '@shared/ipc'
import { join, normalize } from '@main/data/paths'

/**
 * The cards on `data`'s board whose note is the file at `path` (vault path).
 * Empty for any other file, so a note that isn't on this board clears the
 * selection. A note on the board more than once gives all its cards.
 */
export function cardsOfNote(root: string, data: Pick<BoardData, 'board' | 'notes'>, path: string): string[] {
  // `normalize` drops the trailing slash, so add it back.
  const prefix = normalize(join(root, 'boards', data.board.id, 'notes')) + '/'
  const p = normalize(path)
  if (!p.startsWith(prefix)) return []
  const rest = p.slice(prefix.length)
  if (rest.includes('/') || !rest.endsWith('.md')) return []
  const noteId = rest.slice(0, -'.md'.length)
  const uid = data.notes.find((n) => n.id === noteId)?.uid
  if (!uid) return []
  return data.board.cards.filter((c) => c.noteUid === uid).map((c) => c.id)
}
