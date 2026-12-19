/**
 * Dates on cards and characters (#59). No Obsidian dependency, so it is unit-tested.
 *
 * Every date is stored as a Gregorian year (`85000 BC`, `1875`, `~1875`), or
 * as an ISO month or day (`2027-03`, `2027-03-15`, #93); the project's other
 * calendars (#58, `calendars.ts`) are only calculated from the year.
 * A card's note has `date` and optionally `end`; a character has `birthday`
 * and `died`. Warnings never block: a story may well show someone after their
 * death or before their birth, so the author decides.
 */
import { formatGregorian, formatInCalendar, parseYear, storeGregorian, type Calendar } from './calendars'

// ── Points in time, to the year, month or day (#103) ──────────────────────────

/** How finely a date is known: from how it is written (design: Month and day dates, §1). */
export type Precision = 'year' | 'month' | 'day'

/**
 * A date as written: an astronomical year (1 BC = 0), and a month and day when
 * the date has them (ISO dates, years 1–9999 only).
 */
export interface DatePoint {
  year: number
  /** 1–12. */
  month?: number
  /** 1–31; only with a month. */
  day?: number
}

export function precisionOf(p: DatePoint): Precision {
  return p.day !== undefined ? 'day' : p.month !== undefined ? 'month' : 'year'
}

const RANK: Record<Precision, number> = { year: 0, month: 1, day: 2 }

/** The coarser of two precisions: dates are compared at it (§3). */
export function coarser(a: Precision, b: Precision): Precision {
  return RANK[a] <= RANK[b] ? a : b
}

/** −1, 0 or 1: `a` before, at or after `b`, looking only as finely as `precision`. */
export function compareAt(a: DatePoint, b: DatePoint, precision: Precision): number {
  const parts = (p: DatePoint): number[] => [p.year, p.month ?? 1, p.day ?? 1].slice(0, RANK[precision] + 1)
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  return 0
}

/** −1, 0 or 1, at the coarser of the two dates' precisions: `1984` is not before `1984-06-12`. */
export function comparePoints(a: DatePoint, b: DatePoint): number {
  return compareAt(a, b, coarser(precisionOf(a), precisionOf(b)))
}

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

function daysIn(year: number, month: number): number {
  return month === 2 && isLeap(year) ? 29 : MONTH_DAYS[month - 1]
}

/** Days of `year` before the given month and day (1 January → 0). Whole numbers: no `Date`, no time zone. */
function dayOfYear(year: number, month: number, day: number): number {
  let n = day - 1
  for (let m = 1; m < month; m++) n += daysIn(year, m)
  return n
}

/** Where a point starts, in astronomical years: `1984` → 1984, `1984-07-02` → 1984.5 (a leap year). */
export function atOf(p: DatePoint): number {
  if (p.month === undefined) return p.year
  return p.year + dayOfYear(p.year, p.month, p.day ?? 1) / (isLeap(p.year) ? 366 : 365)
}

/** Where a point ends: the start of the year, month or day after it. A year point ends at `year + 1`, as before. */
export function afterOf(p: DatePoint): number {
  if (p.month === undefined) return p.year + 1
  if (p.day === undefined) return p.month === 12 ? p.year + 1 : atOf({ year: p.year, month: p.month + 1 })
  if (p.day < daysIn(p.year, p.month)) return atOf({ year: p.year, month: p.month, day: p.day + 1 })
  return p.month === 12 ? p.year + 1 : atOf({ year: p.year, month: p.month + 1 })
}

/**
 * The month or day start nearest `at` (#105: snapping on the calendar view), or
 * null outside years 1–9999, where there are no ISO dates.
 */
export function pointNear(at: number, unit: 'month' | 'day'): DatePoint | null {
  const year = Math.floor(at)
  if (year < 1 || year > 9999) return null
  let best: DatePoint = { year: year + 1, month: 1, ...(unit === 'day' ? { day: 1 } : {}) }
  if (unit === 'month') {
    for (let m = 1; m <= 12; m++) if (Math.abs(atOf({ year, month: m }) - at) < Math.abs(atOf(best) - at)) best = { year, month: m }
  } else {
    const length = isLeap(year) ? 366 : 365
    let n = Math.round((at - year) * length)
    if (n < length) {
      let month = 1
      while (n >= daysIn(year, month)) n -= daysIn(year, month++)
      best = { year, month, day: n + 1 }
    }
  }
  return best.year > 9999 ? null : best
}

/** The year, month or day before a point, at its own precision. */
export function previousPoint(p: DatePoint): DatePoint {
  if (p.month === undefined) return { year: p.year - 1 }
  if (p.day === undefined) return p.month === 1 ? { year: p.year - 1, month: 12 } : { year: p.year, month: p.month - 1 }
  if (p.day > 1) return { ...p, day: p.day - 1 }
  const prev = p.month === 1 ? { year: p.year - 1, month: 12 } : { year: p.year, month: p.month - 1 }
  return { ...prev, day: daysIn(prev.year, prev.month) }
}

/**
 * A point near `at` written to `precision`, snapping to `unit` (no finer than
 * the precision): a day card zoomed out snaps to the first of a month. Null
 * when it can't be written as an ISO date.
 */
function snapPoint(at: number, precision: Precision, unit: 'month' | 'day'): DatePoint | null {
  if (precision === 'year') return { year: Math.round(at) }
  const p = pointNear(at, precision === 'month' ? 'month' : unit)
  if (!p) return null
  return precision === 'day' && p.day === undefined ? { ...p, day: 1 } : p
}

/**
 * A drag on the calendar view snapped to months or days (#105): the dragged
 * edge (or, moving, the start) goes to `at`, in years along the axis; for the
 * end, `at` is where the bar stops. `unit` is the finest the zoom allows. Each
 * end keeps its own precision. Null when this drag can only move whole years:
 * then {@link draggedSpan} is used, as for year dates.
 */
export function preciseDrag(span: Span, mode: DragMode, at: number, unit: 'month' | 'day' | null): Span | null {
  if (!unit || (!span.from && !span.to)) return null
  const from = fromOf(span)
  const to = toOf(span)
  const finest = (p: DatePoint): 'month' | 'day' | null => {
    const precision = precisionOf(p)
    if (precision === 'year') return null
    return precision === 'month' || unit === 'month' ? 'month' : 'day'
  }
  if (mode === 'move') {
    if (!finest(from)) return null
    const first = snapPoint(at, precisionOf(from), finest(from)!)
    if (!first) return null
    const shift = atOf(first) - atOf(from)
    const last = precisionOf(to) === 'year' ? { year: to.year + Math.round(shift) } : snapPoint(atOf(to) + shift, precisionOf(to), finest(to)!)
    return last ? spanOf(first, last, span.approx) : null
  }
  if (mode === 'start') {
    if (!finest(from)) return null
    const first = snapPoint(at, precisionOf(from), finest(from)!)
    if (!first) return null
    return spanOf(atOf(first) > atOf(to) ? to : first, to, span.approx)
  }
  if (!finest(to)) return null
  const stop = snapPoint(at, precisionOf(to), finest(to)!)
  if (!stop) return null
  const last = previousPoint(stop)
  return spanOf(from, atOf(last) < atOf(from) ? from : last, span.approx)
}

/** The same point in another year (a drag moves years only, until #105); a 29 February becomes the 28th. */
function inYear(p: DatePoint, year: number): DatePoint {
  if (p.month === undefined || year < 1 || year > 9999) return { year }
  if (p.day === undefined) return { year, month: p.month }
  return { year, month: p.month, day: Math.min(p.day, daysIn(year, p.month)) }
}

/** The point an ISO month or day date stands for; null when it isn't one, or names a month or day that doesn't exist. */
function isoPoint(text: string | undefined): DatePoint | null {
  const d = isoDate(text)
  if (!d || isoProblem(d)) return null
  const [month, day] = d.rest.slice(1).split('-').map(Number)
  return day === undefined ? { year: d.year, month } : { year: d.year, month, day }
}

/** How a stored date reads. */
export type StoredYear =
  | { kind: 'none' }
  /** A Gregorian year: what Zyx Plot writes. */
  | { kind: 'ok'; astro: number; approx: boolean }
  /** A year in one of the project's other calendars, typed straight into Properties: readable, but should be converted. */
  | { kind: 'calendar'; astro: number; approx: boolean; gregorian: string }
  /** Can't be read. Kept in the note as written. */
  | { kind: 'bad'; text: string; error: string }

/** A stored date read with its month and day (#103): {@link readStoredYear}, plus the point it stands for. */
type StoredDate = StoredYear & { point?: DatePoint }

/** `1984-06-12` or `1984-06`: an ISO date (YAML turns an unquoted one into a date). Its year is the `astro` of {@link StoredYear}; the month and day are its `point` (#103). */
const ISO_DATE = /^(~?)(\d{4})-\d{2}(?:-\d{2})?$/

/** An ISO month or day date, `~` allowed: its year and the `-MM[-DD]` after it. */
interface IsoDate {
  approx: boolean
  year: number
  /** `-06` or `-06-12`. */
  rest: string
}

/** `~2027-03-15` → its parts; null when it isn't an ISO month or day date of year 1 or later. */
function isoDate(text: string | undefined): IsoDate | null {
  const m = /^(~?)\s*(\d{4})(-\d{2}(?:-\d{2})?)$/.exec(text?.trim() ?? '')
  if (!m || Number(m[2]) < 1) return null
  return { approx: m[1] === '~', year: Number(m[2]), rest: m[3] }
}

/** What is wrong with an ISO date's month or day (`2027-13`, `2027-02-30`), or null. */
function isoProblem(d: IsoDate): string | null {
  const [month, day] = d.rest.slice(1).split('-').map(Number)
  if (month < 1 || month > 12) return `There is no month ${String(month).padStart(2, '0')}.`
  if (day === undefined) return null
  const leap = (d.year % 4 === 0 && d.year % 100 !== 0) || d.year % 400 === 0
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  return day < 1 || day > days ? `${d.year}-${String(month).padStart(2, '0')} has no day ${day}.` : null
}

/** An ISO date's text with another year, keeping its month and day: `2027-03-15` in 2029 → `2029-03-15`. Null outside years 1–9999. */
function isoInYear(d: IsoDate, astro: number, approx: boolean): string | null {
  if (astro < 1 || astro > 9999) return null
  return `${approx ? '~' : ''}${String(astro).padStart(4, '0')}${d.rest}`
}

/** Read a stored `date`, `end`, `birthday` or `died`, to the year. */
export function readStoredYear(text: string | undefined, calendars: readonly Calendar[]): StoredYear {
  const { point: _point, ...year } = readStoredDate(text, calendars)
  return year
}

/** Read a stored date, keeping its month and day as `point` (#103). */
function readStoredDate(text: string | undefined, calendars: readonly Calendar[]): StoredDate {
  if (!text?.trim()) return { kind: 'none' }
  const iso = ISO_DATE.exec(text.trim())
  if (iso && Number(iso[2]) >= 1) {
    // A month or day that doesn't exist (`2027-13`) still counts as its year, as before #103.
    const year = Number(iso[2])
    return { kind: 'ok', astro: year, approx: iso[1] === '~', point: isoPoint(text) ?? { year } }
  }
  const gregorian = parseYear(text, [])
  if (gregorian.ok) return { kind: 'ok', astro: gregorian.value.astro, approx: gregorian.value.approx, point: { year: gregorian.value.astro } }
  const other = parseYear(text, calendars)
  if (other.ok) {
    const { astro, approx } = other.value
    return { kind: 'calendar', astro, approx, gregorian: storeGregorian(astro, approx), point: { year: astro } }
  }
  return { kind: 'bad', text: text.trim(), error: other.error }
}

/** Where a stored date falls, or null when there is none or it can't be read. */
function pointOf(y: StoredDate): DatePoint | null {
  return y.kind === 'ok' || y.kind === 'calendar' ? (y.point ?? null) : null
}

/**
 * A card's dates as a span, or null without a readable `date`.
 *
 * `start` is where the date starts and `end` where its end date starts, in
 * astronomical years: whole years for year dates, so a board with year dates
 * only has exactly the numbers it had before #103. `from` / `to` say what was
 * written, to the month or day; absent, the span is whole years `start`–`end`.
 * Draw it up to {@link spanEndExcl}, never `end + 1`.
 */
export interface Span {
  start: number
  end: number
  approx: boolean
  from?: DatePoint
  to?: DatePoint
}

/** The date a span starts on, as written. */
export function fromOf(span: Span): DatePoint {
  return span.from ?? { year: span.start }
}

/** The date a span ends on, as written. */
export function toOf(span: Span): DatePoint {
  return span.to ?? { year: span.end }
}

/** Where a span stops: the start of the year, month or day after its end (#103). `end + 1` for a year span. */
export function spanEndExcl(span: Span): number {
  return afterOf(toOf(span))
}

/** True when a span is one date: one year, month or day. Drawn as a point. */
export function isPointSpan(span: Span): boolean {
  const a = fromOf(span)
  const b = toOf(span)
  return a.year === b.year && a.month === b.month && a.day === b.day
}

/**
 * A span between two points (`to` not before `from`; if it is, the span is
 * `from` alone). Whole years carry no `from` / `to`: such a span is exactly
 * what it was before #103.
 */
export function spanOf(from: DatePoint, to: DatePoint, approx: boolean): Span {
  const end = atOf(to) < atOf(from) ? from : to
  const span: Span = { start: atOf(from), end: atOf(end), approx }
  if (precisionOf(from) !== 'year' || precisionOf(end) !== 'year') {
    span.from = from
    span.to = end
  }
  return span
}

/** The span covering all of `spans` (a column group's dated children, the columns a card spans). */
export function joinSpans(spans: readonly Span[]): Span {
  const first = spans.reduce((a, b) => (b.start < a.start ? b : a))
  const last = spans.reduce((a, b) => (b.end > a.end ? b : a))
  return { ...spanOf(fromOf(first), toOf(last), spans.some((s) => s.approx)) }
}

export function cardSpan(note: { date?: string; end?: string }, calendars: readonly Calendar[]): Span | null {
  const date = readStoredDate(note.date, calendars)
  const from = pointOf(date)
  if (from === null) return null
  const to = pointOf(readStoredDate(note.end, calendars)) ?? from
  const approx = (date.kind === 'ok' || date.kind === 'calendar') && date.approx
  return spanOf(from, to, approx)
}

/** What is wrong with a card's stored dates, for the author to see: unreadable, or typed in another calendar. */
export function storedDateProblems(note: { date?: string; end?: string }, calendars: readonly Calendar[]): { field: 'date' | 'end'; message: string; gregorian?: string }[] {
  const out: { field: 'date' | 'end'; message: string; gregorian?: string }[] = []
  for (const field of ['date', 'end'] as const) {
    const y = readStoredYear(note[field], calendars)
    if (y.kind === 'bad') out.push({ field, message: `${field} “${y.text}” can't be read. ${y.error}` })
    if (y.kind === 'calendar') out.push({ field, message: `${field} “${note[field]?.trim()}” isn't a Gregorian year. Saved notes keep Gregorian years; it is ${formatGregorian(y.astro, y.approx)}.`, gregorian: y.gregorian })
  }
  return out
}

// ── The Date form ─────────────────────────────────────────────────────────────

export type DateInput =
  | { ok: true; date: string | undefined; end: string | undefined; notes: string[] }
  | { ok: false; error: string }

/**
 * Read what the author typed in the Date form: each field in Gregorian or any
 * calendar. Returns the Gregorian text to save. Both empty clears the dates.
 */
export function parseDateInput(dateText: string, endText: string, calendars: readonly Calendar[]): DateInput {
  const notes: string[] = []
  const read = (text: string, label: string): { astro: number; stored: string; iso: boolean } | string => {
    // #102: a month or day date (`2027-03`, `2027-03-15`) is saved as typed.
    const iso = isoDate(text)
    if (iso) {
      const problem = isoProblem(iso)
      if (problem) return `${label}: ${problem}`
      return { astro: iso.year, stored: `${iso.approx ? '~' : ''}${String(iso.year).padStart(4, '0')}${iso.rest}`, iso: true }
    }
    const r = parseYear(text, calendars)
    if (!r.ok) return `${label}: ${r.error}`
    if (r.value.rounded) notes.push(`${label} fell between two Earth years and was rounded to ${formatGregorian(r.value.astro)}.`)
    return { astro: r.value.astro, stored: storeGregorian(r.value.astro, r.value.approx), iso: false }
  }
  if (!dateText.trim() && !endText.trim()) return { ok: true, date: undefined, end: undefined, notes }
  if (!dateText.trim()) return { ok: false, error: 'An end needs a date to start from.' }
  const date = read(dateText, 'Date')
  if (typeof date === 'string') return { ok: false, error: date }
  if (!endText.trim()) return { ok: true, date: date.stored, end: undefined, notes }
  const end = read(endText, 'End')
  if (typeof end === 'string') return { ok: false, error: end }
  if (end.astro < date.astro) return { ok: false, error: 'The end is before the date.' }
  // In the same year, ISO dates (zero-padded, `~` aside) compare as text.
  const bare = (s: string): string => s.replace(/^~/, '')
  if (end.astro === date.astro && date.iso && end.iso && bare(end.stored) < bare(date.stored)) return { ok: false, error: 'The end is before the date.' }
  // An end in the same year says nothing more, unless it has a month or day.
  const sameYear = end.astro === date.astro && !end.iso
  return { ok: true, date: date.stored, end: sameYear || bare(end.stored) === bare(date.stored) ? undefined : end.stored, notes }
}

// ── Showing dates ─────────────────────────────────────────────────────────────

/** The id that stands for Gregorian in a list of calendars to show. */
export const GREGORIAN = 'Gregorian'

/** A span in one calendar (`null` = Gregorian): `85,000 BC`, `14,583 – 14,595.5 VC`, or null when it falls before that calendar. */
export function formatSpan(span: Span, calendar: Calendar | null): string | null {
  // #104: a month or day in Gregorian, from the date as written. Other calendars have years only.
  if (!calendar && (span.from || span.to)) return formatPreciseSpan(fromOf(span), toOf(span), span.approx)
  const one = (astro: number, approx: boolean): string | null => (calendar ? formatInCalendar(astro, calendar, approx) : formatGregorian(astro, approx))
  const first = fromOf(span).year
  const last = toOf(span).year
  const start = one(first, span.approx)
  if (last === first) return start
  const end = one(last, false)
  if (!start && !end) return null
  if (!start) return `… – ${end}`
  if (!end) return start
  // `14,583 VC – 14,595.5 VC` → `14,583 – 14,595.5 VC`.
  const unit = calendar ? ` ${calendar.short}` : ''
  return unit && start.endsWith(unit) && end.endsWith(unit) ? `${start.slice(0, -unit.length)} – ${end}` : `${start} – ${end}`
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A point for the screen: `1875`, `85,000 BC`, `Mar 2027`, `15 Mar 2027`. */
export function formatPoint(p: DatePoint, approx = false): string {
  if (p.month === undefined) return formatGregorian(p.year, approx)
  const month = `${MONTH_NAMES[p.month - 1]} ${p.year}`
  return (approx ? '~' : '') + (p.day === undefined ? month : `${p.day} ${month}`)
}

/**
 * A span with a month or day, shortened where its ends share a year (#104):
 * `15 Mar 2027`, `3 – 17 Mar 2027`, `3 Mar – 17 Apr 2027`, `Mar – Jun 2027`,
 * `15 Dec 2026 – 3 Jan 2027`.
 */
function formatPreciseSpan(from: DatePoint, to: DatePoint, approx: boolean): string {
  const last = formatPoint(to)
  const same = from.year === to.year && from.month === to.month && from.day === to.day
  if (same) return formatPoint(from, approx)
  const tilde = approx ? '~' : ''
  // A year-only start, or another year: each end in full.
  if (from.year !== to.year || from.month === undefined) return `${formatPoint(from, approx)} – ${last}`
  const month = MONTH_NAMES[from.month - 1]
  // Days of one month: `3 – 17 Mar 2027`.
  if (from.day !== undefined && to.day !== undefined && from.month === to.month) return `${tilde}${from.day} – ${last}`
  return `${tilde}${from.day === undefined ? month : `${from.day} ${month}`} – ${last}`
}

/** One line per calendar, Gregorian first; calendars the span falls before are left out. */
export function spanLines(span: Span, calendars: readonly Calendar[]): { name: string; text: string }[] {
  const lines: { name: string; text: string }[] = []
  const g = formatSpan(span, null)
  if (g) lines.push({ name: GREGORIAN, text: g })
  for (const c of calendars) {
    const t = formatSpan(span, c)
    if (t) lines.push({ name: c.name, text: t })
  }
  return lines
}

/** The date line under a card's title, in the calendars chosen for the board (by name; `Gregorian` for Gregorian). */
export function cardDateLine(span: Span, calendars: readonly Calendar[], shown: readonly string[]): string {
  const parts: string[] = []
  for (const name of shown) {
    if (name === GREGORIAN) {
      const t = formatSpan(span, null)
      if (t) parts.push(t)
      continue
    }
    const c = calendars.find((x) => x.name === name)
    const t = c ? formatSpan(span, c) : null
    if (t) parts.push(t)
  }
  return parts.join(' · ')
}

// ── Warnings (were #62) ──────────────────────────────────────────────────────

/** A character's life, from `birthday` / `died` (ISO or BC), to the month or day when written so (#103). */
export function lifeOf(c: { birthday?: string; died?: string }, calendars: readonly Calendar[]): Life {
  return { born: pointOf(readStoredDate(c.birthday, calendars)), died: pointOf(readStoredDate(c.died, calendars)) }
}

export interface Life {
  born: DatePoint | null
  died: DatePoint | null
}

/** What the warnings need to know about one card. */
export interface DatedCard {
  title: string
  /** The card's column, as a position in the board's column order (the column it starts in). */
  col: number
  span: Span
}

/**
 * Notices for a card whose date was just set. `person` is the card's row when
 * that row is a character (plot and calendar rows have no life to check).
 * `others` are the board's other dated cards.
 */
export function dateWarnings(card: DatedCard, person: ({ name: string } & Life) | null, others: readonly DatedCard[]): string[] {
  // Compared at the coarser precision (#103): `1984` is not before `1984-06-12`.
  const out: string[] = []
  const from = fromOf(card.span)
  if (person?.born && comparePoints(from, person.born) < 0) out.push(`Dated before ${person.name} was born (${formatGregorian(person.born.year)}).`)
  if (person?.died && comparePoints(toOf(card.span), person.died) > 0) out.push(`Dated after ${person.name} died (${formatGregorian(person.died.year)}).`)
  const earlier = others.find((o) => o.col < card.col && comparePoints(fromOf(o.span), from) > 0)
  if (earlier) out.push(`Dated before “${earlier.title}”, which is in an earlier column.`)
  const later = others.find((o) => o.col > card.col && comparePoints(fromOf(o.span), from) < 0)
  if (later) out.push(`Dated after “${later.title}”, which is in a later column.`)
  return out
}

/** A notice when a character's new `birthday` / `died` leaves cards in their row outside their life, or null. */
export function lifeChangeWarning(name: string, life: Life, cards: readonly Span[]): string | null {
  const { born, died } = life
  const before = born === null ? 0 : cards.filter((s) => comparePoints(fromOf(s), born) < 0).length
  const after = died === null ? 0 : cards.filter((s) => comparePoints(toOf(s), died) > 0).length
  const parts: string[] = []
  if (before) parts.push(`${before} ${before === 1 ? 'card is' : 'cards are'} dated before ${name} was born`)
  if (after) parts.push(`${after} ${after === 1 ? 'card is' : 'cards are'} dated after ${name} died`)
  return parts.length ? `In ${name}'s row, ${parts.join(', and ')}.` : null
}

// ── Dragging on the calendar view (#61) ─────────────────────────────────────

/** What is being dragged: the whole card, or one end of a span. */
export type DragMode = 'move' | 'start' | 'end'

/**
 * The span after a drag puts the dragged edge (or, moving, the start) at `year`.
 * Never inside out. A month or day is kept and only its year moves (#103; the
 * calendar view drags whole years until #105).
 */
export function draggedSpan(span: Span, mode: DragMode, year: number): Span {
  if (span.from || span.to) {
    const from = fromOf(span)
    const to = toOf(span)
    if (mode === 'move') return spanOf(inYear(from, year), inYear(to, year + (to.year - from.year)), span.approx)
    if (mode === 'start') return spanOf(inYear(from, Math.min(year, to.year)), to, span.approx)
    return spanOf(from, inYear(to, Math.max(year, from.year)), span.approx)
  }
  if (mode === 'move') return { start: year, end: year + (span.end - span.start), approx: span.approx }
  if (mode === 'start') return { start: Math.min(year, span.end), end: span.end, approx: span.approx }
  return { start: span.start, end: Math.max(year, span.start), approx: span.approx }
}

/**
 * The note's new `date` / `end` for a span: Gregorian, `~` kept, no `end` for a
 * single year. `was` is what the note held: a month or day there is kept, in the
 * span's new year (#102), so a drag on the calendar view moves the year only.
 * Outside years 1–9999 there are no ISO dates, so only the year is written.
 */
export function spanPatch(span: Span, was: { date?: string; end?: string } = {}): { date: string; end: string | undefined } {
  const first = fromOf(span)
  const last = toOf(span)
  const wasDate = isoDate(was.date)
  const wasEnd = isoDate(was.end)
  // The span's own month or day (#103), else the one the note had (#102), else the year.
  const date = isoText(first, span.approx) ?? (wasDate && isoInYear(wasDate, first.year, span.approx)) ?? storeGregorian(first.year, span.approx)
  const endIso = isoText(last, false) ?? (wasEnd ? isoInYear(wasEnd, last.year, false) : null)
  if (!endIso) return { date, end: last.year === first.year ? undefined : storeGregorian(last.year) }
  // The end's month or day is kept, unless in the date's own year it falls on or before a month or day date.
  const keep = last.year > first.year || !isoDate(date) || endIso > date.replace(/^~/, '')
  return { date, end: keep ? endIso : undefined }
}

/** A point as an ISO date (`2027-03`, `~2027-03-15`); null for a year point. */
function isoText(p: DatePoint, approx: boolean): string | null {
  if (p.month === undefined || p.year < 1 || p.year > 9999) return null
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${approx ? '~' : ''}${String(p.year).padStart(4, '0')}-${two(p.month)}${p.day === undefined ? '' : `-${two(p.day)}`}`
}
