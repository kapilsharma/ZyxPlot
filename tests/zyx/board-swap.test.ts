import { describe, expect, it } from 'vitest'
import { isSwapped, movedSwaps, swapKey, swapStyle, withSwapped } from '../../src/plugin/board/swap'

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
