import { afterEach, describe, expect, it } from 'vitest'
import { Platform } from 'obsidian'
import { phoneHeadWidth } from '../../src/plugin/board/boardGrid'

// #197: names take about a quarter of a phone's screen; elsewhere the width is the saved one.
describe('the width of the names on a phone (#197)', () => {
  const platform = Platform as { isPhone: boolean }
  const was = platform.isPhone
  afterEach(() => (platform.isPhone = was))
  const el = (w: number): HTMLElement => ({ clientWidth: w }) as HTMLElement

  it('is the saved width off a phone, however narrow the pane', () => {
    platform.isPhone = false
    expect(phoneHeadWidth(170, el(300))).toBe(170)
  })
  it('is about a quarter of a phone’s screen, and never wider than saved', () => {
    platform.isPhone = true
    expect(phoneHeadWidth(170, el(384))).toBe(104)
    expect(phoneHeadWidth(170, el(857))).toBe(170)
    expect(phoneHeadWidth(170, el(0))).toBe(96)
  })
})
