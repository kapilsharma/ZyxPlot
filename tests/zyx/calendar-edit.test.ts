import { describe, expect, it } from 'vitest'
import type { BoardData } from '@shared/ipc'
import { snapStep, snapYear } from '../../src/core/timeScale'
import { draggedSpan, spanPatch } from '../../src/core/dates'
import { noteDateNotices, suggestColumn } from '../../src/core/boardDates'

const bc = (n: number): number => 1 - n

describe('snapping a dragged date (#61)', () => {
  it('snaps to whole years zoomed in, round numbers zoomed out', () => {
    expect(snapStep(20)).toBe(1)
    expect(snapStep(1)).toBe(10)
    expect(snapStep(0.01)).toBe(1000)
    expect(snapStep(1e-7)).toBe(100000)
  })

  it('rounds as people count years: BC to round BC years, never to year 0', () => {
    expect(snapYear(1893.4, 1)).toBe(1893)
    expect(snapYear(1893, 10)).toBe(1890)
    expect(snapYear(bc(84997), 1000)).toBe(bc(85000))
    expect(snapYear(bc(84997), 1)).toBe(bc(84997))
    // Around the turn of the era: 1 BC → 1 AD, there is no year 0.
    expect(snapYear(bc(3), 10)).toBe(bc(10))
    expect(snapYear(3, 10)).toBe(10)
  })
})

describe('dragging a card (#61)', () => {
  const span = { start: 1890, end: 1900, approx: true }

  it('moves the whole span, keeping its length and its ~', () => {
    expect(draggedSpan(span, 'move', 1950)).toEqual({ start: 1950, end: 1960, approx: true })
  })

  it('moves one end, never past the other', () => {
    expect(draggedSpan(span, 'start', 1880)).toEqual({ start: 1880, end: 1900, approx: true })
    expect(draggedSpan(span, 'start', 1950)).toEqual({ start: 1900, end: 1900, approx: true })
    expect(draggedSpan(span, 'end', 1850)).toEqual({ start: 1890, end: 1890, approx: true })
  })

  it('saves Gregorian years, `~` kept, no end for a single year', () => {
    expect(spanPatch({ start: bc(85000), end: bc(84750), approx: true })).toEqual({ date: '~85000 BC', end: '84750 BC' })
    expect(spanPatch({ start: 1893, end: 1893, approx: false })).toEqual({ date: '1893', end: undefined })
  })
})

describe('where a card made on the calendar goes (#61)', () => {
  const data = (dates: Record<string, string>) =>
    ({
      board: { id: 'b', name: 'B', cards: Object.keys(dates).map((id, i) => ({ id, noteUid: `u-${id}`, rowId: 'r', colStart: `ch${i + 1}`, colEnd: `ch${i + 1}` })) },
      characters: [{ id: 'r', type: 'character', name: 'R', colour: '#000' }],
      timeline: [1, 2, 3].map((i) => ({ id: `ch${i}`, label: `ch${i}`, order: i })),
      colGroups: [],
      notes: Object.entries(dates).map(([id, date]) => ({ id, uid: `u-${id}`, title: id, body: '', date })),
      views: []
    }) as unknown as BoardData

  it('suggests the column of the dated card nearest in time', () => {
    const d = data({ a: '1800', b: '1900', c: '2000' })
    expect(suggestColumn(d, 1890, [])).toBe('ch2')
    expect(suggestColumn(d, 2100, [])).toBe('ch3')
  })

  it('falls back to the first column without dated cards', () => {
    expect(suggestColumn(data({}), 1890, [])).toBe('ch1')
  })
})

describe('date warnings and calendar rows (#61)', () => {
  const board = {
    board: {
      id: 'b',
      name: 'B',
      cards: [
        { id: 'era', noteUid: 'u-era', rowId: 'eras', colStart: 'ch3', colEnd: 'ch3' },
        { id: 'scene', noteUid: 'u-scene', rowId: 'arc', colStart: 'ch1', colEnd: 'ch1' },
        { id: 'later', noteUid: 'u-later', rowId: 'arc', colStart: 'ch2', colEnd: 'ch2' }
      ]
    },
    characters: [
      { id: 'eras', type: 'character', name: 'Eras', colour: '#00f', rowKind: 'plot', calendarRow: true },
      { id: 'arc', type: 'character', name: 'Arc', colour: '#f00', rowKind: 'plot' }
    ],
    timeline: [1, 2, 3].map((i) => ({ id: `ch${i}`, label: `ch${i}`, order: i })),
    colGroups: [],
    notes: [
      { id: 'era', uid: 'u-era', title: 'The long war', body: '', date: '1800', end: '1900' },
      { id: 'scene', uid: 'u-scene', title: 'Scene', body: '', date: '1950' },
      { id: 'later', uid: 'u-later', title: 'Later', body: '', date: '1960' }
    ],
    views: []
  } as unknown as BoardData

  it('never compares column order with a period on a calendar row', () => {
    // The scene (ch1) is dated after the war (ch3): not a problem, the war is a period.
    expect(noteDateNotices(board, 'scene', [])).toEqual([])
    expect(noteDateNotices(board, 'era', [])).toEqual([])
  })

  it('still compares ordinary cards', () => {
    const swapped = { ...board, notes: board.notes.map((n) => (n.id === 'later' ? { ...n, date: '1900' } : n)) }
    expect(noteDateNotices(swapped, 'scene', [])).toEqual(['Dated after “Later”, which is in a later column.'])
  })
})
