import { describe, expect, it } from 'vitest'
import type { Board, Card, Character } from '@shared/types'
import { buildRowLayout } from '@renderer/components/board/grid-utils'
import { movedBoard, movedCard, movedRow, spannedCard } from '../../src/plugin/board/moves'

const chars: Character[] = [
  { id: 'ana', type: 'character', name: 'Ana', colour: '#111' },
  { id: 'ben', type: 'character', name: 'Ben', colour: '#222' },
  { id: 'cal', type: 'character', name: 'Cal', colour: '#333', group: 'Crew' },
  { id: 'dee', type: 'character', name: 'Dee', colour: '#444', group: 'Crew' },
  { id: 'eve', type: 'character', name: 'Eve', colour: '#555', group: 'Crew' }
]

const board = (over: Partial<Board> = {}): Board =>
  ({
    id: 'b',
    name: 'Main',
    cards: [],
    hiddenRows: [],
    hiddenCols: [],
    presets: [],
    rowOrder: [],
    rowGroupOrder: [],
    colOrder: [],
    collapsedRowGroups: [],
    collapsedColGroups: [],
    zoom: 1,
    members: null,
    views: [],
    ...over
  }) as Board

/** The rows as the board shows them, top to bottom. */
const order = (b: Board): string[] => buildRowLayout(b, chars).lines.flatMap((l) => (l.kind === 'row' ? [l.char.id] : []))

describe('moving a card without dragging (#48)', () => {
  const cols = ['c1', 'c2', 'c3', 'c4']
  const card: Card = { id: 'k', noteUid: 'n', rowId: 'ana', colStart: 'c1', colEnd: 'c2' }

  it('lands where a drop would: on the row, starting at the column, the same width', () => {
    expect(movedCard(card, 'ben', 'c3', cols)).toEqual({ ...card, rowId: 'ben', colStart: 'c3', colEnd: 'c4' })
  })

  it('cuts the span short at the last column', () => {
    expect(movedCard(card, 'ana', 'c4', cols)).toEqual({ ...card, colStart: 'c4', colEnd: 'c4' })
  })

  it('keeps a one-column card one column wide', () => {
    expect(movedCard({ ...card, colEnd: 'c1' }, 'dee', 'c2', cols)).toMatchObject({ rowId: 'dee', colStart: 'c2', colEnd: 'c2' })
  })
})

describe('moving a row up or down (#48)', () => {
  const start = board()

  it('moves a row in no group among the top-level rows and groups', () => {
    const before = order(start)
    const i = before.indexOf('ben')
    const up = movedRow(start, chars, 'ben', -1)!
    const after = order(up)
    expect(after.indexOf('ben')).toBeLessThan(i)
    expect(movedRow(up, chars, 'ben', 1)).not.toBeNull()
  })

  it('moves a row inside its group, and only there', () => {
    const before = order(start)
    const crew = before.filter((id) => ['cal', 'dee', 'eve'].includes(id))
    const down = movedRow(start, chars, crew[0], 1)!
    const now = order(down).filter((id) => ['cal', 'dee', 'eve'].includes(id))
    expect(now).toEqual([crew[1], crew[0], crew[2]])
    // The group as a whole stays where it was among the top-level rows.
    expect(order(down).filter((id) => !['cal', 'dee', 'eve'].includes(id))).toEqual(before.filter((id) => !['cal', 'dee', 'eve'].includes(id)))
  })

  it('round-trips: down then up is where it started', () => {
    const ids = order(start)
    const down = movedRow(start, chars, ids[0], 1)!
    expect(order(movedRow(down, chars, ids[0], -1)!)).toEqual(ids)
  })

  it('can’t move past an end, or a row that isn’t shown', () => {
    const crew = order(start).filter((id) => ['cal', 'dee', 'eve'].includes(id))
    expect(movedRow(start, chars, crew[0], -1)).toBeNull()
    expect(movedRow(start, chars, crew[2], 1)).toBeNull()
    expect(movedRow(start, chars, 'nobody', 1)).toBeNull()
    expect(movedRow(board({ hiddenRows: ['ana'] }), chars, 'ana', 1)).toBeNull()
  })
})

describe('moving a board tab (#48)', () => {
  it('swaps it with its neighbour', () => {
    expect(movedBoard(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(movedBoard(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b'])
  })

  it('can’t move past an end', () => {
    expect(movedBoard(['a', 'b'], 'a', -1)).toBeNull()
    expect(movedBoard(['a', 'b'], 'b', 1)).toBeNull()
    expect(movedBoard(['a'], 'x', 1)).toBeNull()
  })
})

describe('spanning columns from a menu (#204)', () => {
  const cols = ['c1', 'c2', 'c3', 'c4']
  const span: Card = { id: 'k', noteUid: 'n', rowId: 'ana', colStart: 'c1', colEnd: 'c1' }
  it('covers the first to the last column, whichever way round they are picked', () => {
    expect(spannedCard(span, 'c2', 'c4', cols)).toEqual({ ...span, colStart: 'c2', colEnd: 'c4' })
    expect(spannedCard(span, 'c4', 'c2', cols)).toEqual({ ...span, colStart: 'c2', colEnd: 'c4' })
  })
  it('goes back to one column', () => {
    expect(spannedCard({ ...span, colEnd: 'c3' }, 'c1', 'c1', cols)).toEqual(span)
  })
  it('keeps where a calendar bar starts and ends, but never inside out', () => {
    expect(spannedCard({ ...span, startAt: 20, endAt: 50 }, 'c1', 'c3', cols)).toMatchObject({ colEnd: 'c3', startAt: 20, endAt: 50 })
    const one = spannedCard({ ...span, colEnd: 'c2', startAt: 60, endAt: 20 }, 'c1', 'c1', cols)
    expect(one.endAt ?? 100).toBeGreaterThan(one.startAt ?? 0)
  })
  it('changes nothing for a column that is gone', () => {
    expect(spannedCard(span, 'gone', 'c2', cols)).toBe(span)
  })
})
