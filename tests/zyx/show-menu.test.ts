import { describe, expect, it } from 'vitest'
import { anyHidden, boardFlag, showSections, type ShowContext } from '../../src/plugin/board/showMenu'

/** The board's one show/hide menu (#72). */

const ctx = (over: Partial<ShowContext> = {}): ShowContext => ({
  board: {},
  hasColumnDates: false,
  hideDatesRow: false,
  hasDependsOn: false,
  hideDependsLines: false,
  hasCalendarRows: true,
  hideCalendarRows: false,
  hasManuscript: true,
  hasPlotRows: true,
  readOnly: false,
  ...over
})
const labels = (c: ShowContext) => showSections(c).map((s) => [s.label, s.items.map((i) => i.label)])

describe('the show/hide menu (#72)', () => {
  // A board with no story structure has Story structure… in the band, to choose one (#147).
  it('lists the timeline band, then the rows, everything shown by default', () => {
    expect(labels(ctx())).toEqual([
      ['Timeline band', ['Calendar rows', 'Story structure…']],
      ['Rows', ['Manuscript row', 'Plot rows', 'Character rows']]
    ])
    expect(showSections(ctx()).every((s) => s.items.every((i) => i.shown && !i.disabled))).toBe(true)
    expect(anyHidden(showSections(ctx()))).toBe(false)
  })

  it('leaves out switches with nothing to switch, and empty sections', () => {
    expect(labels(ctx({ hasCalendarRows: false, readOnly: true }))).toEqual([['Rows', ['Manuscript row', 'Plot rows', 'Character rows']]])
    expect(labels(ctx({ hasPlotRows: false }))).toEqual([
      ['Timeline band', ['Calendar rows', 'Story structure…']],
      ['Rows', ['Manuscript row']]
    ])
    // Nothing to switch: only the way to a structure, and on a read-only project nothing at all.
    expect(labels(ctx({ hasCalendarRows: false, hasManuscript: false, hasPlotRows: false }))).toEqual([['Timeline band', ['Story structure…']]])
    expect(showSections(ctx({ hasCalendarRows: false, hasManuscript: false, hasPlotRows: false, readOnly: true }))).toEqual([])
  })

  it('ticks off what the board hides, and says something is hidden', () => {
    const s = showSections(ctx({ board: { hidePlotRows: true }, hideCalendarRows: true }))
    const shown = Object.fromEntries(s.flatMap((x) => x.items).map((i) => [i.key, i.shown]))
    expect(shown).toEqual({ calendarRows: false, chooseStructure: true, manuscriptRow: true, plotRows: false, characterRows: true })
    expect(anyHidden(s)).toBe(true)
  })

  it('adds the Dates row to the band once a column is dated (#73)', () => {
    expect(labels(ctx({ hasColumnDates: true }))[0]).toEqual(['Timeline band', ['Dates row', 'Calendar rows', 'Story structure…']])
    const item = showSections(ctx({ hasColumnDates: true, hideDatesRow: true, readOnly: true }))[0].items[0]
    expect(item).toMatchObject({ key: 'datesRow', shown: false, disabled: false })
    expect(boardFlag('datesRow')).toBeNull()
  })

  it('on a read-only project only the Zyx Plot setting can change', () => {
    const items = showSections(ctx({ readOnly: true })).flatMap((s) => s.items)
    expect(items.filter((i) => !i.disabled).map((i) => i.key)).toEqual(['calendarRows'])
  })

  it('maps each switch to where it is kept', () => {
    expect(boardFlag('manuscriptRow')).toBe('hideManuscriptRow')
    expect(boardFlag('plotRows')).toBe('hidePlotRows')
    expect(boardFlag('characterRows')).toBe('hideCharacterRows')
    expect(boardFlag('calendarRows')).toBeNull()
  })
})
