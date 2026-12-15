import { characterLifeNotice, noteDateNotices } from '../../src/core/boardDates'
import type { BoardData } from '@shared/ipc'
import { describe, expect, it } from 'vitest'
import type { Calendar } from '../../src/core/calendars'
import {
  GREGORIAN,
  cardDateLine,
  cardSpan,
  dateWarnings,
  formatSpan,
  lifeChangeWarning,
  lifeOf,
  parseDateInput,
  readStoredYear,
  spanLines,
  storedDateProblems,
  type DatedCard
} from '../../src/core/dates'
import { birthYear, formatPartialDate, isPartialDate, lifespan, toPartialDate } from '@shared/dates'

const VC: Calendar = { name: 'Visok', short: 'VC', start: '376640 BC', yearLength: 20 }
const EC: Calendar = { name: 'Elder', short: 'EC', start: '78157 BC', yearLength: 20 }
const ALL = [VC, EC]

describe('stored dates (#59)', () => {
  it('reads Gregorian years, ISO dates and nothing', () => {
    expect(readStoredYear(undefined, ALL)).toEqual({ kind: 'none' })
    expect(readStoredYear('85000 BC', ALL)).toEqual({ kind: 'ok', astro: -84999, approx: false })
    expect(readStoredYear('~1875', ALL)).toEqual({ kind: 'ok', astro: 1875, approx: true })
    expect(readStoredYear('1984-06-12', ALL)).toEqual({ kind: 'ok', astro: 1984, approx: false })
  })

  it('reads a year typed in another calendar, and offers its Gregorian year', () => {
    expect(readStoredYear('14583 VC', ALL)).toEqual({ kind: 'calendar', astro: -84999, approx: false, gregorian: '85000 BC' })
    const problems = storedDateProblems({ date: '14583 VC', end: 'soon' }, ALL)
    expect(problems[0]).toMatchObject({ field: 'date', gregorian: '85000 BC' })
    expect(problems[1].field).toBe('end')
    expect(problems[1].gregorian).toBeUndefined()
  })

  it('makes a span; a lone date is one year, an end before it is ignored', () => {
    expect(cardSpan({ date: '85000 BC' }, ALL)).toEqual({ start: -84999, end: -84999, approx: false })
    expect(cardSpan({ date: '85000 BC', end: '84750 BC' }, ALL)).toEqual({ start: -84999, end: -84749, approx: false })
    expect(cardSpan({ date: '1900', end: '1800' }, ALL)).toEqual({ start: 1900, end: 1900, approx: false })
    expect(cardSpan({ end: '1800' }, ALL)).toBeNull()
    expect(cardSpan({ date: 'soon' }, ALL)).toBeNull()
  })
})

describe('the Date form', () => {
  it('saves Gregorian whatever calendar was typed', () => {
    expect(parseDateInput('14583 VC', '', ALL)).toEqual({ ok: true, date: '85000 BC', end: undefined, notes: [] })
    expect(parseDateInput('~85,000 BC', '14595.5 VC', ALL)).toEqual({ ok: true, date: '~85000 BC', end: '84750 BC', notes: [] })
  })

  it('clears both when both are empty', () => {
    expect(parseDateInput(' ', '', ALL)).toEqual({ ok: true, date: undefined, end: undefined, notes: [] })
  })

  it('refuses an end before the date, an end alone, and junk', () => {
    expect(parseDateInput('1900', '1800', ALL)).toEqual({ ok: false, error: 'The end is before the date.' })
    expect(parseDateInput('', '1800', ALL).ok).toBe(false)
    const bad = parseDateInput('soon', '', ALL)
    expect(!bad.ok && bad.error).toContain('Date:')
  })

  it('says when a value was rounded', () => {
    const r = parseDateInput('14583.07 VC', '', ALL)
    expect(r.ok && r.notes[0]).toContain('rounded')
  })

  it('drops an end equal to the date', () => {
    expect(parseDateInput('1875', '1875 AD', ALL)).toEqual({ ok: true, date: '1875', end: undefined, notes: [] })
  })
})

describe('showing dates', () => {
  const span = cardSpan({ date: '85000 BC', end: '84750 BC' }, ALL)!

  it('formats a span per calendar, with one unit at the end', () => {
    expect(formatSpan(span, null)).toBe('85,000 BC – 84,750 BC')
    expect(formatSpan(span, VC)).toBe('14,583 – 14,595.5 VC')
    expect(formatSpan(span, EC)).toBeNull()
  })

  it('lists every calendar the span falls in, Gregorian first', () => {
    expect(spanLines(span, ALL)).toEqual([
      { name: 'Gregorian', text: '85,000 BC – 84,750 BC' },
      { name: 'Visok', text: '14,583 – 14,595.5 VC' }
    ])
  })

  it('builds the card line from the calendars chosen for the board', () => {
    const one = cardSpan({ date: '~2024' }, ALL)!
    expect(cardDateLine(one, ALL, [GREGORIAN, 'Visok', 'Elder'])).toBe('~2024 · ~18,934.15 VC · ~4010 EC')
    expect(cardDateLine(one, ALL, ['Elder'])).toBe('~4010 EC')
    expect(cardDateLine(span, ALL, ['Elder'])).toBe('')
    expect(cardDateLine(one, ALL, ['Gone'])).toBe('')
  })
})

describe('date warnings (were #62)', () => {
  const zoey = { name: 'Zoey Nyxx', ...lifeOf({ birthday: '2006', died: '2090' }, ALL) }
  const card = (title: string, col: number, date: string): DatedCard => ({ title, col, span: cardSpan({ date }, ALL)! })

  it('warns about a card dated before birth or after death', () => {
    expect(dateWarnings(card('Prophecy', 0, '1990'), zoey, [])).toEqual(['Dated before Zoey Nyxx was born (2006).'])
    expect(dateWarnings(card('Remembered', 0, '2100'), zoey, [])).toEqual(['Dated after Zoey Nyxx died (2090).'])
    expect(dateWarnings(card('Ordinary', 0, '2020'), zoey, [])).toEqual([])
  })

  it('does not check rows that are not characters', () => {
    expect(dateWarnings(card('Prophecy', 0, '1990'), null, [])).toEqual([])
  })

  it('warns about a card out of column order', () => {
    const others = [card('Arrival', 1, '2010'), card('Battle', 3, '2030')]
    expect(dateWarnings(card('Flashback', 2, '2005'), null, others)).toEqual(['Dated before “Arrival”, which is in an earlier column.'])
    expect(dateWarnings(card('Flash forward', 2, '2040'), null, others)).toEqual(['Dated after “Battle”, which is in a later column.'])
    expect(dateWarnings(card('Between', 2, '2020'), null, others)).toEqual([])
  })

  it('counts the cards a new birthday or death leaves outside the life', () => {
    const spans = ['1990', '2020', '2100'].map((d) => cardSpan({ date: d }, ALL)!)
    expect(lifeChangeWarning('Zoey Nyxx', zoey, spans)).toBe("In Zoey Nyxx's row, 1 card is dated before Zoey Nyxx was born, and 1 card is dated after Zoey Nyxx died.")
    expect(lifeChangeWarning('Zoey Nyxx', { born: null, died: null }, spans)).toBeNull()
  })
})

describe('BC years in birthday / died (#59)', () => {
  it('keeps a BC year, tidied, instead of dropping it', () => {
    expect(toPartialDate('85000 BC')).toBe('85000 BC')
    expect(toPartialDate(' ~85,000 bc ')).toBe('~85000 BC')
    expect(toPartialDate('1875 CE')).toBe('1875 AD')
    expect(toPartialDate('0 BC')).toBeUndefined()
    expect(toPartialDate('1984-06-12')).toBe('1984-06-12')
  })

  it('accepts it in the form, and shows it with separators', () => {
    expect(isPartialDate('85000 BC')).toBe(true)
    expect(isPartialDate('8325 VC')).toBe(false)
    expect(formatPartialDate('85000 BC')).toBe('85,000 BC')
    expect(formatPartialDate('~1875 AD')).toBe('~1875 AD')
    expect(lifespan('85000 BC', '84900 BC')).toBe('85,000 BC – 84,900 BC')
  })

  it('leaves BC birthdays off the family tree timeline', () => {
    expect(birthYear('85000 BC')).toBeNull()
    expect(birthYear('1984-06-12')).toBe(1984)
  })
})

// ── Over a whole board (core/boardDates.ts) ──────────────────────────────────


describe('date warnings over a board (#59)', () => {
  const unit = (id: string, order: number) => ({ id, label: id, order })
  const note = (id: string, date?: string) => ({ id, uid: `u-${id}`, title: id, body: '', ...(date ? { date } : {}) })
  const card = (id: string, row: string, col: string) => ({ id, noteUid: `u-${id}`, rowId: row, colStart: col, colEnd: col })
  const board = (dates: Record<string, string | undefined>): BoardData =>
    ({
      board: { id: 'b', name: 'B', cards: [card('arrival', 'zoey', 'ch1'), card('prophecy', 'zoey', 'ch2'), card('war', 'events', 'ch3')] },
      characters: [
        { id: 'zoey', type: 'character', name: 'Zoey Nyxx', colour: '#0f0', birthday: '2006', died: '2090' },
        { id: 'events', type: 'character', name: 'Main event', colour: '#00f', rowKind: 'plot' }
      ],
      timeline: [unit('ch1', 1), unit('ch2', 2), unit('ch3', 3)],
      colGroups: [],
      notes: Object.entries(dates).map(([id, d]) => note(id, d)),
      views: []
    }) as unknown as BoardData

  it('warns about the saved card only: before birth, and out of column order', () => {
    const data = board({ arrival: '2010', prophecy: '1990', war: '2050' })
    expect(noteDateNotices(data, 'prophecy', ALL)).toEqual(['Dated before Zoey Nyxx was born (2006).', 'Dated before “arrival”, which is in an earlier column.'])
    expect(noteDateNotices(data, 'arrival', ALL)).toEqual(['Dated after “prophecy”, which is in a later column.'])
  })

  it('never checks a plot row against a life', () => {
    expect(noteDateNotices(board({ war: '1900' }), 'war', ALL)).toEqual([])
  })

  it('counts a character’s cards left outside a changed life', () => {
    expect(characterLifeNotice(board({ arrival: '2010', prophecy: '1990' }), 'zoey', ALL)).toBe("In Zoey Nyxx's row, 1 card is dated before Zoey Nyxx was born.")
    expect(characterLifeNotice(board({ arrival: '2010' }), 'zoey', ALL)).toBeNull()
    expect(characterLifeNotice(board({ war: '1900' }), 'events', ALL)).toBeNull()
  })
})
