/**
 * Dates on cards and characters (#59). No Obsidian dependency, so it is unit-tested.
 *
 * Every date is stored as a Gregorian year (`85000 BC`, `1875`, `~1875`); the
 * project's other calendars (#58, `calendars.ts`) are only calculated from it.
 * A card's note has `date` and optionally `end`; a character has `birthday`
 * and `died`. Warnings never block: a story may well show someone after their
 * death or before their birth, so the author decides.
 */
import { formatGregorian, formatInCalendar, parseYear, storeGregorian, type Calendar } from './calendars'

/** How a stored date reads. */
export type StoredYear =
  | { kind: 'none' }
  /** A Gregorian year: what Zyx Plot writes. */
  | { kind: 'ok'; astro: number; approx: boolean }
  /** A year in one of the project's other calendars, typed straight into Properties: readable, but should be converted. */
  | { kind: 'calendar'; astro: number; approx: boolean; gregorian: string }
  /** Can't be read. Kept in the note as written. */
  | { kind: 'bad'; text: string; error: string }

/** `1984-06-12` or `1984-06`: an ISO date (YAML turns an unquoted one into a date); only the year counts. */
const ISO_DATE = /^(~?)(\d{4})-\d{2}(?:-\d{2})?$/

/** Read a stored `date`, `end`, `birthday` or `died`. */
export function readStoredYear(text: string | undefined, calendars: readonly Calendar[]): StoredYear {
  if (!text?.trim()) return { kind: 'none' }
  const iso = ISO_DATE.exec(text.trim())
  if (iso && Number(iso[2]) >= 1) return { kind: 'ok', astro: Number(iso[2]), approx: iso[1] === '~' }
  const gregorian = parseYear(text, [])
  if (gregorian.ok) return { kind: 'ok', astro: gregorian.value.astro, approx: gregorian.value.approx }
  const other = parseYear(text, calendars)
  if (other.ok) {
    const { astro, approx } = other.value
    return { kind: 'calendar', astro, approx, gregorian: storeGregorian(astro, approx) }
  }
  return { kind: 'bad', text: text.trim(), error: other.error }
}

/** Where a stored year falls, or null when there is none or it can't be read. */
function astroOf(y: StoredYear): number | null {
  return y.kind === 'ok' || y.kind === 'calendar' ? y.astro : null
}

/** A card's dates as a span (start ≤ end; a single date is a span of one year), or null without a readable `date`. */
export interface Span {
  start: number
  end: number
  approx: boolean
}

export function cardSpan(note: { date?: string; end?: string }, calendars: readonly Calendar[]): Span | null {
  const date = readStoredYear(note.date, calendars)
  const start = astroOf(date)
  if (start === null) return null
  const endYear = readStoredYear(note.end, calendars)
  const end = astroOf(endYear) ?? start
  const approx = (date.kind === 'ok' || date.kind === 'calendar') && date.approx
  return { start, end: Math.max(start, end), approx }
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
  const read = (text: string, label: string): { astro: number; stored: string } | string => {
    const r = parseYear(text, calendars)
    if (!r.ok) return `${label}: ${r.error}`
    if (r.value.rounded) notes.push(`${label} fell between two Earth years and was rounded to ${formatGregorian(r.value.astro)}.`)
    return { astro: r.value.astro, stored: storeGregorian(r.value.astro, r.value.approx) }
  }
  if (!dateText.trim() && !endText.trim()) return { ok: true, date: undefined, end: undefined, notes }
  if (!dateText.trim()) return { ok: false, error: 'An end needs a date to start from.' }
  const date = read(dateText, 'Date')
  if (typeof date === 'string') return { ok: false, error: date }
  if (!endText.trim()) return { ok: true, date: date.stored, end: undefined, notes }
  const end = read(endText, 'End')
  if (typeof end === 'string') return { ok: false, error: end }
  if (end.astro < date.astro) return { ok: false, error: 'The end is before the date.' }
  return { ok: true, date: date.stored, end: end.astro === date.astro ? undefined : end.stored, notes }
}

// ── Showing dates ─────────────────────────────────────────────────────────────

/** The id that stands for Gregorian in a list of calendars to show. */
export const GREGORIAN = 'Gregorian'

/** A span in one calendar (`null` = Gregorian): `85,000 BC`, `14,583 – 14,595.5 VC`, or null when it falls before that calendar. */
export function formatSpan(span: Span, calendar: Calendar | null): string | null {
  const one = (astro: number, approx: boolean): string | null => (calendar ? formatInCalendar(astro, calendar, approx) : formatGregorian(astro, approx))
  const start = one(span.start, span.approx)
  if (span.end === span.start) return start
  const end = one(span.end, false)
  if (!start && !end) return null
  if (!start) return `… – ${end}`
  if (!end) return start
  // `14,583 VC – 14,595.5 VC` → `14,583 – 14,595.5 VC`.
  const unit = calendar ? ` ${calendar.short}` : ''
  return unit && start.endsWith(unit) && end.endsWith(unit) ? `${start.slice(0, -unit.length)} – ${end}` : `${start} – ${end}`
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

/** A character's life as astronomical years, from `birthday` / `died` (ISO or BC). */
export function lifeOf(c: { birthday?: string; died?: string }, calendars: readonly Calendar[]): { born: number | null; died: number | null } {
  return { born: astroOf(readStoredYear(c.birthday, calendars)), died: astroOf(readStoredYear(c.died, calendars)) }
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
export function dateWarnings(card: DatedCard, person: { name: string; born: number | null; died: number | null } | null, others: readonly DatedCard[]): string[] {
  const out: string[] = []
  if (person?.born != null && card.span.start < person.born) out.push(`Dated before ${person.name} was born (${formatGregorian(person.born)}).`)
  if (person?.died != null && card.span.end > person.died) out.push(`Dated after ${person.name} died (${formatGregorian(person.died)}).`)
  const earlier = others.find((o) => o.col < card.col && o.span.start > card.span.start)
  if (earlier) out.push(`Dated before “${earlier.title}”, which is in an earlier column.`)
  const later = others.find((o) => o.col > card.col && o.span.start < card.span.start)
  if (later) out.push(`Dated after “${later.title}”, which is in a later column.`)
  return out
}

/** A notice when a character's new `birthday` / `died` leaves cards in their row outside their life, or null. */
export function lifeChangeWarning(name: string, life: { born: number | null; died: number | null }, cards: readonly Span[]): string | null {
  const before = life.born === null ? 0 : cards.filter((s) => s.start < life.born!).length
  const after = life.died === null ? 0 : cards.filter((s) => s.end > life.died!).length
  const parts: string[] = []
  if (before) parts.push(`${before} ${before === 1 ? 'card is' : 'cards are'} dated before ${name} was born`)
  if (after) parts.push(`${after} ${after === 1 ? 'card is' : 'cards are'} dated after ${name} died`)
  return parts.length ? `In ${name}'s row, ${parts.join(', and ')}.` : null
}

// ── Dragging on the calendar view (#61) ─────────────────────────────────────

/** What is being dragged: the whole card, or one end of a span. */
export type DragMode = 'move' | 'start' | 'end'

/** The span after a drag puts the dragged edge (or, moving, the start) at `year`. Never inside out. */
export function draggedSpan(span: Span, mode: DragMode, year: number): Span {
  if (mode === 'move') return { start: year, end: year + (span.end - span.start), approx: span.approx }
  if (mode === 'start') return { start: Math.min(year, span.end), end: span.end, approx: span.approx }
  return { start: span.start, end: Math.max(year, span.start), approx: span.approx }
}

/** The note's new `date` / `end` for a span: Gregorian, `~` kept, no `end` for a single year. */
export function spanPatch(span: Span): { date: string; end: string | undefined } {
  return { date: storeGregorian(span.start, span.approx), end: span.end === span.start ? undefined : storeGregorian(span.end) }
}
