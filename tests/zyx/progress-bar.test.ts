import { describe, expect, it } from 'vitest'
import { PROGRESS_BAR_DEFAULT, PROGRESS_BAR_MAX, PROGRESS_BAR_MIN, clampProgressBarHeight, loadSettings } from '../../src/plugin/settings'

describe('progress bar thickness (#26)', () => {
  it('defaults to the old 3 px bar, for new and existing settings', () => {
    expect(PROGRESS_BAR_DEFAULT).toBe(3)
    expect(loadSettings(undefined).progressBarHeight).toBe(3)
    expect(loadSettings({ cardFontSize: 14 }).progressBarHeight).toBe(3)
  })

  it('keeps a saved thickness', () => {
    expect(loadSettings({ progressBarHeight: 6 }).progressBarHeight).toBe(6)
  })

  it('clamps and rounds out-of-range or broken values', () => {
    expect(clampProgressBarHeight(1)).toBe(PROGRESS_BAR_MIN)
    expect(clampProgressBarHeight(50)).toBe(PROGRESS_BAR_MAX)
    expect(clampProgressBarHeight(4.6)).toBe(5)
    expect(clampProgressBarHeight('6')).toBe(6)
    expect(clampProgressBarHeight('thick')).toBe(PROGRESS_BAR_DEFAULT)
    expect(clampProgressBarHeight(0)).toBe(PROGRESS_BAR_DEFAULT)
    expect(clampProgressBarHeight(null)).toBe(PROGRESS_BAR_DEFAULT)
  })
})
