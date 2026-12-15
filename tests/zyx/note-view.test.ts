import { describe, expect, it } from 'vitest'
import { asNoteView, loadSettings, needsTabSwitch, switchNoteView } from '../../src/plugin/settings'

describe('switchNoteView (#9, #47)', () => {
  it('goes round tab, popup, to the side', () => {
    expect(switchNoteView('tab')).toEqual({ next: 'popup', notice: 'Notes from the board now open in a popup.' })
    expect(switchNoteView('popup')).toEqual({ next: 'panel', notice: 'Notes from the board now open to the side.' })
    expect(switchNoteView('panel')).toEqual({ next: 'tab', notice: 'Notes from the board now open in a new tab.' })
  })
})

describe('"In a new tab" as the default (#47)', () => {
  it('reads a saved value, and anything else as a tab', () => {
    expect(asNoteView('popup')).toBe('popup')
    expect(asNoteView('panel')).toBe('panel')
    expect(asNoteView('tab')).toBe('tab')
    expect(asNoteView('sideways')).toBe('tab')
    expect(asNoteView(undefined)).toBe('tab')
  })

  it('starts a new install on a tab, with nothing to switch', () => {
    expect(needsTabSwitch(undefined)).toBe(false)
    expect(needsTabSwitch(null)).toBe(false)
    const s = loadSettings(undefined)
    expect(s.boardNoteView).toBe('tab')
    expect(s.noteViewTabDefault).toBe(true)
  })

  it('switches settings saved before 1.7.0 to a tab once, whatever they were', () => {
    for (const before of ['popup', 'panel', undefined]) {
      const raw = { boardNoteView: before, cardFontSize: 14 }
      expect(needsTabSwitch(raw)).toBe(true)
      const s = loadSettings(raw)
      expect(s.boardNoteView).toBe('tab')
      expect(s.noteViewTabDefault).toBe(true)
      expect(s.cardFontSize).toBe(14)
    }
  })

  it('keeps a choice made after the switch', () => {
    const raw = { boardNoteView: 'popup', noteViewTabDefault: true }
    expect(needsTabSwitch(raw)).toBe(false)
    expect(loadSettings(raw).boardNoteView).toBe('popup')
  })
})
