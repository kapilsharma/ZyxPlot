import { describe, it, expect } from 'vitest'
import { defaultView, type Board, type Character } from '@shared/types'
import { mergeInView, mergeOnBoard, mergeReferences, mergedCharacter, mergedNote } from '@shared/merge'

/** Merge duplicates (Zyx Plot #88): the pure part. */

const char = (id: string, over: Partial<Character> = {}): Character => ({ id, type: 'character', name: id, colour: '#888888', ...over })

const board = (over: Partial<Board> = {}): Board => ({
  id: 'b',
  name: 'B',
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

describe('mergedCharacter', () => {
  it('keeps the kept character’s fields and fills only the gaps from the other', () => {
    const keep = char('mina', { name: 'Mina Harker', role: 'Teacher', tags: ['narrator'], custom: { voice: 'calm' } })
    const drop = char('mina-2', { name: 'Mina Murray', role: 'Assistant', age: 24, tags: ['hunter'], custom: { voice: 'loud', home: 'Exeter' } })
    const out = mergedCharacter(keep, drop)
    expect(out).toMatchObject({ id: 'mina', name: 'Mina Harker', role: 'Teacher', age: 24 })
    expect(out.tags).toEqual(['narrator', 'hunter'])
    expect(out.custom).toEqual({ voice: 'calm', home: 'Exeter' })
  })

  it('drops a family link between the two, since one person can’t be their own spouse', () => {
    const out = mergedCharacter(char('a', { spouse: ['a-2', 'x'] }), char('a-2', { spouse: ['a', 'y'], father: 'a' }))
    expect(out.spouse).toEqual(['x', 'y'])
    expect(out.father).toBeUndefined()
  })
})

describe('mergeReferences', () => {
  it('points other people’s parents and spouses at the kept one, once', () => {
    const all = [char('a'), char('a-2'), char('kid', { mother: 'a-2' }), char('jon', { spouse: ['a', 'a-2'] }), char('other')]
    const out = mergeReferences(all, 'a', 'a-2')
    expect(out.map((c) => c.id)).toEqual(['kid', 'jon'])
    expect(out[0].mother).toBe('a')
    expect(out[1].spouse).toEqual(['a'])
  })
})

describe('mergeOnBoard', () => {
  it('moves cards, membership, order, hidden state and presets to the kept one, without doubles', () => {
    const b = board({
      members: ['a', 'a-2', 'z'],
      cards: [{ id: 'c1', noteUid: 'n1', rowId: 'a-2', colStart: 'x', colEnd: 'x' }],
      rowOrder: ['a-2', 'z', 'a'],
      hiddenRows: ['a-2'],
      presets: [{ name: 'P', hiddenRows: ['a-2', 'a'], hiddenCols: [] }],
      rowGroups: { 'a-2': 'Hunters' }
    })
    const out = mergeOnBoard(b, 'a', 'a-2')
    expect(out.members).toEqual(['a', 'z'])
    expect(out.cards[0].rowId).toBe('a')
    expect(out.rowOrder).toEqual(['a', 'z'])
    expect(out.hiddenRows).toEqual(['a'])
    expect(out.presets[0].hiddenRows).toEqual(['a'])
    // The kept one had no group here, so it takes the other's.
    expect(out.rowGroups).toEqual({ a: 'Hunters' })
  })

  it('keeps the kept one’s own group on a board', () => {
    const out = mergeOnBoard(board({ rowGroups: { a: 'Family', 'a-2': 'Hunters' } }), 'a', 'a-2')
    expect(out.rowGroups).toEqual({ a: 'Family' })
  })
})

describe('mergeInView', () => {
  it('moves tree membership and keeps the kept one’s hand-placed position', () => {
    const v = { ...defaultView('t', 'T'), root: 'a-2', members: ['a', 'a-2'], overrides: { a: { x: 1, y: 1 }, 'a-2': { x: 9, y: 9 } } }
    const out = mergeInView(v, 'a', 'a-2')
    expect(out.root).toBe('a')
    expect(out.members).toEqual(['a'])
    expect(out.overrides).toEqual({ a: { x: 1, y: 1 } })
  })
})

describe('mergedNote', () => {
  it('appends the other note under a heading, and adds nothing for an empty one', () => {
    expect(mergedNote('Mine.\n', 'Theirs.\n', 'Mina Murray')).toBe('Mine.\n\n## Merged from Mina Murray\n\nTheirs.\n')
    expect(mergedNote('Mine.\n', '  \n', 'X')).toBe('Mine.\n')
    expect(mergedNote('', 'Theirs.', 'X')).toBe('## Merged from X\n\nTheirs.\n')
  })
})
