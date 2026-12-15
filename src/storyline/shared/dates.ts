/**
 * Partial-date handling for `birthday` / `died` (Requirements/Feature29.md §3).
 *
 * YAML types dates implicitly, and it bites three ways:
 *
 *   birthday: 1984-06-12    → Date   → rewritten as 1984-06-12T00:00:00.000Z
 *   birthday: 1984          → Number → stays 1984
 *   birthday: "1984-06-12"  → String → stays "1984-06-12"   ✅
 *
 * The timestamp form is UTC midnight, so formatting it with *local* getters
 * shifts the day in any negative-offset timezone — `1984-06-12` reads back as
 * June 11 in `America/Los_Angeles`. A birthday that moves when the user travels
 * is unacceptable in a genealogy tool.
 *
 * So: dates are opaque strings everywhere in this app. They are always written
 * quoted, and anything read off disk is coerced back to `YYYY[-MM[-DD]]` using
 * UTC parts. Never construct a Date for display or comparison — zero-padded ISO
 * strings already sort correctly.
 */

/** `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. */
const PARTIAL_ISO = /^\d{4}(-\d{2}(-\d{2})?)?$/

/**
 * Zyx Plot #59: a year with its era, for stories set long ago: `85000 BC`,
 * `1875 AD`, optionally `~` (approximate) in front. Thousands separators are
 * accepted when typed and dropped when stored. Only Gregorian: other calendars
 * are converted to a Gregorian year before they are saved.
 */
const ERA_YEAR = /^(~?)\s*(\d{1,3}(?:,\d{3})+|\d+)\s*(BC|AD|BCE|CE)$/i

/** `~ 85,000 bc` → `~85000 BC`; null when it isn't a year with an era (or is year 0). */
function eraYear(text: string): string | null {
  const m = ERA_YEAR.exec(text.trim())
  if (!m) return null
  const year = Number(m[2].replace(/,/g, ''))
  if (!Number.isInteger(year) || year < 1) return null
  const unit = m[3].toUpperCase()
  const era = unit === 'BCE' ? 'BC' : unit === 'CE' ? 'AD' : unit
  return `${m[1]}${year} ${era}`
}

/**
 * Coerce a frontmatter value into a partial ISO date string.
 *
 * Accepts what YAML may have already mangled it into — a `Date` (from an
 * unquoted full date) or a `number` (from an unquoted bare year) — as well as a
 * plain string. Returns undefined for anything unrecognisable, so a junk value
 * is dropped rather than propagated.
 */
export function toPartialDate(value: unknown): string | undefined {
  if (value == null) return undefined

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return undefined
    // UTC parts, deliberately: the Date came from a YAML date at UTC midnight.
    const y = value.getUTCFullYear().toString().padStart(4, '0')
    const m = (value.getUTCMonth() + 1).toString().padStart(2, '0')
    const d = value.getUTCDate().toString().padStart(2, '0')
    return `${y}-${m}-${d}`
  }

  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0 || value > 9999) return undefined
    return value.toString().padStart(4, '0')
  }

  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return undefined
    if (PARTIAL_ISO.test(trimmed)) return trimmed
    // Zyx Plot #59: `85000 BC`, `~1875 AD`.
    const era = eraYear(trimmed)
    if (era) return era
    // A full ISO timestamp from a previously-mangled write.
    const match = /^(\d{4}-\d{2}-\d{2})T/.exec(trimmed)
    if (match) return match[1]
    return undefined
  }

  return undefined
}

/** True if `value` is already a well-formed partial ISO date, or (Zyx Plot #59) a year with its era: `85000 BC`. */
export function isPartialDate(value: string): boolean {
  return PARTIAL_ISO.test(value.trim()) || eraYear(value) !== null
}

/**
 * Numeric birth year for the timeline family tree (Issue 30), or null when the
 * character can't be pinned to a year. Only well-formed partial dates count —
 * a full date, `YYYY-MM` or a bare `YYYY`; month/day are ignored (people snap to
 * the year line). Free-text / fictional-calendar birthdays yield null, so those
 * characters float freely instead of landing on a wrong year.
 */
export function birthYear(birthday?: string): number | null {
  // Zyx Plot #59: ISO dates only. A BC birthday floats too: at one row per few
  // years, a tree spanning 85,000 BC to today would be far too tall to draw.
  if (!birthday || !PARTIAL_ISO.test(birthday.trim())) return null
  const year = Number(birthday.trim().slice(0, 4))
  return Number.isFinite(year) ? year : null
}

/**
 * Human-readable form for a node label: "1984-06-12" → "12 Jun 1984",
 * "1984-06" → "Jun 1984", "1984" → "1984". String work only — no Date involved.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function formatPartialDate(value?: string): string {
  if (!value) return ''
  // Zyx Plot #59: `85000 BC` → `85,000 BC` (separators on screen only, from 10,000 up).
  const era = eraYear(value)
  if (era) return era.replace(/\d{5,}/, (n) => n.replace(/\B(?=(\d{3})+(?!\d))/g, ','))
  const [y, m, d] = value.split('-')
  if (d) return `${Number(d)} ${MONTHS[Number(m) - 1] ?? m} ${y}`
  if (m) return `${MONTHS[Number(m) - 1] ?? m} ${y}`
  return y
}

/** The "b. 1932 – d. 2001" line under a name. Empty when both are absent. */
export function lifespan(birthday?: string, died?: string): string {
  const b = formatPartialDate(birthday)
  const d = formatPartialDate(died)
  if (b && d) return `${b} – ${d}`
  if (b) return `b. ${b}`
  if (d) return `d. ${d}`
  return ''
}
