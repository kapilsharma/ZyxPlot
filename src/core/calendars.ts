/**
 * Fictional calendars (#58). No Obsidian dependency, so it is unit-tested.
 *
 * A project may define calendars in `calendars.json`, next to `project.json`.
 * Every date Zyx Plot stores is a Gregorian year; the other calendars are only
 * ever calculated from it. Each calendar is a start year and a year length:
 *
 *   { "name": "Visok", "short": "VC", "start": "376640 BC", "yearLength": 20 }
 *
 * Counting rules (ZyxPlotDocs: Design - Calendars and dates):
 * - Every calendar starts at year 1; none has a year 0. Gregorian goes 1 BC → 1 AD.
 * - Only Gregorian goes back past its start, as BC. Another calendar has no
 *   value for a year before its year 1, never a negative one.
 * - Years only. A calendar whose year lasts several Earth years counts in
 *   decimals: with `yearLength: 20`, 0.05 is one Earth year.
 *
 * Internally a Gregorian year is an astronomical year: AD y → y, BC y → 1 − y
 * (1 BC = 0, 2 BC = −1), so the arithmetic needs no special case for year 0.
 */

export interface Calendar {
  name: string
  /** Shown after a year and typed to name the calendar: `14583 VC`. */
  short: string
  /** The Gregorian year in which this calendar's year 1 begins, as written: `376640 BC`. */
  start: string
  /** How many Earth years one year of this calendar lasts. */
  yearLength: number
}

/** The file that holds a project's calendars, relative to the project folder. */
export const CALENDARS_FILE = 'calendars.json'

/** Units that always mean Gregorian, so no calendar may use them as its short name. */
const GREGORIAN_UNITS = ['BC', 'AD', 'BCE', 'CE']

/** A year read from text: where it falls (astronomical year) and whether it was marked `~`. */
export interface ParsedYear {
  astro: number
  approx: boolean
  /** The calendar it was typed in; `null` for Gregorian. */
  calendar: Calendar | null
  /** True when a calendar value fell between two Earth years and was rounded. */
  rounded: boolean
}

export type YearResult = { ok: true; value: ParsedYear } | { ok: false; error: string }

const NUMBER = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$|^\d+(?:\.\d+)?$/

/** `~85,000 BC` → { approx, number: "85,000", unit: "BC" }; null when it isn't number-then-unit. */
function splitYear(text: string): { approx: boolean; number: string; unit: string } | null {
  let s = text.trim()
  let approx = false
  if (s.startsWith('~')) {
    approx = true
    s = s.slice(1).trim()
  }
  const m = /^([\d.,]+)\s*([\p{L}]*)$/u.exec(s)
  if (!m) return null
  return { approx, number: m[1], unit: m[2] }
}

/** Gregorian AD/BC year → astronomical year. */
export function astroFromGregorian(year: number, bc: boolean): number {
  return bc ? 1 - year : year
}

/** Read a plain Gregorian year: `85000 BC`, `85,000 BC`, `1875`, `1875 AD`. Calendars are not allowed. */
export function parseGregorian(text: string): YearResult {
  return parseYear(text, [])
}

/**
 * Read a year written in Gregorian (`85000 BC`, `1875`, `1875 AD`) or in one of
 * `calendars` by its short name (`14583 VC`, `4010.05 EC`). A leading `~` marks
 * it approximate. Thousands separators are accepted.
 */
export function parseYear(text: string, calendars: readonly Calendar[]): YearResult {
  const parts = splitYear(text)
  if (!parts || !NUMBER.test(parts.number)) {
    return { ok: false, error: `“${text.trim()}” isn't a year. Write it like 85000 BC, 1875 or 14583 VC.` }
  }
  const value = Number(parts.number.replace(/,/g, ''))
  const unit = parts.unit.toUpperCase()

  if (unit === '' || GREGORIAN_UNITS.includes(unit)) {
    if (!Number.isInteger(value)) return { ok: false, error: 'A Gregorian year is a whole number.' }
    if (value < 1) return { ok: false, error: 'There is no year 0: 1 BC is followed by 1 AD.' }
    const bc = unit === 'BC' || unit === 'BCE'
    return { ok: true, value: { astro: astroFromGregorian(value, bc), approx: parts.approx, calendar: null, rounded: false } }
  }

  const calendar = calendars.find((c) => c.short.toUpperCase() === unit)
  if (!calendar) {
    const known = calendars.map((c) => c.short).join(', ')
    return { ok: false, error: `No calendar called “${parts.unit}”.${known ? ` This project has: ${known}.` : ' This project has no calendars.'}` }
  }
  if (value < 1) return { ok: false, error: `${calendar.name} starts at year 1.` }
  const { astro, rounded } = fromCalendar(value, calendar)
  return { ok: true, value: { astro, approx: parts.approx, calendar, rounded } }
}

/** A calendar's start as an astronomical year, or null when `start` can't be read. */
export function startAstro(calendar: Calendar): number | null {
  const r = parseGregorian(calendar.start)
  return r.ok ? r.value.astro : null
}

/** Where an astronomical year falls in `calendar`, or null before its year 1. */
export function toCalendar(astro: number, calendar: Calendar): number | null {
  const start = startAstro(calendar)
  if (start === null) return null
  const value = 1 + (astro - start) / calendar.yearLength
  // Rounded to a 1e-9 grid so 0.05 steps don't print as 0.049999…
  const clean = Math.round(value * 1e9) / 1e9
  return clean >= 1 ? clean : null
}

/** A value in `calendar` → astronomical year, rounded to a whole Earth year. */
export function fromCalendar(value: number, calendar: Calendar): { astro: number; rounded: boolean } {
  const start = startAstro(calendar) ?? 0
  const exact = start + (value - 1) * calendar.yearLength
  const astro = Math.round(exact)
  return { astro, rounded: Math.abs(exact - astro) > 1e-6 }
}

/** `85000` → `85,000`; years below 10,000 keep no separator (`1875`). Display only. */
function withThousands(n: string): string {
  const [int, frac] = n.split('.')
  const grouped = int.length > 4 ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : int
  return frac ? `${grouped}.${frac}` : grouped
}

/** A Gregorian year for the screen: `85,000 BC`, `1875`. */
export function formatGregorian(astro: number, approx = false): string {
  const text = astro >= 1 ? withThousands(String(astro)) : `${withThousands(String(1 - astro))} BC`
  return (approx ? '~' : '') + text
}

/** A Gregorian year as stored in a file: `85000 BC`, `1875` (no separators). */
export function storeGregorian(astro: number, approx = false): string {
  const text = astro >= 1 ? String(astro) : `${1 - astro} BC`
  return (approx ? '~' : '') + text
}

/** A year in `calendar` for the screen (`14,583.5 VC`), or null before its year 1. */
export function formatInCalendar(astro: number, calendar: Calendar, approx = false): string | null {
  const value = toCalendar(astro, calendar)
  if (value === null) return null
  // At most two decimals: 0.05 steps for 20-year calendars. Trailing zeros dropped.
  const fixed = (Math.round(value * 100) / 100).toFixed(2).replace(/\.?0+$/, '')
  return `${approx ? '~' : ''}${withThousands(fixed)} ${calendar.short}`
}

/** One line per calendar for a year: Gregorian first, then each calendar (null = before its year 1). */
export function convertAll(astro: number, calendars: readonly Calendar[], approx = false): { name: string; text: string | null }[] {
  return [
    { name: 'Gregorian', text: formatGregorian(astro, approx) },
    ...calendars.map((c) => ({ name: c.name, text: formatInCalendar(astro, c, approx) }))
  ]
}

// ── The calendars file ─────────────────────────────────────────────────────

/** What is wrong with one calendar, or null. `others` are the calendars before it (for duplicate short names). */
export function calendarProblem(c: Calendar, others: readonly Calendar[]): string | null {
  const label = c.name.trim() || c.short.trim() || 'A calendar'
  if (!c.name.trim()) return 'Every calendar needs a name.'
  if (!/^\p{L}+$/u.test(c.short.trim())) return `${label}: the short name must be letters only, like VC.`
  if (GREGORIAN_UNITS.includes(c.short.trim().toUpperCase())) return `${label}: “${c.short.trim()}” is kept for Gregorian years.`
  if (others.some((o) => o.short.trim().toUpperCase() === c.short.trim().toUpperCase())) return `${label}: the short name “${c.short.trim()}” is used twice.`
  const start = parseGregorian(c.start)
  if (!start.ok) return `${label}: the start must be a Gregorian year, like 376640 BC.`
  if (!(typeof c.yearLength === 'number' && Number.isFinite(c.yearLength) && c.yearLength > 0)) return `${label}: a year must last more than 0 Earth years.`
  return null
}

/** Every problem in a list of calendars, in order. Empty when they can be saved. */
export function calendarProblems(list: readonly Calendar[]): string[] {
  return list.map((c, i) => calendarProblem(c, list.slice(0, i))).filter((p): p is string => p !== null)
}

export type CalendarsFile = { ok: true; calendars: Calendar[] } | { ok: false; error: string }

/** Read `calendars.json`. Anything broken is an error, and the project then falls back to Gregorian only. */
export function parseCalendarsFile(text: string): CalendarsFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'calendars.json is not valid JSON.' }
  }
  const list = (raw as { calendars?: unknown } | null)?.calendars
  if (!Array.isArray(list)) return { ok: false, error: 'calendars.json has no "calendars" list.' }
  const calendars: Calendar[] = []
  for (const item of list) {
    const o = (item ?? {}) as Record<string, unknown>
    calendars.push({
      name: typeof o.name === 'string' ? o.name.trim() : '',
      short: typeof o.short === 'string' ? o.short.trim() : '',
      start: typeof o.start === 'string' ? o.start.trim() : typeof o.start === 'number' ? String(o.start) : '',
      yearLength: typeof o.yearLength === 'number' ? o.yearLength : Number.NaN
    })
  }
  const problems = calendarProblems(calendars)
  if (problems.length) return { ok: false, error: `calendars.json: ${problems[0]}` }
  return { ok: true, calendars }
}

/** The text written to `calendars.json`. */
export function serializeCalendars(calendars: readonly Calendar[]): string {
  const clean = calendars.map((c) => ({ name: c.name.trim(), short: c.short.trim(), start: c.start.trim(), yearLength: c.yearLength }))
  return JSON.stringify({ calendars: clean }, null, 2) + '\n'
}
