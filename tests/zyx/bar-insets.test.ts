import { describe, expect, it } from 'vitest'
import type { Board, Card, Character, TimelineUnit } from '@shared/types'
import { buildBoardLayout, cardInsets } from '@renderer/components/board/grid-utils'
import { positionedBar, resizedBar, snapPercent, withInsets } from '../../src/core/barInsets'

/** Bars that start and end inside a column (#74). */

const order = ['c1', 'c2', 'c3', 'c4']
const card = (over: Partial<Card> = {}): Card => ({ id: 'k', noteUid: 'n', rowId: 'earth', colStart: 'c2', colEnd: 'c3', ...over })

describe('reading a bar’s insets (#74)', () => {
  it('is the whole column by default', () => {
    expect(cardInsets(card())).toEqual({ start: 0, end: 1 })
  })
  it('reads numbers and "60%" alike, and ignores anything else', () => {
    expect(cardInsets(card({ startAt: 60, endAt: 30 }))).toEqual({ start: 0.6, end: 0.3 })
    expect(cardInsets(card({ startAt: '60%' as unknown as number, endAt: 'soon' as unknown as number }))).toEqual({ start: 0.6, end: 1 })
    expect(cardInsets(card({ startAt: 150 }))).toEqual({ start: 1, end: 1 })
  })
  it('draws a bar in one column whole when its end is not after its start', () => {
    expect(cardInsets(card({ colEnd: 'c2', startAt: 60, endAt: 30 }))).toEqual({ start: 0, end: 1 })
    expect(cardInsets(card({ colEnd: 'c2', startAt: 20, endAt: 70 }))).toEqual({ start: 0.2, end: 0.7 })
  })
})

describe('changing a bar’s insets (#74)', () => {
  it('snaps to tenths', () => {
    expect(snapPercent(0.64)).toBe(60)
    expect(snapPercent(0.66)).toBe(70)
    expect(snapPercent(-0.2)).toBe(0)
    expect(snapPercent(1.3)).toBe(100)
  })

  it('leaves the defaults out of board.json', () => {
    expect(withInsets(card({ startAt: 40 }), 0, 100)).toEqual(card())
    expect(withInsets(card(), 60, 30)).toEqual(card({ startAt: 60, endAt: 30 }))
  })

  it('drags the start into another column, part-way in', () => {
    expect(resizedBar(card(), 'start', 'c1', 60, order)).toEqual(card({ colStart: 'c1', startAt: 60 }))
  })

  it('drags the end part-way into a column, and to a column’s very end', () => {
    expect(resizedBar(card(), 'end', 'c4', 30, order)).toEqual(card({ colEnd: 'c4', endAt: 30 }))
    // 0% into c4 is the end of c3: the whole of c3, no endAt.
    expect(resizedBar(card({ endAt: 50 }), 'end', 'c4', 0, order)).toEqual(card())
  })

  it('never turns a bar inside out: it stays a step long', () => {
    expect(resizedBar(card({ colEnd: 'c2', endAt: 50 }), 'start', 'c3', 20, order)).toEqual(card({ colEnd: 'c2', startAt: 40, endAt: 50 }))
    expect(resizedBar(card({ colEnd: 'c2', startAt: 70 }), 'end', 'c1', 50, order)).toEqual(card({ colEnd: 'c2', startAt: 70, endAt: 80 }))
  })

  it('a column that is not on the board changes nothing', () => {
    expect(resizedBar(card(), 'end', 'gone', 50, order)).toEqual(card())
  })

  it('keeps typed insets the right way round in one column', () => {
    expect(positionedBar(card({ colEnd: 'c2' }), 60, 30)).toEqual(card({ colEnd: 'c2', startAt: 60, endAt: 70 }))
    expect(positionedBar(card({ colEnd: 'c2' }), 90, 90)).toEqual(card({ colEnd: 'c2', startAt: 90 }))
    expect(positionedBar(card(), 60, 30)).toEqual(card({ startAt: 60, endAt: 30 }))
  })
})

describe('insets on the board (#74)', () => {
  const timeline: TimelineUnit[] = order.map((id, i) => ({ id, label: id, order: i + 1 }))
  const chars: Character[] = [
    { id: 'earth', type: 'character', name: 'Earth', colour: '#3366cc', rowKind: 'plot', calendarRow: true },
    { id: 'aeri', type: 'character', name: 'Aeri', colour: '#111111' }
  ]
  const board = (cards: Card[], over: Partial<Board> = {}): Board => ({
    id: 'b', name: 'B', cards, hiddenRows: [], hiddenCols: [], presets: [], rowOrder: [], rowGroupOrder: [], colOrder: [],
    collapsedRowGroups: [], collapsedColGroups: [], zoom: 1, members: null, views: [], ...over
  })
  const placed = (cards: Card[], over: Partial<Board> = {}) => buildBoardLayout(board(cards, over), chars, timeline, [], [], null).fullCards

  it('places a calendar-row bar part-way into its columns', () => {
    const [pc] = placed([card({ startAt: 60, endAt: 30 })])
    expect(pc).toMatchObject({ startSlot: 1, endSlot: 2, startFrac: 0.6, endFrac: 0.3 })
  })

  it('ignores insets on other rows', () => {
    const [pc] = placed([card({ rowId: 'aeri', startAt: 60 })])
    expect(pc).toMatchObject({ startFrac: 0, endFrac: 1 })
  })

  it('ignores an inset whose column is hidden: the bar starts at the next one shown', () => {
    const [pc] = placed([card({ startAt: 60, endAt: 30 })], { hiddenCols: ['c2'] })
    expect(pc).toMatchObject({ startSlot: 1, endSlot: 1, startFrac: 0, endFrac: 0.3 })
  })

  it('puts two bars sharing a column on one level when they don’t overlap', () => {
    const cards = [card({ id: 'a', colStart: 'c1', colEnd: 'c2', endAt: 40 }), card({ id: 'b', colStart: 'c2', colEnd: 'c3', startAt: 60 })]
    expect(placed(cards).map((p) => p.stackIndex)).toEqual([0, 0])
    const overlapping = [card({ id: 'a', colStart: 'c1', colEnd: 'c2', endAt: 70 }), card({ id: 'b', colStart: 'c2', colEnd: 'c3', startAt: 60 })]
    expect(placed(overlapping).map((p) => p.stackIndex)).toEqual([0, 1])
  })

  it('still stacks whole cards that share a column', () => {
    const cards = [card({ id: 'a', rowId: 'aeri', colStart: 'c1', colEnd: 'c2' }), card({ id: 'b', rowId: 'aeri', colStart: 'c2', colEnd: 'c3' })]
    expect(placed(cards).map((p) => p.stackIndex)).toEqual([0, 1])
  })
})
