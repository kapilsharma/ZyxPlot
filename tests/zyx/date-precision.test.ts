import { describe, expect, it } from 'vitest'
import type { BoardData } from '@shared/ipc'
import type { Board } from '@shared/types'
import { frontmatterToNote } from '@main/data/mappers'
import {
  afterOf,
  atOf,
  cardSpan,
  comparePoints,
  dateWarnings,
  draggedSpan,
  formatSpan,
  fromOf,
  isPointSpan,
  lifeChangeWarning,
  lifeOf,
  precisionOf,
  spanEndExcl,
  spanPatch,
  toOf,
  type DatedCard
} from '../../src/core/dates'
import { columnSpans } from '../../src/core/columnDates'
import { noteDateNotices } from '../../src/core/boardDates'
import { ageAt, calendarLayout } from '../../src/core/calendarLayout'

// #103: dates to the month or day (ZyxPlotDocs "Design - Month and day dates", §1–3, §8).

const span = (date: string, end?: string) => cardSpan({ date, end }, [])!

describe('points and precision', () => {
  it('reads the precision from how a date is written', () => {
    expect(precisionOf(fromOf(span('1875')))).toBe('year')
    expect(precisionOf(fromOf(span('85000 BC')))).toBe('year')
    expect(precisionOf(fromOf(span('2027-03')))).toBe('month')
    expect(precisionOf(fromOf(span('~2027-03-15')))).toBe('day')
  })

  it('a month or day that does not exist counts as its year, as before', () => {
    expect(span('2027-13')).toEqual({ start: 2027, end: 2027, approx: false })
    expect(span('2027-02-30')).toEqual({ start: 2027, end: 2027, approx: false })
  })

  it('a year span is exactly what it was', () => {
    expect(span('1875', '1880')).toEqual({ start: 1875, end: 1880, approx: false })
    expect(spanEndExcl(span('1875', '1880'))).toBe(1881)
    expect(span('1880', '1875')).toEqual({ start: 1880, end: 1880, approx: false })
  })

  it('places months and days inside their year, in whole days', () => {
    expect(atOf({ year: 2027 })).toBe(2027)
    expect(atOf({ year: 2027, month: 1 })).toBe(2027)
    expect(atOf({ year: 2024, month: 7, day: 2 })).toBe(2024.5) // 182 of 366 days
    expect(atOf({ year: 2027, month: 7, day: 2 })).toBeCloseTo(2027 + 182 / 365, 12)
  })

  it('ends at the start of the next year, month or day, across a year end and in a leap year', () => {
    expect(afterOf({ year: 2027 })).toBe(2028)
    expect(afterOf({ year: 2027, month: 12 })).toBe(2028)
    expect(afterOf({ year: 2027, month: 12, day: 31 })).toBe(2028)
    expect(afterOf({ year: 2024, month: 2, day: 28 })).toBe(atOf({ year: 2024, month: 2, day: 29 }))
    expect(afterOf({ year: 2024, month: 2, day: 29 })).toBe(atOf({ year: 2024, month: 3, day: 1 }))
    expect(afterOf({ year: 2027, month: 2, day: 28 })).toBe(atOf({ year: 2027, month: 3, day: 1 }))
    expect(afterOf({ year: 2027, month: 3 })).toBe(atOf({ year: 2027, month: 4 }))
  })

  it('spans and points', () => {
    const s = span('2026-12-15', '2027-01-03')
    expect(s.start).toBeLessThan(2027)
    expect(spanEndExcl(s)).toBe(atOf({ year: 2027, month: 1, day: 4 }))
    expect(isPointSpan(span('2027-03-15'))).toBe(true)
    expect(isPointSpan(span('2027-03'))).toBe(true)
    expect(isPointSpan(span('2027', '2027-06'))).toBe(false)
    expect(isPointSpan(span('1875'))).toBe(true)
    // An end before the date: the date alone, as before.
    expect(toOf(span('2027-03-15', '2027-03-01'))).toEqual({ year: 2027, month: 3, day: 15 })
  })
})

describe('compared at the coarser precision', () => {
  it('compares points', () => {
    expect(comparePoints({ year: 1984 }, { year: 1984, month: 6, day: 12 })).toBe(0)
    expect(comparePoints({ year: 1984, month: 3 }, { year: 1984, month: 6, day: 12 })).toBe(-1)
    expect(comparePoints({ year: 1984, month: 6 }, { year: 1984, month: 6, day: 12 })).toBe(0)
    expect(comparePoints({ year: 1984, month: 6, day: 11 }, { year: 1984, month: 6, day: 12 })).toBe(-1)
    expect(comparePoints({ year: 1985 }, { year: 1984, month: 12, day: 31 })).toBe(1)
  })

  const ana = { name: 'Ana', ...lifeOf({ birthday: '1984-06-12', died: '2050-03' }, []) }
  const card = (title: string, col: number, date: string, end?: string): DatedCard => ({ title, col, span: span(date, end) })

  it('no warning for a card in the year of a full-date birthday or death', () => {
    expect(dateWarnings(card('Born', 0, '1984'), ana, [])).toEqual([])
    expect(dateWarnings(card('Dies', 0, '2050'), ana, [])).toEqual([])
    expect(dateWarnings(card('That June', 0, '1984-06'), ana, [])).toEqual([])
  })

  it('a warning when the finer dates are really outside', () => {
    expect(dateWarnings(card('March', 0, '1984-03'), ana, [])).toEqual(['Dated before Ana was born (1984).'])
    expect(dateWarnings(card('Day before', 0, '1984-06-11'), ana, [])).toEqual(['Dated before Ana was born (1984).'])
    expect(dateWarnings(card('April', 0, '2050-01', '2050-04'), ana, [])).toEqual(['Dated after Ana died (2050).'])
    expect(lifeChangeWarning('Ana', ana, [span('1984'), span('1984-01'), span('2050-04')])).toBe("In Ana's row, 1 card is dated before Ana was born, and 1 card is dated after Ana died.")
  })

  it('column order: a year card is not before a day card in its year', () => {
    const others = [card('Arrival', 1, '2027-03-15')]
    expect(dateWarnings(card('Same year', 2, '2027'), null, others)).toEqual([])
    expect(dateWarnings(card('Earlier', 2, '2027-03-14'), null, others)).toEqual(['Dated before “Arrival”, which is in an earlier column.'])
  })

  it('ages, rounded down at the coarser precision', () => {
    const born = { year: 1984, month: 6, day: 12 }
    expect(ageAt(born, { year: 2002 })).toBe(18)
    expect(ageAt(born, { year: 2002, month: 6, day: 11 })).toBe(17)
    expect(ageAt(born, { year: 2002, month: 6, day: 12 })).toBe(18)
    expect(ageAt(born, { year: 2002, month: 6 })).toBe(18)
    expect(ageAt(born, { year: 2002, month: 5 })).toBe(17)
    expect(ageAt({ year: 1984 }, { year: 2002, month: 1 })).toBe(18)
    expect(ageAt(null, { year: 2002 })).toBeNull()
  })
})

describe('text (#104; more in date-text.test.ts)', () => {
  it('shows the month and day of a span', () => {
    expect(formatSpan(span('2027-03-15'), null)).toBe('15 Mar 2027')
    expect(formatSpan(span('2027-03', '2027-06'), null)).toBe('Mar – Jun 2027')
    expect(formatSpan(span('2026-12-15', '2027-01-03'), null)).toBe('15 Dec 2026 – 3 Jan 2027')
  })
})

describe('column dates (§7)', () => {
  it('a group spans its children to the day', () => {
    const spans = columnSpans(
      [
        { id: 'a', label: 'A', order: 0, parent: 'g', custom: { date: '2027-01-04' } },
        { id: 'b', label: 'B', order: 1, parent: 'g', custom: { date: '2027-03-01', end: '2027-03-15' } }
      ],
      [{ id: 'g', type: 'colgroup', label: 'G', order: 0 }],
      []
    )
    const g = spans.get('g')!
    expect(g.derived).toBe(true)
    expect(fromOf(g.span)).toEqual({ year: 2027, month: 1, day: 4 })
    expect(toOf(g.span)).toEqual({ year: 2027, month: 3, day: 15 })
  })
})

function boardWith(dates: Record<string, { date: string; end?: string }>, birthday?: string): BoardData {
  const ids = Object.keys(dates)
  return {
    board: {
      id: 'b',
      name: 'B',
      cards: ids.map((id, i) => ({ id, noteUid: `u-${id}`, rowId: 'zoey', colStart: `c${i}`, colEnd: `c${i}` })),
      hiddenRows: [],
      hiddenCols: [],
      presets: [],
      members: null,
      rowOrder: [],
      rowGroupOrder: [],
      colOrder: [],
      collapsedRowGroups: [],
      collapsedColGroups: [],
      zoom: 1,
      views: []
    } as Board,
    characters: [{ id: 'zoey', type: 'character', name: 'Zoey', colour: '#0f0', ...(birthday ? { birthday } : {}) }],
    timeline: ids.map((_, i) => ({ id: `c${i}`, label: `C${i}`, order: i, ...(i === 0 ? { custom: { date: '2027-03' } } : {}) })),
    colGroups: [],
    notes: ids.map((id) => ({ id, uid: `u-${id}`, title: id, body: '', ...dates[id] })),
    views: [],
    problems: []
  } as unknown as BoardData
}

describe('on a board', () => {
  it('a card dated the year of its column’s month is not outside it', () => {
    const data = boardWith({ inside: { date: '2027' }, out: { date: '2027-04' } })
    expect(noteDateNotices(data, 'inside', [])).toEqual([])
    const outside = boardWith({ out: { date: '2027-04' } })
    expect(noteDateNotices(outside, 'out', [])).toEqual(["Dated outside its column's dates (“C0”: Mar 2027)."])
  })

  it('the calendar view draws a month or day to its length, and a life from the birth day', () => {
    const data = boardWith({ march: { date: '2027-03' }, day: { date: '2027-03-15' }, year: { date: '2028' } }, '2027-01-01')
    const lay = calendarLayout(data, data.board, [], { ppy: 365, breaks: { mode: 'off' }, fitWidth: 1000, swapped: false })
    const items = new Map(lay.lines.flatMap((l) => l.items).map((i) => [i.cardId, i]))
    expect(items.get('march')!.len).toBeCloseTo(31, 6)
    expect(items.get('day')!.len).toBeCloseTo(1, 6)
    expect(items.get('year')!.len).toBeCloseTo(365, 6)
    expect(items.get('day')!.point).toBe(true)
    const life = lay.lines.find((l) => l.life)!.life!
    expect(life.len).toBeCloseTo(1, 6) // born only: that day
  })
})

describe('dragging keeps the month and day (§6 until #105)', () => {
  it('moves the year of each end', () => {
    const moved = draggedSpan(span('2027-03-15', '2028-01'), 'move', 2030)
    expect(spanPatch(moved)).toEqual({ date: '2030-03-15', end: '2031-01' })
    expect(spanPatch(draggedSpan(span('2027-03', '2029-06'), 'start', 2028))).toEqual({ date: '2028-03', end: '2029-06' })
    expect(spanPatch(draggedSpan(span('2027-03', '2029-06'), 'end', 2030))).toEqual({ date: '2027-03', end: '2030-06' })
  })

  it('a 29 February moved to a year without one becomes the 28th', () => {
    expect(spanPatch(draggedSpan(span('2024-02-29'), 'move', 2027))).toEqual({ date: '2027-02-28', end: undefined })
  })

  it('keeps the year drag of year spans as before', () => {
    expect(draggedSpan(span('1890', '1900'), 'move', 1950)).toEqual({ start: 1950, end: 1960, approx: false })
  })

  it('into BC: only the year can be written', () => {
    expect(spanPatch(draggedSpan(span('2027-03-15'), 'move', -99))).toEqual({ date: '100 BC', end: undefined })
  })
})

describe('time zones', () => {
  it('an unquoted ISO date YAML turned into a Date keeps its day', () => {
    // YAML makes `date: 2027-03-15` a Date at UTC midnight; read in UTC parts, in any zone.
    const note = frontmatterToNote({ title: 'T', date: new Date(Date.UTC(2027, 2, 15)), end: new Date(Date.UTC(2027, 11, 31)) }, 't', '')
    expect(note.date).toBe('2027-03-15')
    expect(note.end).toBe('2027-12-31')
    expect(fromOf(span(note.date!, note.end))).toEqual({ year: 2027, month: 3, day: 15 })
  })
})
