import type { ProjectSnapshot } from '@shared/ipc'
import type { Board, Character } from '@shared/types'

/**
 * Zyx Plot #84: which boards use a character. Since schema 5 every character is
 * the project's (#83) and a board picks the ones it uses, so the questions the
 * Characters tab and the board ask before changing membership live here. Pure.
 */

/** How many cards a character has on a board. */
export function cardCount(board: Board, id: string): number {
  return board.cards.filter((c) => c.rowId === id).length
}

/** Is the character a row on this board? `members: null` (a pre-v0.6.0 board) means everyone. */
export function isMember(board: Board, id: string): boolean {
  return board.members === null || board.members.includes(id)
}

export interface BoardUse {
  boardId: string
  name: string
  cards: number
}

/** Every board the character is a row on, or has cards on, with its card count. */
export function boardsUsing(snapshot: ProjectSnapshot, id: string): BoardUse[] {
  return snapshot.boards
    .map(({ board }) => ({ boardId: board.id, name: board.name, cards: cardCount(board, id), member: isMember(board, id) }))
    .filter((b) => b.member || b.cards > 0)
    .map(({ boardId, name, cards }) => ({ boardId, name, cards }))
}

/**
 * Why the character can't be taken off this board, or null when it can. A row
 * with cards is blocked rather than taking the cards with it: the author moves
 * or deletes them first, so no scene is lost by accident.
 */
export function removeBlocked(board: Board, c: Character, rowWord = 'row'): string | null {
  const n = cardCount(board, c.id)
  if (n === 0) return null
  return `${c.name} has ${n} card${n === 1 ? '' : 's'} on this board. Move or delete ${n === 1 ? 'it' : 'them'} first, then take this ${rowWord} off the board.`
}

/** The confirmation text for Delete everywhere: what goes, board by board. */
export function deleteEverywhereMessage(snapshot: ProjectSnapshot, c: Character): string {
  const uses = boardsUsing(snapshot, c.id)
  const lines = uses.map((u) => `• ${u.name}: ${u.cards === 0 ? 'a row, no cards' : `${u.cards} card${u.cards === 1 ? '' : 's'}`}`)
  const where = uses.length === 0 ? 'They are not on any board.' : `They are on:\n${lines.join('\n')}`
  return `Delete "${c.name}" from the whole project? Their file, their cards on every board, and their place on every family tree are removed. This can’t be undone.\n\n${where}`
}
