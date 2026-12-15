import { describe, expect, it } from 'vitest'
import { isSwapped, movedSwapValues, movedSwaps, offsets, slotSizes, swapKey, swapStyle, withSwapped } from '../../src/plugin/board/swap'

describe('which boards are swapped (#42)', () => {
  it('keys a board by project and board', () => {
    expect(swapKey('Novels/Thettana', 'act-one')).toBe('Novels/Thettana::act-one')
    expect(swapKey('/Novels/Thettana/', 'act-one')).toBe('Novels/Thettana::act-one')
    expect(swapKey('', 'act-one')).toBe('::act-one')
  })

  it('turns a board on and off, leaving the others', () => {
    let list = withSwapped([], 'A', 'b1', true)
    list = withSwapped(list, 'A', 'b2', true)
    list = withSwapped(list, 'A', 'b1', true)
    expect(list).toEqual(['A::b2', 'A::b1'])
    expect(isSwapped(list, 'A', 'b1')).toBe(true)
    expect(isSwapped(list, 'B', 'b1')).toBe(false)
    expect(withSwapped(list, 'A', 'b1', false)).toEqual(['A::b2'])
  })

  it('follows a renamed or moved project folder', () => {
    const list = ['Novels/Thettana::b1', 'Novels/Thettana II::b1', 'Novels/Series/One::b1', 'Other::b1']
    expect(movedSwaps(list, 'Novels/Thettana', 'Archive/Thettana')).toEqual([
      'Archive/Thettana::b1',
      'Novels/Thettana II::b1',
      'Novels/Series/One::b1',
      'Other::b1'
    ])
    expect(movedSwaps(list, 'Novels', 'Books')).toEqual(['Books/Thettana::b1', 'Books/Thettana II::b1', 'Books/Series/One::b1', 'Other::b1'])
    expect(movedSwaps(list, '', 'X')).toEqual(list)
  })
})

describe('transposing a grid element’s style (#42)', () => {
  it('swaps the properties that run along one axis', () => {
    expect(
      swapStyle({ gridColumn: '3 / 5', gridRow: '7', top: '26px', height: '50px', marginTop: '6px', alignSelf: 'start', '--card-border': 'red' })
    ).toEqual({ gridRow: '3 / 5', gridColumn: '7', left: '26px', width: '50px', marginLeft: '6px', justifySelf: 'start', '--card-border': 'red' })
  })

  it('leaves out what wasn’t set, and is its own inverse', () => {
    const s = { gridColumn: '2', gridRow: '4', height: 'auto' }
    expect(swapStyle(s)).toEqual({ gridRow: '2', gridColumn: '4', width: 'auto' })
    expect(swapStyle(swapStyle(s))).toEqual(s)
  })
})

describe('per-board values follow a moved project (#43)', () => {
  it('moves the keys and keeps the values', () => {
    expect(movedSwapValues({ 'Novels/Thettana::b1': 220, 'Other::b1': 180 }, 'Novels/Thettana', 'Archive/Thettana')).toEqual({
      'Archive/Thettana::b1': 220,
      'Other::b1': 180
    })
    expect(movedSwapValues({ 'A::b': 1 }, '', 'B')).toEqual({ 'A::b': 1 })
  })
})

describe('chapter-row heights on a swapped board (#43)', () => {
  const none = (): undefined => undefined

  it('gives every row the base height', () => {
    expect(slotSizes(3, 66, [], none)).toEqual([66, 66, 66])
  })

  it('makes a one-row image card’s row tall enough for it', () => {
    expect(slotSizes(3, 66, [{ start: 1, end: 1, size: 150 }], none)).toEqual([66, 150, 66])
  })

  it('shares an image card’s room over the rows it spans, only when they are too short', () => {
    expect(slotSizes(4, 66, [{ start: 0, end: 1, size: 150 }], none)).toEqual([75, 75, 66, 66])
    expect(slotSizes(4, 66, [{ start: 0, end: 2, size: 150 }], none)).toEqual([66, 66, 66, 66])
  })

  it('keeps the largest of base, image room and a measured height', () => {
    const measured = (i: number): number | undefined => (i === 1 ? 120 : i === 2 ? 40 : undefined)
    expect(slotSizes(3, 66, [{ start: 1, end: 1, size: 150 }], measured)).toEqual([66, 150, 66])
    expect(slotSizes(3, 66, [], measured)).toEqual([66, 120, 66])
  })

  it('ignores a span outside the rows', () => {
    expect(slotSizes(2, 66, [{ start: 3, end: 4, size: 500 }], none)).toEqual([66, 66])
  })

  it('turns sizes into running offsets after the header', () => {
    expect(offsets(56, [66, 150, 66])).toEqual([56, 122, 272, 338])
    expect(offsets(0, [])).toEqual([0])
  })
})
