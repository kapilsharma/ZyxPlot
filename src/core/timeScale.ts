/**
 * The calendar view's time axis (#60). No Obsidian dependency, so it is unit-tested.
 *
 * Years are astronomical (1 BC = 0, see `calendars.ts`). A span of years
 * `[start, end]` covers whole years, so it is drawn from `x(start)` to
 * `x(end + 1)`. Long empty stretches can be folded into a short break mark
 * ("axis breaks"), so events far apart in time stay readable: a world spanning
 * 376,640 BC to today would otherwise be almost all empty space.
 */
import { formatGregorian, formatInCalendar, startAstro, type Calendar } from './calendars'
import { atOf, formatPoint } from './dates'

/**
 * Whole years, both ends included; or, with `endExcl` (#103), from `start` up
 * to `endExcl` for an item known to the month or day.
 */
export interface Interval {
  start: number
  end: number
  endExcl?: number
}

/** Where an interval stops: `endExcl`, or the start of the year after `end`. */
const stopOf = (i: Interval): number => i.endExcl ?? i.end + 1

/** How empty stretches are folded. */
export type Breaks = { mode: 'auto'; pct: number } | { mode: 'off' } | { mode: 'manual'; ranges: Interval[] }

/** The default: fold any empty stretch longer than 10% of the whole span (#60). */
export const DEFAULT_BREAKS: Breaks = { mode: 'auto', pct: 10 }

/** How wide a folded stretch is drawn, in px. */
export const BREAK_PX = 32

/** A piece of the axis: years `[from, to)` drawn from `x`, either to scale or folded. */
export interface Piece {
  from: number
  to: number
  x: number
  folded: boolean
}

export interface TimeScale {
  pieces: Piece[]
  /** Pixels per year in the pieces drawn to scale. */
  ppy: number
  width: number
  /**
   * #105: the board has a card dated to the month or day, so the axis pads and
   * folds in days, and the ruler, drags and clicks go down to months and days.
   * Never set for a board of year dates: that stays exactly as it was.
   */
  fine?: boolean
  /** Where a (possibly fractional) year falls, in px from the axis start. */
  x(year: number): number
  /** The year at a position, the inverse of `x` (inside a fold: spread over the fold). */
  yearAt(x: number): number
}

/** One day, in years: the least room kept on a `fine` axis. */
const DAY = 1 / 366

/** The years shown: every item, with a little room on each side. Null when there is nothing. */
export function domainOf(items: readonly Interval[], fine = false): { from: number; to: number } | null {
  if (items.length === 0) return null
  const lo = Math.min(...items.map((i) => i.start))
  const hi = Math.max(...items.map(stopOf))
  // At least a year of room, in whole years; a fine axis (#105) needs only a day.
  const pad = fine ? Math.max(DAY, (hi - lo) * 0.02) : Math.max(1, Math.round((hi - lo) * 0.02))
  return { from: lo - pad, to: hi + pad }
}

/** Items merged into the stretches of time that hold something, `[from, to)`, in order. */
function occupied(items: readonly Interval[]): { from: number; to: number }[] {
  const sorted = [...items].map((i) => ({ from: i.start, to: stopOf(i) })).sort((a, b) => a.from - b.from)
  const out: { from: number; to: number }[] = []
  for (const s of sorted) {
    const last = out.at(-1)
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to)
    else out.push({ ...s })
  }
  return out
}

/** The stretches to fold, `[from, to)`, in order and not overlapping, inside the domain. */
export function foldsFor(items: readonly Interval[], breaks: Breaks, fine = false): { from: number; to: number }[] {
  const domain = domainOf(items, fine)
  if (!domain || breaks.mode === 'off') return []
  const span = domain.to - domain.from
  if (breaks.mode === 'manual') {
    const ranges = breaks.ranges
      .map((r) => ({ from: Math.max(domain.from, Math.min(r.start, r.end)), to: Math.min(domain.to, Math.max(r.start, r.end) + 1) }))
      .filter((r) => r.to > r.from)
      .sort((a, b) => a.from - b.from)
    const out: { from: number; to: number }[] = []
    for (const r of ranges) {
      const last = out.at(-1)
      if (last && r.from <= last.to) last.to = Math.max(last.to, r.to)
      else out.push(r)
    }
    return out
  }
  // Auto: a gap between two busy stretches longer than pct% of the span, with a
  // margin kept on each side so the events next to it don't touch the break.
  const busy = occupied(items)
  const margin = fine ? Math.max(DAY, span * 0.01) : Math.max(1, Math.round(span * 0.01))
  const out: { from: number; to: number }[] = []
  for (let i = 1; i < busy.length; i++) {
    const gap = { from: busy[i - 1].to, to: busy[i].from }
    if (gap.to - gap.from <= (span * breaks.pct) / 100) continue
    const fold = { from: gap.from + margin, to: gap.to - margin }
    if (fold.to > fold.from) out.push(fold)
  }
  return out
}

/** The axis for `items` at `ppy` pixels per year. Null when there is nothing to draw. */
export function buildScale(items: readonly Interval[], ppy: number, breaks: Breaks, breakPx = BREAK_PX, fine = false): TimeScale | null {
  const domain = domainOf(items, fine)
  if (!domain) return null
  const pieces: Piece[] = []
  let x = 0
  let at = domain.from
  for (const f of foldsFor(items, breaks, fine)) {
    if (f.from > at) {
      pieces.push({ from: at, to: f.from, x, folded: false })
      x += (f.from - at) * ppy
    }
    pieces.push({ from: f.from, to: f.to, x, folded: true })
    x += breakPx
    at = f.to
  }
  if (domain.to > at) {
    pieces.push({ from: at, to: domain.to, x, folded: false })
    x += (domain.to - at) * ppy
  }
  const width = x
  const sizeOf = (p: Piece): number => (p.folded ? breakPx : (p.to - p.from) * ppy)
  return {
    pieces,
    ppy,
    width,
    ...(fine ? { fine } : {}),
    x(year) {
      if (year <= pieces[0].from) return (year - pieces[0].from) * ppy
      for (const p of pieces) {
        if (year < p.to) return p.x + ((year - p.from) / (p.to - p.from)) * sizeOf(p)
      }
      const last = pieces[pieces.length - 1]
      return width + (year - last.to) * ppy
    },
    yearAt(px) {
      for (const p of pieces) {
        if (px < p.x + sizeOf(p)) return p.from + ((px - p.x) / sizeOf(p)) * (p.to - p.from)
      }
      const last = pieces[pieces.length - 1]
      return last.to + (px - width) / ppy
    }
  }
}

/** Pixels per year that make `items` fill `widthPx` (folds keep their fixed width). */
export function fitPpy(items: readonly Interval[], breaks: Breaks, widthPx: number, breakPx = BREAK_PX, fine = false): number {
  const domain = domainOf(items, fine)
  if (!domain) return 1
  const folds = foldsFor(items, breaks, fine)
  const folded = folds.reduce((n, f) => n + (f.to - f.from), 0)
  const years = domain.to - domain.from - folded
  const room = Math.max(50, widthPx - folds.length * breakPx)
  return years > 0 ? room / years : 1
}

// ── Rulers ────────────────────────────────────────────────────────────────────

export interface Tick {
  x: number
  label: string
}

/** Round steps for ruler ticks, in a calendar's own years. */
const NICE = [1, 2, 5]

/** The smallest round step of at least `min`, and never finer than one Earth year. */
export function niceStep(min: number, yearLength: number): number {
  const floor = yearLength > 1 ? 1 / yearLength : 1
  const target = Math.max(min, floor)
  let p = 10 ** Math.floor(Math.log10(target))
  for (;;) {
    for (const n of NICE) if (n * p >= target - 1e-9) return Math.max(n * p, floor)
    p *= 10
  }
}

/** Gregorian year number as written (no year 0): astronomical 0 = 1 BC = −1. */
const toHistorical = (astro: number): number => (astro >= 1 ? astro : astro - 1)
const fromHistorical = (h: number): number => (h >= 1 ? h : h + 1)

/**
 * Ticks for one ruler: Gregorian (`calendar` null) or one of the project's
 * calendars, at round numbers at least `minPx` apart. Only in the pieces drawn
 * to scale; a calendar has no ticks before its year 1.
 */
export function rulerTicks(scale: TimeScale, calendar: Calendar | null, minPx = 90): Tick[] {
  // #105: zoomed in past a year apart, a fine Gregorian ruler counts months or days.
  if (calendar === null && scale.fine && minPx / scale.ppy < 1) {
    const fine = fineTicks(scale, minPx)
    if (fine) return fine
  }
  const length = calendar?.yearLength ?? 1
  const step = niceStep(minPx / (scale.ppy * length), length)
  const ticks: Tick[] = []
  let lastX = -Infinity
  for (const p of scale.pieces) {
    if (p.folded) continue
    if (calendar === null) {
      const h0 = toHistorical(p.from)
      const h1 = toHistorical(p.to)
      for (let h = Math.ceil(h0 / step) * step; h < h1; h += step) {
        if (h === 0) continue
        const astro = fromHistorical(h)
        if (astro < p.from || astro >= p.to) continue
        const x = scale.x(astro)
        if (x - lastX < minPx * 0.6) continue
        ticks.push({ x, label: formatGregorian(astro) })
        lastX = x
      }
      continue
    }
    const start = startAstro(calendar)
    if (start === null) return []
    const v0 = 1 + (p.from - start) / length
    const v1 = 1 + (p.to - start) / length
    for (let k = Math.ceil(Math.max(v0, 1) / step); k * step < v1; k++) {
      const v = Math.round(k * step * 1e6) / 1e6
      if (v < 1) continue
      const astro = start + (v - 1) * length
      const x = scale.x(astro)
      if (x - lastX < minPx * 0.6) continue
      const text = formatInCalendar(Math.round(astro), calendar) ?? ''
      ticks.push({ x, label: text.replace(new RegExp(`\\s*${calendar.short}$`), '') })
      lastX = x
    }
  }
  return ticks
}

/** Days in each month of a year (the ruler works in whole days, as `dates.ts` does). */
function monthDays(year: number): number[] {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
}

/**
 * Month or day ticks (#105): months every 1, 2, 3 or 6 (`Mar 2027`), or days
 * every 1, 2, 5 or 10, restarting at each month, whose first is named
 * (`Mar 2027`, then `6`, `11`…). Null when even 6 months are too close:
 * then the year ruler is used. Years 1–9999 only, as ISO dates.
 */
function fineTicks(scale: TimeScale, minPx: number): Tick[] | null {
  const need = minPx / scale.ppy
  const dayStep = [1, 2, 5, 10].find((d) => d / 365.25 >= need)
  const monthStep = dayStep ? undefined : [1, 2, 3, 6].find((m) => m / 12 >= need)
  if (!dayStep && !monthStep) return null
  const ticks: Tick[] = []
  let lastX = -Infinity
  const push = (astro: number, label: string): void => {
    const x = scale.x(astro)
    if (x - lastX < minPx * 0.6) return
    ticks.push({ x, label })
    lastX = x
  }
  for (const p of scale.pieces) {
    if (p.folded) continue
    for (let year = Math.max(1, Math.floor(p.from)); year <= Math.min(9999, Math.ceil(p.to)); year++) {
      const days = monthDays(year)
      for (let month = 1; month <= 12; month += monthStep ?? 1) {
        if (monthStep) {
          const at = atOf({ year, month })
          if (at >= p.from && at < p.to) push(at, formatPoint({ year, month }))
          continue
        }
        for (let day = 1; day <= days[month - 1] - dayStep! + 1; day += dayStep!) {
          const at = atOf({ year, month, day })
          if (at >= p.from && at < p.to) push(at, day === 1 ? formatPoint({ year, month }) : String(day))
        }
      }
    }
  }
  return ticks
}

/** What a fold hides, for its label: `≈ 290,000 years`, or under a year (#105) `≈ 3 months`, `≈ 12 days`. */
export function foldLabel(p: Piece): string {
  const length = p.to - p.from
  if (Math.round(length) < 1) {
    const months = Math.round(length * 12)
    if (months >= 1) return `≈ ${months} ${months === 1 ? 'month' : 'months'}`
    const days = Math.max(1, Math.round(length * 365.25))
    return `≈ ${days} ${days === 1 ? 'day' : 'days'}`
  }
  const years = Math.round(p.to - p.from)
  const shown = years >= 10000 ? years.toLocaleString('en-US') : String(years)
  return `≈ ${shown} years`
}

// ── Lanes ─────────────────────────────────────────────────────────────────────

/**
 * Stack items that would overlap into lanes, first fit, in the order given
 * (sort by start first). `gap` keeps a little room between neighbours.
 */
export function packLanes(items: readonly { x0: number; x1: number }[], gap = 6): number[] {
  const ends: number[] = []
  return items.map((it) => {
    let lane = ends.findIndex((end) => end + gap <= it.x0)
    if (lane < 0) {
      lane = ends.length
      ends.push(it.x1)
    } else ends[lane] = it.x1
    return lane
  })
}

// ── Snapping (#61) ───────────────────────────────────────────────────────────

/** Round steps a dragged date snaps to, in Earth years. */
const SNAP_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000]

/**
 * The step a drag snaps to at `ppy` pixels per year: whole years when zoomed
 * in, round numbers (10, 100, 1,000 years…) when zoomed out, so one step is at
 * least `minPx` on screen.
 */
export function snapStep(ppy: number, minPx = 8): number {
  return SNAP_STEPS.find((s) => s * ppy >= minPx) ?? SNAP_STEPS[SNAP_STEPS.length - 1]
}

/**
 * The finest unit a drag or click snaps to on a fine axis (#105): a day when a
 * day is at least `minPx` wide, else a month, else null (whole years).
 */
export function fineUnit(scale: TimeScale, minPx = 8): 'day' | 'month' | null {
  if (!scale.fine) return null
  if (scale.ppy / 365.25 >= minPx) return 'day'
  if (scale.ppy / 12 >= minPx) return 'month'
  return null
}

/**
 * A year rounded to a multiple of `step` as people count years (no year 0), so
 * BC dates snap to round BC years: 84,997 BC → 85,000 BC at a step of 1,000.
 */
export function snapYear(astro: number, step: number): number {
  const h = toHistorical(Math.round(astro))
  if (step <= 1) return Math.round(astro)
  let snapped = Math.round(h / step) * step
  if (snapped === 0) snapped = h < 0 ? -step : step
  return fromHistorical(snapped)
}
