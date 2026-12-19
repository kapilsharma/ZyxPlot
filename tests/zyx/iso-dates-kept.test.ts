import { describe, expect, it } from 'vitest'
import type { Calendar } from '../../src/core/calendars'
import { parseDateInput, spanPatch, storedDateProblems } from '../../src/core/dates'

// #102: a month or day date (`2027-03-15`) is never cut back to its year.

const VISOK: Calendar = { name: 'Visok', short: 'VC', start: '376640 BC', yearLength: 20 }
const ALL = [VISOK]

describe('Date form: month and day dates (#102)', () => {
  it('saves them as typed', () => {
    expect(parseDateInput('2027-03-15', '', ALL)).toEqual({ ok: true, date: '2027-03-15', end: undefined, notes: [] })
    expect(parseDateInput('~2027-03', '2027-06-30', ALL)).toEqual({ ok: true, date: '~2027-03', end: '2027-06-30', notes: [] })
    expect(parseDateInput(' 2027-03-15 ', '2029', ALL)).toEqual({ ok: true, date: '2027-03-15', end: '2029', notes: [] })
  })

  it('reopens what it saved', () => {
    const saved = parseDateInput('2027-03-15', '2027-04', ALL)
    expect(saved.ok && parseDateInput(saved.date!, saved.end!, ALL)).toEqual(saved)
  })

  it('mixes with years in any calendar', () => {
    expect(parseDateInput('14583 VC', '2027-03', ALL)).toEqual({ ok: true, date: '85000 BC', end: '2027-03', notes: [] })
    expect(parseDateInput('2027', '2027-06', ALL)).toEqual({ ok: true, date: '2027', end: '2027-06', notes: [] })
  })

  it('drops an end that says nothing more', () => {
    expect(parseDateInput('2027-03-15', '2027-03-15', ALL)).toEqual({ ok: true, date: '2027-03-15', end: undefined, notes: [] })
    expect(parseDateInput('2027-03', '2027', ALL)).toEqual({ ok: true, date: '2027-03', end: undefined, notes: [] })
  })

  it('refuses a month or day that does not exist, or an end before the date', () => {
    expect(parseDateInput('2027-13', '', ALL)).toEqual({ ok: false, error: 'Date: There is no month 13.' })
    expect(parseDateInput('2027-02-29', '', ALL)).toEqual({ ok: false, error: 'Date: 2027-02 has no day 29.' })
    expect(parseDateInput('2028-02-29', '', ALL).ok).toBe(true)
    expect(parseDateInput('2027-01-01', '2027-00', ALL)).toEqual({ ok: false, error: 'End: There is no month 00.' })
    expect(parseDateInput('2027-06', '2027-03-15', ALL)).toEqual({ ok: false, error: 'The end is before the date.' })
    expect(parseDateInput('2027-06', '2026-12', ALL)).toEqual({ ok: false, error: 'The end is before the date.' })
  })

  it('reads ISO dates in the stored dates without a problem to convert', () => {
    expect(storedDateProblems({ date: '2027-03-15', end: '~2027-06' }, ALL)).toEqual([])
  })
})

describe('calendar view drag keeps the month and day (#102)', () => {
  it('moves only the year', () => {
    expect(spanPatch({ start: 2029, end: 2029, approx: false }, { date: '2027-03-15' })).toEqual({ date: '2029-03-15', end: undefined })
    expect(spanPatch({ start: 2028, end: 2030, approx: true }, { date: '~2026-03', end: '2028-06-30' })).toEqual({ date: '~2028-03', end: '2030-06-30' })
  })

  it('keeps an end in the same year when it is after the date', () => {
    expect(spanPatch({ start: 2028, end: 2028, approx: false }, { date: '2027-03', end: '2027-06' })).toEqual({ date: '2028-03', end: '2028-06' })
    expect(spanPatch({ start: 2028, end: 2028, approx: false }, { date: '2027', end: '2027-06' })).toEqual({ date: '2028', end: '2028-06' })
  })

  it('drops an end dragged onto or before the date in its year', () => {
    expect(spanPatch({ start: 2027, end: 2027, approx: false }, { date: '2027-09-01', end: '2028-02' })).toEqual({ date: '2027-09-01', end: undefined })
  })

  it('writes a year where no ISO date can be: BC, or a year date', () => {
    expect(spanPatch({ start: -100, end: -100, approx: false }, { date: '2027-03-15' })).toEqual({ date: '101 BC', end: undefined })
    expect(spanPatch({ start: 1875, end: 1880, approx: false }, { date: '1870', end: '1875' })).toEqual({ date: '1875', end: '1880' })
  })

  it('without what the note held, as before', () => {
    expect(spanPatch({ start: 1875, end: 1875, approx: true })).toEqual({ date: '~1875', end: undefined })
    expect(spanPatch({ start: -84999, end: -84749, approx: false })).toEqual({ date: '85000 BC', end: '84750 BC' })
  })
})
