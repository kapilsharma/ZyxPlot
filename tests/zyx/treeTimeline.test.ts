import { describe, expect, it } from 'vitest'
import type { Calendar } from '../../src/core/calendars'
import { rulerTicks } from '../../src/core/timeScale'
import { lifeDateLabel, lifeLabel, treeAxis, treeRulers, treeYear, wholeYearCalendar } from '../../src/core/treeTimeline'
import { buildGraph } from '@shared/graph'
import { DEFAULT_LAYOUT_OPTIONS, layoutTree, rowPx, type LayoutOptions } from '../../src/storyline/renderer/src/components/tree/layout'
import { person, view } from '../storyline/family-fixtures'

// The example's calendar: year 1 starts 376640 BC, 20 Earth years a year.
const VC: Calendar = { name: 'Visok Calendar', short: 'VC', start: '376640 BC', yearLength: 20 }
const calendars = [VC]
/** 8313 VC and 8325 VC, as the character form stores them (#59). */
const TINI = '210400 BC'
const AERI = '210160 BC'
/** 7929 VC. */
const SENKOR = '218080 BC'

describe('life dates on the family tree (#181)', () => {
  it('shows a year in the first calendar where it is a whole year', () => {
    expect(wholeYearCalendar(1 - 210400, calendars)).toBe(VC)
    expect(lifeDateLabel(TINI, calendars)).toEqual({ text: '8313 VC', calendar: VC })
    expect(lifeDateLabel(AERI, calendars)?.text).toBe('8325 VC')
  })

  it('keeps Gregorian when no calendar has it as a whole year', () => {
    expect(lifeDateLabel('210401 BC', calendars)).toEqual({ text: '210,401 BC', calendar: null })
    expect(lifeDateLabel('7929', calendars)?.text).toBe('7929')
    expect(lifeDateLabel(TINI, [])?.text).toBe('210,400 BC')
  })

  it('keeps a date to the month or day as written, and ~', () => {
    expect(lifeDateLabel('1984-06-12', calendars)?.text).toBe('12 Jun 1984')
    expect(lifeDateLabel('~210400 BC', calendars)?.text).toBe('~8313 VC')
  })

  it('shows unreadable text as it is, and nothing for none', () => {
    expect(lifeDateLabel('third age, spring', calendars)?.text).toBe('third age, spring')
    expect(lifeDateLabel(undefined, calendars)).toBeNull()
  })

  it('builds the line under a name', () => {
    expect(lifeLabel(TINI, undefined, calendars)).toBe('b. 8313 VC')
    expect(lifeLabel(undefined, AERI, calendars)).toBe('d. 8325 VC')
    expect(lifeLabel(SENKOR, TINI, calendars)).toBe('7929 VC – 8313 VC')
    expect(lifeLabel(undefined, undefined, calendars)).toBe('')
  })
})

describe('years on a timeline tree (#181)', () => {
  it('reads BC, calendar and ISO years; free text is not placed', () => {
    expect(treeYear(TINI, calendars)).toBe(1 - 210400)
    expect(treeYear('8313 VC', calendars)).toBe(1 - 210400)
    expect(treeYear('1984-06', calendars)).toBe(1984)
    expect(treeYear('third age', calendars)).toBeNull()
    expect(treeYear(undefined, calendars)).toBeNull()
  })

  it('is linear while people are close, with the first birth at 0', () => {
    const row = rowPx(DEFAULT_LAYOUT_OPTIONS)
    const axis = treeAxis([1950, 1970, 1981], row / 20, row)!
    expect(axis.yForYear(1950)).toBe(0)
    expect(axis.yForYear(1970)).toBeCloseTo(row)
    expect(axis.scale.pieces.some((p) => p.folded)).toBe(false)
  })

  it('folds a long empty stretch, keeping order', () => {
    const row = rowPx(DEFAULT_LAYOUT_OPTIONS)
    const senkor = treeYear(SENKOR, calendars)!
    const tini = treeYear(TINI, calendars)!
    const aeri = treeYear(AERI, calendars)!
    const axis = treeAxis([senkor, tini, aeri], row / 20, row)!
    expect(axis.scale.pieces.filter((p) => p.folded)).toHaveLength(1)
    expect(axis.yForYear(senkor)).toBe(0)
    expect(axis.yForYear(tini)).toBeGreaterThan(0)
    // 7,880 years apart, but a few rows on screen, not ~394.
    expect(axis.yForYear(tini)).toBeLessThan(5 * row)
    // Close people keep their true distance: 12 VC years = 240 Earth years = 12 rows.
    expect(axis.yForYear(aeri) - axis.yForYear(tini)).toBeCloseTo(12 * row)
    expect(axis.scale.yearAt(axis.yForYear(aeri))).toBeCloseTo(aeri)
  })

  it('is null with nobody dated', () => {
    expect(treeAxis([], 1, 100)).toBeNull()
  })

  it('gives the calendar view’s ruler ticks in the chosen calendar', () => {
    const row = rowPx(DEFAULT_LAYOUT_OPTIONS)
    const axis = treeAxis([treeYear(TINI, calendars)!, treeYear(AERI, calendars)!], row / 20, row)!
    const labels = rulerTicks(axis.scale, VC, 44).map((t) => t.label)
    expect(labels).toContain('8320')
    expect(labels.every((l) => !l.includes('BC'))).toBe(true)
  })
})

describe('a calendar for each ruler (#183)', () => {
  const EC: Calendar = { name: 'Elder', short: 'EC', start: '2000 BC', yearLength: 1 }

  it('starts with the project’s first calendar on the left, and its second or Gregorian on the right', () => {
    expect(treeRulers(undefined, [])).toEqual({ left: null, right: null })
    expect(treeRulers(undefined, [VC])).toEqual({ left: VC, right: null })
    expect(treeRulers(undefined, [VC, EC])).toEqual({ left: VC, right: EC })
  })

  it('uses what was picked, each side on its own', () => {
    expect(treeRulers({ left: 'Gregorian' }, [VC, EC])).toEqual({ left: null, right: EC })
    expect(treeRulers({ right: 'Visok Calendar' }, [VC, EC])).toEqual({ left: VC, right: VC })
  })

  it('falls back to the default for a calendar that is gone', () => {
    expect(treeRulers({ left: 'Gone', right: 'Gone' }, [VC])).toEqual({ left: VC, right: null })
  })

  it('shows the dates under a name in the left ruler’s calendar', () => {
    expect(lifeLabel(TINI, AERI, [VC, EC], null)).toBe('210,400 BC – 210,160 BC')
    // Not a whole VC year, which a free-flowing tree would show in Gregorian.
    expect(lifeLabel('210390 BC', undefined, [VC], VC)).toBe('b. 8313.5 VC')
    expect(lifeLabel('1984-06-12', undefined, [VC], null)).toBe('b. 12 Jun 1984')
  })

  it('shows a date from before the calendar’s year 1 in Gregorian', () => {
    expect(lifeLabel(TINI, '1999 BC', [VC, EC], EC)).toBe('210,400 BC – 2 EC')
  })
})

describe('layoutTree with Zyx Plot’s timeline (#181)', () => {
  const family = [
    person('reni', 'female', { spouse: ['ootana'] }),
    person('ootana', 'male', { spouse: ['reni'] }),
    person('tini', 'female', { father: 'ootana', mother: 'reni', birthday: TINI }),
    person('aeri', 'female', { father: 'ootana', mother: 'reni', birthday: AERI })
  ]
  const graph = buildGraph(family)
  const opts: LayoutOptions = {
    ...DEFAULT_LAYOUT_OPTIONS,
    timeline: { yearOf: (c) => treeYear(c.birthday, calendars), axis: treeAxis }
  }

  it('places BC and calendar births on the axis', () => {
    const layout = layoutTree(graph, view({ mode: 'timeline' }), opts)
    const y = new Map(layout.nodes.map((n) => [n.id, n.y]))
    expect(layout.timeline).toBeDefined()
    expect(y.get('aeri')! - y.get('tini')!).toBeCloseTo(12 * rowPx(DEFAULT_LAYOUT_OPTIONS))
  })

  it('without it, StoryLine’s rule still leaves BC births off the axis', () => {
    const layout = layoutTree(graph, view({ mode: 'timeline' }))
    expect(layout.timeline).toBeUndefined()
  })
})
