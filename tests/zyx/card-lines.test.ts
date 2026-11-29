import { describe, expect, it } from 'vitest'
import { cardTitleLines } from '../../src/plugin/board/boardGrid'

describe('cardTitleLines', () => {
  it('fits two whole lines in a default card at 100% and 110% zoom', () => {
    // cardH = round(66 * zoom - 16), font = 13 * zoom
    expect(cardTitleLines(50, 13)).toBe(2)
    expect(cardTitleLines(Math.round(66 * 1.1 - 16), 13 * 1.1)).toBe(2)
  })

  it('never drops below one line', () => {
    expect(cardTitleLines(10, 20)).toBe(1)
  })

  it('allows more lines when the font is small', () => {
    expect(cardTitleLines(50, 8)).toBe(3)
  })
})
