import { describe, expect, it } from 'vitest'
import type { Board, Card, ColumnGroup, TimelineUnit } from '@shared/types'
import { MANUSCRIPT_ROW_ID } from '@shared/manuscript'
import { cardsHiddenByLevel, hiddenCardsMessage } from '../../src/core/manuscriptLevelChange'

// #121: changing the Manuscript level takes cards at the old level off the board.

// Part One › Chapter 1 (s1, s2); Prologue, a column straight at the top.
const colGroups: ColumnGroup[] = [
  { id: 'part-1', type: 'colgroup', label: 'Part One', order: 2 },
  { id: 'ch-1', type: 'colgroup', label: 'Chapter 1', parent: 'part-1', order: 1 }
]
const timeline: TimelineUnit[] = [
  { id: 'prologue', label: 'Prologue', order: 1 },
  { id: 's1', label: 'Scene 1', order: 1, parent: 'ch-1' },
  { id: 's2', label: 'Scene 2', order: 2, parent: 'ch-1' }
]
const card = (id: string, cell?: Card['cell']): Card => ({
  id,
  noteUid: `n_${id}`,
  rowId: cell ? MANUSCRIPT_ROW_ID : 'ana',
  colStart: 's1',
  colEnd: 's1',
  ...(cell ? { cell } : {})
})
const board = (...cards: Card[]): { board: Board; colGroups: ColumnGroup[]; timeline: TimelineUnit[] } => ({
  board: { id: 'b', name: 'B', cards } as unknown as Board,
  colGroups,
  timeline
})

const chapter = card('c', { kind: 'node', id: 'ch-1' })
const prologue = card('p', { kind: 'unit', id: 'prologue' })
const plain = card('x')

describe('cardsHiddenByLevel', () => {
  it('counts the cards at the old level, over all boards', () => {
    expect(cardsHiddenByLevel([board(chapter, plain), board(chapter)], 1, 0)).toBe(2)
  })

  it('leaves out a column that is a cell at both levels', () => {
    expect(cardsHiddenByLevel([board(chapter, prologue)], 1, 0)).toBe(1)
  })

  it('counts every drawn card when the row is switched off', () => {
    expect(cardsHiddenByLevel([board(chapter, prologue, plain)], 1, null)).toBe(2)
  })

  it('is 0 when nothing changes, when the row was off, and with no manuscript cards', () => {
    expect(cardsHiddenByLevel([board(chapter)], 1, 1)).toBe(0)
    expect(cardsHiddenByLevel([board(chapter)], null, 1)).toBe(0)
    expect(cardsHiddenByLevel([board(plain)], 1, null)).toBe(0)
  })

  it('leaves out cards that are already hidden', () => {
    expect(cardsHiddenByLevel([board(chapter)], 0, 2)).toBe(0)
  })

  it('counts a board whose Manuscript row is hidden with 👀', () => {
    const b = board(chapter)
    b.board.hideManuscriptRow = true
    expect(cardsHiddenByLevel([b], 1, 0)).toBe(1)
  })
})

describe('hiddenCardsMessage', () => {
  it('names the level and says nothing is deleted', () => {
    expect(hiddenCardsMessage(1, 'Chapter')).toBe('1 manuscript card is at Chapter level. It will be hidden until you switch back. Nothing is deleted.')
    expect(hiddenCardsMessage(4, 'Chapter')).toBe('4 manuscript cards are at Chapter level. They will be hidden until you switch back. Nothing is deleted.')
  })
})
