import { describe, expect, it } from 'vitest'
import { atOf, cardSpan, pointNear, preciseDrag, previousPoint, spanPatch, type Span } from '../../src/core/dates'
import { buildScale, domainOf, fineUnit, foldLabel, rulerTicks, type Interval } from '../../src/core/timeScale'

// #105: the calendar view in months and days (ZyxPlotDocs "Design - Month and day dates", §6).

const span = (date: string, end?: string): Span => cardSpan({ date, end }, [])!
const item = (s: Span): Interval => ({ start: s.start, end: s.end, endExcl: atOf(s.to ?? { year: s.end + 1 }) })

describe('points to snap to', () => {
  it('the nearest month or day start', () => {
    expect(pointNear(atOf({ year: 2027, month: 3, day: 14 }), 'month')).toEqual({ year: 2027, month: 3 })
    expect(pointNear(atOf({ year: 2027, month: 3, day: 20 }), 'month')).toEqual({ year: 2027, month: 4 })
    expect(pointNear(atOf({ year: 2027, month: 12, day: 25 }), 'month')).toEqual({ year: 2028, month: 1 })
    expect(pointNear(atOf({ year: 2027, month: 3, day: 15 }) + 0.4 / 365, 'day')).toEqual({ year: 2027, month: 3, day: 15 })
    expect(pointNear(2027.9999, 'day')).toEqual({ year: 2028, month: 1, day: 1 })
    expect(pointNear(atOf({ year: 2024, month: 2, day: 29 }), 'day')).toEqual({ year: 2024, month: 2, day: 29 })
  })

  it('none outside years 1–9999', () => {
    expect(pointNear(-5.5, 'month')).toBeNull()
    expect(pointNear(10000.2, 'day')).toBeNull()
  })

  it('the unit before', () => {
    expect(previousPoint({ year: 2027, month: 3, day: 1 })).toEqual({ year: 2027, month: 2, day: 28 })
    expect(previousPoint({ year: 2027, month: 1, day: 1 })).toEqual({ year: 2026, month: 12, day: 31 })
    expect(previousPoint({ year: 2027, month: 1 })).toEqual({ year: 2026, month: 12 })
    expect(previousPoint({ year: 2027 })).toEqual({ year: 2026 })
  })
})

describe('dragging to months and days', () => {
  const at = (year: number, month: number, day = 1) => atOf({ year, month, day })

  it('moves a day card to a day, keeping its length in days', () => {
    const moved = preciseDrag(span('2027-03-15', '2027-03-20'), 'move', at(2027, 4, 2), 'day')!
    expect(spanPatch(moved)).toEqual({ date: '2027-04-02', end: '2027-04-07' })
  })

  it('a day card zoomed out snaps to the first of a month, still a day', () => {
    expect(spanPatch(preciseDrag(span('2027-03-15'), 'move', at(2027, 5, 10), 'month')!)).toEqual({ date: '2027-05-01', end: undefined })
  })

  it('a month card snaps to months, even zoomed in to days', () => {
    expect(spanPatch(preciseDrag(span('2027-03', '2027-05'), 'move', at(2027, 6, 3), 'day')!)).toEqual({ date: '2027-06', end: '2027-08' })
  })

  it('drags the start, never past the end', () => {
    expect(spanPatch(preciseDrag(span('2027-03-15', '2027-03-20'), 'start', at(2027, 3, 10), 'day')!)).toEqual({ date: '2027-03-10', end: '2027-03-20' })
    expect(spanPatch(preciseDrag(span('2027-03-15', '2027-03-20'), 'start', at(2027, 4, 10), 'day')!)).toEqual({ date: '2027-03-20', end: undefined })
  })

  it('drags the end: the bar stops where the next day or month starts', () => {
    expect(spanPatch(preciseDrag(span('2027-03-15', '2027-03-20'), 'end', at(2027, 3, 26), 'day')!)).toEqual({ date: '2027-03-15', end: '2027-03-25' })
    expect(spanPatch(preciseDrag(span('2027-03', '2027-04'), 'end', at(2027, 7, 1), 'day')!)).toEqual({ date: '2027-03', end: '2027-06' })
    // Not before the date.
    expect(spanPatch(preciseDrag(span('2027-03-15', '2027-03-20'), 'end', at(2027, 1, 1), 'day')!)).toEqual({ date: '2027-03-15', end: undefined })
  })

  it('leaves year dates, a year start and too far out to whole-year drags', () => {
    expect(preciseDrag(span('1875', '1880'), 'move', 1900, 'day')).toBeNull()
    expect(preciseDrag(span('2027', '2027-06'), 'move', 2030, 'day')).toBeNull()
    expect(preciseDrag(span('2027-03-15'), 'move', 2030.5, null)).toBeNull()
    expect(preciseDrag(span('2027-03-15'), 'move', -40, 'day')).toBeNull()
  })
})

describe('a fine axis', () => {
  const items = [item(span('2027-03-01', '2027-03-20')), item(span('2027-05-10'))]

  it('pads by days, not a year', () => {
    const d = domainOf(items, true)!
    expect(d.from).toBeGreaterThan(2027)
    expect(d.to).toBeLessThan(2028)
    // As before when not fine.
    expect(domainOf([{ start: 1900, end: 1910 }])).toEqual(domainOf([{ start: 1900, end: 1910 }], false))
  })

  it('counts months, then days, on the ruler', () => {
    const months = rulerTicks(buildScale(items, 600, { mode: 'off' }, 32, true)!, null)
    expect(months.map((t) => t.label)).toEqual(['Mar 2027', 'May 2027'])
    const days = rulerTicks(buildScale(items, 15000, { mode: 'off' }, 32, true)!, null)
    // A day is 41 px; ticks at least 90 px apart: every 5 days, from each month's first.
    expect(days.map((t) => t.label).slice(0, 4)).toEqual(['Mar 2027', '6', '11', '16'])
    expect(days.map((t) => t.label)).toContain('Apr 2027')
  })

  it('keeps the year ruler when not fine, or zoomed out', () => {
    const yearItems = [{ start: 2027, end: 2027 }]
    const plain = rulerTicks(buildScale(yearItems, 600, { mode: 'off' })!, null)
    expect(plain.every((t) => /^\d+$/.test(t.label))).toBe(true)
    const far = rulerTicks(buildScale(items, 100, { mode: 'off' }, 32, true)!, null)
    expect(far.every((t) => /^\d+$/.test(t.label))).toBe(true)
  })

  it('snaps to days or months as far as the zoom shows them', () => {
    expect(fineUnit(buildScale(items, 15000, { mode: 'off' }, 32, true)!)).toBe('day')
    expect(fineUnit(buildScale(items, 600, { mode: 'off' }, 32, true)!)).toBe('month')
    expect(fineUnit(buildScale(items, 50, { mode: 'off' }, 32, true)!)).toBeNull()
    expect(fineUnit(buildScale(items, 15000, { mode: 'off' })!)).toBeNull()
  })

  it('names folds in their largest whole unit', () => {
    expect(foldLabel({ from: -376640, to: -86000, x: 0, folded: true })).toBe('≈ 290,640 years')
    expect(foldLabel({ from: 2027, to: 2027.25, x: 0, folded: true })).toBe('≈ 3 months')
    expect(foldLabel({ from: 2027, to: 2027 + 12 / 365.25, x: 0, folded: true })).toBe('≈ 12 days')
    expect(foldLabel({ from: 2027, to: 2027.001, x: 0, folded: true })).toBe('≈ 1 day')
  })
})
