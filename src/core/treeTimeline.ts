/**
 * Dates on the family tree (#181). No Obsidian dependency, so it is unit-tested.
 *
 * A birthday is stored as a Gregorian year (#59), whatever calendar it was typed
 * in, so the calendar it was typed in is not known. The tree shows a year in the
 * first of the project's calendars where it is a **whole year** (`210400 BC` is
 * exactly `8313 VC`), and in Gregorian otherwise. A Gregorian year typed by hand
 * is a whole year of a 20-year calendar only once in 20, and even then the date
 * shown is right. On a timeline tree the left ruler's calendar is used instead (#183).
 *
 * A timeline tree places people by their real year, BC and calendar years
 * included. Long empty stretches between them are folded, as in the calendar
 * view (#60), so a family 200,000 years from its nearest relative stays on one
 * screen. The axis is a {@link TimeScale}, so the calendar view's ruler ticks
 * work on it unchanged.
 */
import { formatGregorian, formatInCalendar, toCalendar, type Calendar } from './calendars'
import { GREGORIAN, formatPoint, lifeOf, readStoredYear } from './dates'
import type { Piece, TimeScale } from './timeScale'

/** The calendar a year is shown in: the first where it is a whole year, or null for Gregorian. */
export function wholeYearCalendar(astro: number, calendars: readonly Calendar[]): Calendar | null {
  for (const c of calendars) {
    const v = toCalendar(astro, c)
    if (v !== null && Number.isInteger(v)) return c
  }
  return null
}

/** One stored life date for the screen, and the calendar it is shown in (null = Gregorian). */
export interface LifeDateLabel {
  text: string
  calendar: Calendar | null
}

/**
 * A stored `birthday` / `died` for the tree: `8313 VC`, `85,000 BC`, `12 Jun 1984`. Null when there is none.
 * `ruler` (#183) is a timeline tree's left ruler: every year is then shown in that
 * calendar (null = Gregorian), or in Gregorian when it falls before the calendar's year 1.
 */
export function lifeDateLabel(stored: string | undefined, calendars: readonly Calendar[], ruler?: Calendar | null): LifeDateLabel | null {
  const y = readStoredYear(stored, calendars)
  if (y.kind === 'none') return null
  if (y.kind === 'bad') return { text: y.text, calendar: null }
  if (ruler) {
    const text = formatInCalendar(y.astro, ruler, y.approx)
    if (text) return { text, calendar: ruler }
  }
  // A date to the month or day is an ISO date: Gregorian, as written.
  const point = lifeOf({ birthday: stored }, calendars).born
  if (point && point.month !== undefined) return { text: formatPoint(point, y.approx), calendar: null }
  const calendar = ruler === undefined ? wholeYearCalendar(y.astro, calendars) : null
  const text = calendar ? formatInCalendar(y.astro, calendar, y.approx) : null
  return { text: text ?? formatGregorian(y.astro, y.approx), calendar: text ? calendar : null }
}

/** The "b. 8313 VC – d. 8390 VC" line under a name. Empty when both are absent. */
export function lifeLabel(birthday: string | undefined, died: string | undefined, calendars: readonly Calendar[], ruler?: Calendar | null): string {
  const b = lifeDateLabel(birthday, calendars, ruler)?.text
  const d = lifeDateLabel(died, calendars, ruler)?.text
  if (b && d) return `${b} – ${d}`
  if (b) return `b. ${b}`
  if (d) return `d. ${d}`
  return ''
}

/** Where a person sits on a timeline tree: their birth year (astronomical), or null when it can't be read. */
export function treeYear(birthday: string | undefined, calendars: readonly Calendar[]): number | null {
  const y = readStoredYear(birthday, calendars)
  return y.kind === 'ok' || y.kind === 'calendar' ? y.astro : null
}

/** The calendars picked for a timeline tree's two rulers, by name (`Gregorian` for Gregorian). Absent = the default. */
export interface RulerChoice {
  left?: string
  right?: string
}

/**
 * The calendar each ruler counts in (#183); null = Gregorian. By default the
 * left one is the project's first calendar and the right one its second, or
 * Gregorian when there is no such calendar. A picked calendar that has since
 * been deleted or renamed falls back to the default.
 */
export function treeRulers(choice: RulerChoice | undefined, calendars: readonly Calendar[]): { left: Calendar | null; right: Calendar | null } {
  const pick = (name: string | undefined, byDefault: Calendar | null): Calendar | null => {
    if (name === GREGORIAN) return null
    return calendars.find((c) => c.name === name) ?? byDefault
  }
  return { left: pick(choice?.left, calendars[0] ?? null), right: pick(choice?.right, calendars[1] ?? null) }
}

/** A timeline tree's axis: years down the page, `y(minYear) = 0`. */
export interface TreeAxis {
  minYear: number
  maxYear: number
  /** World px per year, where drawn to scale. */
  pxPerYear: number
  /** World y for a year. */
  yForYear(year: number): number
  /** The same axis as a calendar-view scale (its `x` is the tree's y), for ruler ticks and folds. */
  scale: TimeScale
}

/** Empty rows kept above the first birth and below the last. */
const PAD_ROWS = 2
/** A gap longer than this many rows is folded: 600 years at the default 20 a row, so a long-lived family keeps its true spacing. */
const FOLD_ROWS = 30
/** Rows kept on each side of a fold, so the people next to it don't touch it. */
const MARGIN_ROWS = 1
/** How tall a fold is drawn, in rows. */
const FOLD_HEIGHT_ROWS = 0.75

/**
 * The axis for people born in `years` (astronomical), at `pxPerYear`, where one
 * row is `rowPx` tall. Null when nobody has a year.
 */
export function treeAxis(years: readonly number[], pxPerYear: number, rowPx: number): TreeAxis | null {
  const sorted = [...new Set(years)].sort((a, b) => a - b)
  if (sorted.length === 0 || !(pxPerYear > 0)) return null
  const yearsPerRow = rowPx / pxPerYear
  const pad = PAD_ROWS * yearsPerRow
  const margin = MARGIN_ROWS * yearsPerRow
  const foldPx = FOLD_HEIGHT_ROWS * rowPx
  const minYear = sorted[0]
  const maxYear = sorted[sorted.length - 1]

  // Pieces from `minYear - pad` to `maxYear + pad`, folding long gaps.
  const pieces: Piece[] = []
  let at = minYear - pad
  let y = -pad * pxPerYear
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i] - sorted[i - 1]
    if (gap * pxPerYear <= FOLD_ROWS * rowPx) continue
    const from = sorted[i - 1] + margin
    const to = sorted[i] - margin
    pieces.push({ from: at, to: from, x: y, folded: false })
    y += (from - at) * pxPerYear
    pieces.push({ from, to, x: y, folded: true })
    y += foldPx
    at = to
  }
  pieces.push({ from: at, to: maxYear + pad, x: y, folded: false })
  const end = y + (maxYear + pad - at) * pxPerYear

  const size = (p: Piece): number => (p.folded ? foldPx : (p.to - p.from) * pxPerYear)
  const first = pieces[0]
  const last = pieces[pieces.length - 1]
  const scale: TimeScale = {
    pieces,
    ppy: pxPerYear,
    width: end - first.x,
    x(year) {
      if (year < first.from) return first.x + (year - first.from) * pxPerYear
      for (const p of pieces) if (year < p.to) return p.x + ((year - p.from) / (p.to - p.from)) * size(p)
      return end + (year - last.to) * pxPerYear
    },
    yearAt(px) {
      if (px < first.x) return first.from + (px - first.x) / pxPerYear
      for (const p of pieces) if (px < p.x + size(p)) return p.from + ((px - p.x) / size(p)) * (p.to - p.from)
      return last.to + (px - end) / pxPerYear
    }
  }
  return { minYear, maxYear, pxPerYear, yForYear: (year) => scale.x(year), scale }
}
