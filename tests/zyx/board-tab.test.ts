import { describe, expect, it } from 'vitest'
import { BOARD_TAB_HINT, boardTabTitle } from '../../src/plugin/board/boardTab'

describe('boardTabTitle (#34)', () => {
  it('is only the hint when the board has no description', () => {
    expect(boardTabTitle({})).toBe(BOARD_TAB_HINT)
    expect(boardTabTitle({ description: '  ' })).toBe(BOARD_TAB_HINT)
  })

  it('puts the description under the hint, after a --- line', () => {
    expect(boardTabTitle({ description: ' Second draft ' })).toBe(`${BOARD_TAB_HINT}\n---\nSecond draft`)
  })

  it('keeps every line of a longer description, as plain text', () => {
    const description = 'Line one\nLine two\nLine three\n**Line four** stays as typed'
    expect(boardTabTitle({ description })).toBe(`${BOARD_TAB_HINT}\n---\n${description}`)
  })

  it('tells how to edit the name and description', () => {
    expect(BOARD_TAB_HINT).toMatch(/double-click or right-click to edit name and description/)
  })
})
