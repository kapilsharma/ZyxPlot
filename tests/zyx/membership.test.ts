import { describe, it, expect } from 'vitest'
import type { ProjectSnapshot } from '@shared/ipc'
import type { Board, Character } from '@shared/types'
import { boardsUsing, deleteEverywhereMessage, isMember, removeBlocked } from '../../src/plugin/membership'

/** Which boards use a character (Zyx Plot #84). */

const mina: Character = { id: 'mina', type: 'character', name: 'Mina', colour: '#888888' }

const board = (id: string, over: Partial<Board> = {}): Board => ({
  id,
  name: id.toUpperCase(),
  cards: [],
  hiddenRows: [],
  hiddenCols: [],
  presets: [],
  members: [],
  rowOrder: [],
  rowGroupOrder: [],
  colOrder: [],
  collapsedRowGroups: [],
  collapsedColGroups: [],
  zoom: 1,
  views: [],
  ...over
})

const card = (rowId: string, id = 'c') => ({ id, noteUid: 'n', rowId, colStart: 'x', colEnd: 'x' })

const snapshot = (boards: Board[]): ProjectSnapshot =>
  ({
    root: '/p',
    characters: [mina],
    views: [],
    places: [],
    project: { schemaVersion: 5, name: 'P', timelineLabel: 'Chapter', boards: boards.map((b) => b.id), created: '', lastOpened: '', families: {} },
    boards: boards.map((b) => ({ board: b, characters: [mina], timeline: [], colGroups: [], notes: [], views: [], problems: [] }))
  }) as ProjectSnapshot

describe('removeBlocked', () => {
  it('blocks taking a row off while it has cards, and says how many', () => {
    const b = board('b1', { members: ['mina'], cards: [card('mina', 'c1'), card('mina', 'c2')] })
    expect(removeBlocked(b, mina)).toMatch(/Mina has 2 cards on this board/)
    expect(removeBlocked(board('b1', { members: ['mina'] }), mina)).toBeNull()
  })
})

describe('isMember', () => {
  it('reads null members as everyone (a pre-v0.6.0 board)', () => {
    expect(isMember(board('b', { members: null }), 'mina')).toBe(true)
    expect(isMember(board('b', { members: [] }), 'mina')).toBe(false)
  })
})

describe('boardsUsing / deleteEverywhereMessage', () => {
  it('lists every board the character is on, with its cards', () => {
    const snap = snapshot([
      board('b1', { members: ['mina'], cards: [card('mina')] }),
      board('b2'),
      board('b3', { members: ['mina'] })
    ])
    expect(boardsUsing(snap, 'mina')).toEqual([
      { boardId: 'b1', name: 'B1', cards: 1 },
      { boardId: 'b3', name: 'B3', cards: 0 }
    ])
    const msg = deleteEverywhereMessage(snap, mina)
    expect(msg).toContain('• B1: 1 card')
    expect(msg).toContain('• B3: a row, no cards')
    expect(msg).not.toContain('B2')
  })

  it('says so when the character is on no board', () => {
    expect(deleteEverywhereMessage(snapshot([board('b1')]), mina)).toContain('not on any board')
  })
})
