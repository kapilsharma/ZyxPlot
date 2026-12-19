import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Calendar } from '../../src/core/calendars'
import { cardDateLine, cardSpan, formatPoint, formatSpan, GREGORIAN, spanLines } from '../../src/core/dates'
import { readNote, writeNote } from '../../src/storyline/main/data/repository'

// #104: month and day dates on screen (ZyxPlotDocs "Design - Month and day dates", §4–5).

const VISOK: Calendar = { name: 'Visok', short: 'VC', start: '376640 BC', yearLength: 20 }
const text = (date: string, end?: string, calendar: Calendar | null = null) => formatSpan(cardSpan({ date, end }, [VISOK])!, calendar)

describe('Gregorian text', () => {
  it('a year reads as before', () => {
    expect(text('1875')).toBe('1875')
    expect(text('85000 BC')).toBe('85,000 BC')
    expect(text('~1875', '1880')).toBe('~1875 – 1880')
  })

  it('a month or a day', () => {
    expect(text('2027-03')).toBe('Mar 2027')
    expect(text('2027-03-05')).toBe('5 Mar 2027')
    expect(text('~2027-03-15')).toBe('~15 Mar 2027')
  })

  it('shortens a span within one year', () => {
    expect(text('2027-03-03', '2027-03-17')).toBe('3 – 17 Mar 2027')
    expect(text('2027-03-03', '2027-04-17')).toBe('3 Mar – 17 Apr 2027')
    expect(text('2027-03', '2027-06')).toBe('Mar – Jun 2027')
    expect(text('2027-03', '2027-06-30')).toBe('Mar – 30 Jun 2027')
    expect(text('~2027-03-03', '2027-03-17')).toBe('~3 – 17 Mar 2027')
  })

  it('in full across years, or from a year-only start', () => {
    expect(text('2026-12-15', '2027-01-03')).toBe('15 Dec 2026 – 3 Jan 2027')
    expect(text('2027', '2027-06')).toBe('2027 – Jun 2027')
    expect(text('1990', '2027-06')).toBe('1990 – Jun 2027')
    expect(text('85000 BC', '2027-06-01')).toBe('85,000 BC – 1 Jun 2027')
  })

  it('formats points', () => {
    expect(formatPoint({ year: 2027, month: 12, day: 31 })).toBe('31 Dec 2027')
    expect(formatPoint({ year: 2027, month: 1 }, true)).toBe('~Jan 2027')
    expect(formatPoint({ year: -84999 })).toBe('85,000 BC')
  })
})

describe('other calendars show the year only (§4)', () => {
  it('the same text as a year date in that year', () => {
    expect(text('2027-03-15', undefined, VISOK)).toBe(text('2027', undefined, VISOK))
    expect(text('2027-03', '2027-06', VISOK)).toBe(text('2027', undefined, VISOK))
    expect(text('2026-12-15', '2027-01-03', VISOK)).toBe(text('2026', '2027', VISOK))
  })

  it('in the date line and hover tip', () => {
    const span = cardSpan({ date: '2027-03-15' }, [VISOK])!
    expect(cardDateLine(span, [VISOK], [GREGORIAN, 'Visok'])).toBe(`15 Mar 2027 · ${text('2027', undefined, VISOK)}`)
    expect(spanLines(span, [VISOK]).map((l) => l.name)).toEqual([GREGORIAN, 'Visok'])
  })
})

describe('written as typed, quoted (§5)', () => {
  let root = ''
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true })
  })

  it('a month or day is quoted in the file, and reads back the same', async () => {
    root = mkdtempSync(join(tmpdir(), 'zyx-date-text-'))
    await writeNote(root, 'b1', { id: 'n', uid: 'u1', title: 'N', boards: ['b1'], body: '\n', date: '2027-03-15', end: '~2027-04' })
    const dir = join(root, 'boards', 'b1', 'notes')
    const file = readFileSync(join(dir, readdirSync(dir)[0]), 'utf8')
    expect(file).toMatch(/^date: ['"]2027-03-15['"]$/m)
    const { value } = await readNote(root, 'b1', 'n')
    expect(value.date).toBe('2027-03-15')
    expect(value.end).toBe('~2027-04')
  })
})
