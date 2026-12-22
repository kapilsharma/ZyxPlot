import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProjectStore } from '../../src/plugin/store'
import {
  type Calendar,
  calendarProblems,
  convertAll,
  formatGregorian,
  formatInCalendar,
  parseCalendarsFile,
  parseGregorian,
  parseYear,
  serializeCalendars,
  storeGregorian,
  toCalendar
} from '../../src/core/calendars'

// The Zoey Nyxx calendars, as in the design note and issue #58.
const VC: Calendar = { name: 'Visok', short: 'VC', start: '376640 BC', yearLength: 20 }
const EC: Calendar = { name: 'Elder', short: 'EC', start: '78157 BC', yearLength: 20 }
const TC: Calendar = { name: 'Toba', short: 'TC', start: '72157 BC', yearLength: 1 }
const ALL = [VC, EC, TC]

const astro = (text: string): number => {
  const r = parseYear(text, ALL)
  if (!r.ok) throw new Error(r.error)
  return r.value.astro
}

describe('Gregorian years (#58)', () => {
  it('reads BC and AD into astronomical years, with no year 0', () => {
    expect(astro('1 AD')).toBe(1)
    expect(astro('1875')).toBe(1875)
    expect(astro('1 BC')).toBe(0)
    expect(astro('2 BC')).toBe(-1)
    expect(astro('85000 BC')).toBe(-84999)
    expect(astro('85,000 BC')).toBe(-84999)
    expect(astro('85000 bc')).toBe(-84999)
  })

  it('refuses year 0, fractions and junk', () => {
    expect(parseGregorian('0').ok).toBe(false)
    expect(parseGregorian('0 BC').ok).toBe(false)
    expect(parseGregorian('1875.5').ok).toBe(false)
    expect(parseGregorian('soon').ok).toBe(false)
    expect(parseGregorian('').ok).toBe(false)
    expect(parseGregorian('85,00 BC').ok).toBe(false)
  })

  it('keeps the ~ marker', () => {
    const r = parseYear('~85000 BC', ALL)
    expect(r.ok && r.value.approx).toBe(true)
    expect(r.ok && r.value.astro).toBe(-84999)
  })

  it('formats with thousands separators on screen only', () => {
    expect(formatGregorian(-84999)).toBe('85,000 BC')
    expect(formatGregorian(1875)).toBe('1875')
    expect(formatGregorian(0)).toBe('1 BC')
    expect(formatGregorian(-84999, true)).toBe('~85,000 BC')
    expect(storeGregorian(-84999)).toBe('85000 BC')
    expect(storeGregorian(2024)).toBe('2024')
  })
})

describe('conversion: the worked examples of #58', () => {
  // Gregorian | VC | EC | TC  ("—" = before that calendar's year 1)
  const table: [string, string | null, string | null, string | null][] = [
    ['85000 BC', '14,583 VC', null, null],
    ['72157 BC', '15,225.15 VC', '301 EC', '1 TC'],
    ['1 AD', '18,833 VC', '3908.85 EC', '72,158 TC'],
    ['1875 AD', '18,926.7 VC', '4002.55 EC', '74,032 TC'],
    ['2024 AD', '18,934.15 VC', '4010 EC', '74,181 TC']
  ]
  for (const [greg, vc, ec, tc] of table) {
    it(greg, () => {
      const a = astro(greg)
      expect(formatInCalendar(a, VC)).toBe(vc)
      expect(formatInCalendar(a, EC)).toBe(ec)
      expect(formatInCalendar(a, TC)).toBe(tc)
    })
  }

  it('converts back to the same Gregorian year', () => {
    expect(astro('14583 VC')).toBe(astro('85000 BC'))
    expect(astro('15225.15 VC')).toBe(astro('72157 BC'))
    expect(astro('3908.85 EC')).toBe(astro('1 AD'))
    expect(astro('74,181 TC')).toBe(astro('2024'))
    expect(astro('4010 ec')).toBe(astro('2024'))
  })

  it('starts every calendar at year 1', () => {
    expect(toCalendar(astro('376640 BC'), VC)).toBe(1)
    expect(toCalendar(astro('376641 BC'), VC)).toBeNull()
    expect(parseYear('0 VC', ALL).ok).toBe(false)
    expect(parseYear('0.5 VC', ALL).ok).toBe(false)
  })

  it('rounds a value between two Earth years and says so', () => {
    const r = parseYear('14583.07 VC', ALL)
    expect(r.ok && r.value.rounded).toBe(true)
    expect(r.ok && r.value.astro).toBe(astro('14583.05 VC'))
    const exact = parseYear('14583.05 VC', ALL)
    expect(exact.ok && exact.value.rounded).toBe(false)
  })

  it('names an unknown calendar', () => {
    const r = parseYear('12 XC', ALL)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain('VC, EC, TC')
    expect(parseYear('12 VC', []).ok).toBe(false)
  })

  it('lists a year in every calendar, Gregorian first', () => {
    expect(convertAll(astro('85000 BC'), ALL, true)).toEqual([
      { name: 'Gregorian', text: '~85,000 BC' },
      { name: 'Visok', text: '~14,583 VC' },
      { name: 'Elder', text: null },
      { name: 'Toba', text: null }
    ])
  })
})

describe('calendars.json', () => {
  it('round-trips', () => {
    const text = serializeCalendars(ALL)
    expect(parseCalendarsFile(text)).toEqual({ ok: true, calendars: ALL })
  })

  it('treats a broken file as an error, never a partial list', () => {
    expect(parseCalendarsFile('{').ok).toBe(false)
    expect(parseCalendarsFile('{}').ok).toBe(false)
    expect(parseCalendarsFile('{"calendars": [{"name": "Visok", "short": "VC", "start": "soon", "yearLength": 20}]}').ok).toBe(false)
  })

  it('accepts an empty list (Gregorian only)', () => {
    expect(parseCalendarsFile('{"calendars": []}')).toEqual({ ok: true, calendars: [] })
  })

  it('finds every problem a settings form can make', () => {
    expect(calendarProblems(ALL)).toEqual([])
    expect(calendarProblems([{ ...VC, name: ' ' }])[0]).toContain('needs a name')
    expect(calendarProblems([{ ...VC, short: 'V C' }])[0]).toContain('letters only')
    expect(calendarProblems([{ ...VC, short: 'bc' }])[0]).toContain('Gregorian')
    expect(calendarProblems([VC, { ...EC, short: 'vc' }])[0]).toContain('used twice')
    expect(calendarProblems([{ ...VC, start: '0' }])[0]).toContain('start')
    expect(calendarProblems([{ ...VC, yearLength: 0 }])[0]).toContain('more than 0')
  })
})

// ── The store reads and writes calendars.json (#58) ──────────────────────────

describe('ProjectStore calendars', () => {
  let root: string
  const file = (): string => join(root, 'calendars.json')
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'zyx-cal-')).replace(/\\/g, '/')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('treats a missing file as Gregorian only, with no problem', async () => {
    const store = new ProjectStore(root, false)
    expect(await store.loadCalendars()).toBeNull()
    expect(store.calendars).toEqual([])
  })

  it('reads the file, and falls back to Gregorian when it is broken', async () => {
    writeFileSync(file(), serializeCalendars(ALL))
    const store = new ProjectStore(root, false)
    expect(await store.loadCalendars()).toBeNull()
    expect(store.calendars.map((c) => c.short)).toEqual(['VC', 'EC', 'TC'])

    writeFileSync(file(), '{ not json')
    expect(await store.loadCalendars()).toContain('not valid JSON')
    expect(store.calendars).toEqual([])
  })

  it('saves, and writes nothing when there are none and never were', async () => {
    const store = new ProjectStore(root, false)
    await store.saveCalendars([])
    expect(existsSync(file())).toBe(false)

    await store.saveCalendars([VC])
    expect(parseCalendarsFile(readFileSync(file(), 'utf8'))).toEqual({ ok: true, calendars: [VC] })
    expect(store.calendars).toEqual([VC])

    await store.saveCalendars([])
    expect(parseCalendarsFile(readFileSync(file(), 'utf8'))).toEqual({ ok: true, calendars: [] })
  })

  it('never writes to a read-only project', async () => {
    // The store reports the refusal on the console too; keep it out of the test log (#120).
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const store = new ProjectStore(root, true)
      await store.saveCalendars([VC])
      expect(existsSync(file())).toBe(false)
      expect(store.error).toContain('read-only')
      expect(logged).toHaveBeenCalledWith('[zyx-plot]', expect.any(Error))
    } finally {
      logged.mockRestore()
    }
  })
})
