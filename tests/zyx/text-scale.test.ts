import { describe, expect, it } from 'vitest'
import { textScaleOf } from '../../src/plugin/textScale'
import { cardTitleLines } from '../../src/plugin/board/boardGrid'

// #194: on Android, text follows the phone's Font size setting; the board's px sizes must grow with it.
describe('sizes for enlarged text (#194)', () => {
  it('changes nothing at the normal text size', () => {
    expect(textScaleOf(1)).toEqual({ high: 1, wide: 1 })
  })
  it('grows heights with the text, and widths half as much', () => {
    const { high, wide } = textScaleOf(1.7)
    expect(high).toBe(1.7)
    expect(wide).toBeCloseTo(1.35)
  })
  it('keeps the usual sizes for smaller text, and for a size it could not read', () => {
    expect(textScaleOf(0.85)).toEqual({ high: 1, wide: 1 })
    expect(textScaleOf(NaN)).toEqual({ high: 1, wide: 1 })
  })
  it('leaves room for two title lines on a card at any text size', () => {
    for (const s of [1, 1.1, 1.3, 1.5, 1.7, 2]) {
      const { high } = textScaleOf(s)
      expect(cardTitleLines(Math.round(66 * high - 16), 13 * s)).toBeGreaterThanOrEqual(2)
    }
  })
})
