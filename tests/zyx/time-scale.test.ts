import { describe, expect, it } from 'vitest'
import type { Calendar } from '../../src/core/calendars'
import { BREAK_PX, buildScale, domainOf, fitPpy, foldLabel, foldsFor, niceStep, packLanes, rulerTicks, type Interval } from '../../src/core/timeScale'

const VC: Calendar = { name: 'Visok', short: 'VC', start: '376640 BC', yearLength: 20 }
const year = (n: number, bc = false): number => (bc ? 1 - n : n)

describe('the time axis (#60)', () => {
  it('covers every item with a little room on each side', () => {
    expect(domainOf([])).toBeNull()
    expect(domainOf([{ start: 0, end: 99 }])).toEqual({ from: -2, to: 102 })
  })

  it('draws to scale with breaks off', () => {
    const s = buildScale([{ start: 0, end: 99 }], 2, { mode: 'off' })!
    expect(s.pieces).toEqual([{ from: -2, to: 102, x: 0, folded: false }])
    expect(s.width).toBe(208)
    expect(s.x(0)).toBe(4)
    expect(s.x(100)).toBe(204)
    expect(s.yearAt(s.x(42))).toBeCloseTo(42)
  })

  // The Zoey Nyxx timeline: an event at 376,640 BC, then everything after 85,000 BC.
  const zoey: Interval[] = [
    { start: year(376640, true), end: year(376640, true) },
    { start: year(85000, true), end: year(84750, true) },
    { start: year(72157, true), end: year(72157, true) },
    { start: 2024, end: 2024 }
  ]

  it('folds empty stretches longer than 10% of the span', () => {
    const folds = foldsFor(zoey, { mode: 'auto', pct: 10 })
    // 376,640 BC → 85,000 BC is 77% of the span: folded. 85,000 → 72,157 BC is
    // 3%: kept. 72,157 BC → 2024 is 19%: folded.
    expect(folds).toHaveLength(2)
    expect(folds[0].from).toBeGreaterThan(year(376640, true))
    expect(folds[0].to).toBeLessThan(year(85000, true))
    expect(folds[1].from).toBeGreaterThan(year(72157, true))
    expect(folds[1].to).toBeLessThan(2024)
  })

  it('keeps every item in order across folds, and each fold at a fixed width', () => {
    const s = buildScale(zoey, 0.05, { mode: 'auto', pct: 10 })!
    const xs = zoey.map((i) => s.x(i.start))
    expect([...xs].sort((a, b) => a - b)).toEqual(xs)
    const folded = s.pieces.filter((p) => p.folded)
    expect(folded).toHaveLength(2)
    for (const p of folded) expect((s.pieces[s.pieces.indexOf(p) + 1]?.x ?? s.width) - p.x).toBe(BREAK_PX)
    // Folding makes the axis far shorter than drawing it all to scale.
    expect(s.width).toBeLessThan(buildScale(zoey, 0.05, { mode: 'off' })!.width / 3)
    expect(foldLabel(folded[0])).toMatch(/^≈ \d{3},\d{3} years$/)
  })

  it('folds only what the author asks for, in manual mode', () => {
    const folds = foldsFor(zoey, { mode: 'manual', ranges: [{ start: year(300000, true), end: year(100000, true) }] })
    expect(folds).toEqual([{ from: year(300000, true), to: year(100000, true) + 1 }])
    expect(foldsFor(zoey, { mode: 'off' })).toEqual([])
  })

  it('fits the axis to a width', () => {
    const breaks = { mode: 'auto', pct: 10 } as const
    const ppy = fitPpy(zoey, breaks, 1200)
    expect(buildScale(zoey, ppy, breaks)!.width).toBeCloseTo(1200, 0)
  })
})

describe('rulers', () => {
  it('picks round steps, never finer than one Earth year', () => {
    expect(niceStep(3.2, 1)).toBe(5)
    expect(niceStep(0.3, 1)).toBe(1)
    expect(niceStep(140, 1)).toBe(200)
    expect(niceStep(0.01, 20)).toBe(0.05)
    expect(niceStep(0.3, 20)).toBe(0.5)
  })

  it('labels Gregorian ticks at round years, BC included, with no year 0', () => {
    const s = buildScale([{ start: year(30, true), end: 30 }], 10, { mode: 'off' })!
    const ticks = rulerTicks(s, null, 90)
    expect(ticks.map((t) => t.label)).toEqual(['30 BC', '20 BC', '10 BC', '10', '20', '30'])
    // In order, and at least most of the minimum apart.
    expect(ticks.every((t, i) => i === 0 || t.x > ticks[i - 1].x)).toBe(true)
  })

  it('labels a calendar ruler in its own years, starting at its year 1', () => {
    // 376,700 BC to 376,000 BC: Visok starts at 376,640 BC.
    const s = buildScale([{ start: year(376700, true), end: year(376000, true) }], 1, { mode: 'off' })!
    // 90 px at 20 px per Visok year: a tick every 5 Visok years, nothing before year 1.
    const ticks = rulerTicks(s, VC, 90)
    expect(ticks.slice(0, 3).map((t) => t.label)).toEqual(['5', '10', '15'])
    expect(ticks.every((t) => Number(t.label) % 5 === 0)).toBe(true)
    expect(ticks[0].x).toBeCloseTo(s.x(year(376640, true) + 4 * 20))
  })
})

describe('lanes', () => {
  it('stacks overlapping items, first fit', () => {
    expect(packLanes([{ x0: 0, x1: 100 }, { x0: 50, x1: 120 }, { x0: 110, x1: 200 }, { x0: 130, x1: 140 }])).toEqual([0, 1, 0, 1])
  })
})
