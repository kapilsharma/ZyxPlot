/**
 * What changing the project's Manuscript level would hide (#121). A manuscript
 * card is drawn only while its cell is a column at the project's level, so
 * another level, or Off, takes it off every board. Nothing is deleted, but
 * without a word it looks like lost work. No Obsidian dependency, so it is
 * unit-tested.
 */
import { cellKey, isManuscriptCard, manuscriptCells, manuscriptLevel } from '@shared/manuscript'
import type { BoardData } from '@shared/ipc'

type Columns = Pick<BoardData, 'board' | 'colGroups' | 'timeline'>

/**
 * How many manuscript cards the boards draw at level `from` and would not at
 * `to` (null = Off). Cards that aren't drawn now are not counted: this change
 * doesn't hide them. A board that hides its Manuscript row with 👀 counts too,
 * as its cards would be missing when the row is shown again.
 */
export function cardsHiddenByLevel(boards: Columns[], from: number | null, to: number | null): number {
  if (from === null || from === to) return 0
  let hidden = 0
  for (const { board, colGroups, timeline } of boards) {
    const cards = board.cards.filter((c) => isManuscriptCard(c) && c.cell)
    if (cards.length === 0) continue
    const keysAt = (level: number | null): Set<string> =>
      new Set(level === null ? [] : manuscriptCells(colGroups, timeline, level).map((c) => cellKey(c.ref)))
    const now = keysAt(from)
    const then = keysAt(to)
    hidden += cards.filter((c) => now.has(cellKey(c.cell!)) && !then.has(cellKey(c.cell!))).length
  }
  return hidden
}

/**
 * The boards that follow the project's level (#106): those without one of their
 * own. Changing the project's level can hide cards only on these.
 */
export function boardsOnProjectLevel<T extends Pick<BoardData, 'board'>>(boards: T[]): T[] {
  return boards.filter((b) => manuscriptLevel(b.board) === null)
}

/**
 * A Manuscript level dropdown's choices (#106): one per column level, by its
 * name, plus `current` when the project no longer has that level, so a saved
 * value is never shown as another.
 */
export function manuscriptLevelChoices(levelNames: string[], current: number | null): { value: string; label: string }[] {
  const out = levelNames.map((label, i) => ({ value: String(i), label }))
  if (current !== null && current >= levelNames.length) out.push({ value: String(current), label: `Level ${current + 1}` })
  return out
}

/** The warning's text; `levelName` is what the current level is called ("Chapter"). */
export function hiddenCardsMessage(count: number, levelName: string): string {
  return count === 1
    ? `1 manuscript card is at ${levelName} level. It will be hidden until you switch back. Nothing is deleted.`
    : `${count} manuscript cards are at ${levelName} level. They will be hidden until you switch back. Nothing is deleted.`
}
