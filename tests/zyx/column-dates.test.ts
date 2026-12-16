import { describe, expect, it } from 'vitest'
import type { BoardData } from '@shared/ipc'
import type { Board, Character, ColumnGroup, TimelineUnit } from '@shared/types'
import { MANUSCRIPT_ROW_ID } from '@shared/types'
import { buildBoardLayout, isBandLine } from '@renderer/components/board/grid-utils'
import { frontmatterToColumnGroup, frontmatterToTimelineUnit, columnGroupToFrontmatter, timelineUnitToFrontmatter } from '@main/data/mappers'
import { anyColumnDated, boundsOfUnit, columnSpans, groupDates, storedColumnDates, unitDates, withColumnDates } from '../../src/core/columnDates'
import { columnDateNotice, noteDateNotices } from '../../src/core/boardDates'

/** Dates on columns (#73). */

// Book 1 › (Ch 1, Ch 2); Book 2 › Ch 3; Epilogue at the top level.
const groups = (over: Record<string, Record<string, unknown>> = {}): ColumnGroup[] => [
  { id: 'book1', type: 'colgroup', label: 'Book 1', order: 1, ...(over.book1 ? { extra: over.book1 } : {}) },
  { id: 'book2', type: 'colgroup', label: 'Book 2', order: 2, ...(over.book2 ? { extra: over.book2 } : {}) }
]
const units = (over: Record<string, Record<string, unknown>> = {}): TimelineUnit[] =>
  [
    { id: 'ch1', label: 'Ch 1', order: 1, parent: 'book1' },
    { id: 'ch2', label: 'Ch 2', order: 2, parent: 'book1' },
    { id: 'ch3', label: 'Ch 3', order: 1, parent: 'book2' },
    { id: 'epi', label: 'Epilogue', order: 3 }
  ].map((u) => (over[u.id] ? { ...u, custom: over[u.id] } : u))

describe('a column’s stored dates (#73)', () => {
  it('reads them from the keys StoryLine keeps, however YAML typed them', () => {
    expect(storedColumnDates({ date: 1875, end: '1880', mood: 'grim' })).toEqual({ date: '1875', end: '1880' })
    expect(storedColumnDates({ date: new Date('1890-06-01') })).toEqual({ date: '1890-06-01' })
    expect(storedColumnDates(undefined)).toEqual({})
  })

  it('writes them beside other unknown keys, and clears them', () => {
    expect(withColumnDates({ mood: 'grim' }, { date: '85000 BC', end: '84750 BC' })).toEqual({ mood: 'grim', date: '85000 BC', end: '84750 BC' })
    expect(withColumnDates({ mood: 'grim', date: '1', end: '2' }, { date: undefined, end: undefined })).toEqual({ mood: 'grim' })
    expect(withColumnDates({ date: '1' }, {})).toBeUndefined()
    // No end without a date.
    expect(withColumnDates(undefined, { end: '1900' })).toBeUndefined()
  })

  it('round-trips through StoryLine’s own mappers, for a column and a group', () => {
    const unit = frontmatterToTimelineUnit({ id: 'ch1', label: 'Ch 1', order: 1, date: '85000 BC', end: '84750 BC' }, 'ch1')
    expect(unitDates(unit)).toEqual({ date: '85000 BC', end: '84750 BC' })
    expect(timelineUnitToFrontmatter(unit)).toMatchObject({ date: '85000 BC', end: '84750 BC' })
    const group = frontmatterToColumnGroup({ id: 'book1', type: 'colgroup', label: 'Book 1', order: 1, date: 1890 }, 'book1')
    expect(groupDates(group)).toEqual({ date: '1890' })
    expect(columnGroupToFrontmatter({ ...group, extra: withColumnDates(group.extra, { date: '1890', end: '1893' }) })).toMatchObject({ date: '1890', end: '1893' })
  })
})

describe('column spans (#73)', () => {
  it('gives a dated column its own span', () => {
    const spans = columnSpans(units({ ch1: { date: '1890', end: '1893' } }), groups(), [])
    expect(spans.get('ch1')).toEqual({ span: { start: 1890, end: 1893, approx: false }, derived: false })
    expect(spans.has('ch2')).toBe(false)
  })

  it('works out a group’s span from its dated children, marked as derived', () => {
    const spans = columnSpans(units({ ch1: { date: '1890' }, ch2: { date: '~1895', end: '1897' } }), groups(), [])
    expect(spans.get('book1')).toEqual({ span: { start: 1890, end: 1897, approx: true }, derived: true })
    expect(spans.has('book2')).toBe(false)
  })

  it('lets a group’s own dates win', () => {
    const spans = columnSpans(units({ ch1: { date: '1890' } }), groups({ book1: { date: '1880', end: '1900' } }), [])
    expect(spans.get('book1')).toEqual({ span: { start: 1880, end: 1900, approx: false }, derived: false })
  })

  it('knows whether anything is dated: a derived span alone is not', () => {
    expect(anyColumnDated(units(), groups())).toBe(false)
    expect(anyColumnDated(units({ epi: { date: '1900' } }), groups())).toBe(true)
    expect(anyColumnDated(units(), groups({ book2: { date: '1900' } }))).toBe(true)
  })

  it('bounds a card by its column, else the nearest dated group above it', () => {
    const us = units({ ch1: { date: '1890' } })
    const gs = groups({ book1: { date: '1880', end: '1900' } })
    expect(boundsOfUnit(us[0], gs, [])).toEqual({ span: { start: 1890, end: 1890, approx: false }, label: 'Ch 1' })
    expect(boundsOfUnit(us[1], gs, [])).toEqual({ span: { start: 1880, end: 1900, approx: false }, label: 'Book 1' })
    expect(boundsOfUnit(us[3], gs, [])).toBeNull()
  })
})

describe('notices for cards outside their column’s dates (#73)', () => {
  const note = (id: string, date?: string, end?: string) => ({ id, uid: `u-${id}`, title: id, body: '', ...(date ? { date } : {}), ...(end ? { end } : {}) })
  const card = (id: string, row: string, from: string, to = from) => ({ id, noteUid: `u-${id}`, rowId: row, colStart: from, colEnd: to })
  const data = (cardDates: Record<string, [string, string?]>, unitOver = {}, groupOver = {}): BoardData =>
    ({
      board: { id: 'b', name: 'B', cards: [card('meet', 'zoey', 'ch1'), card('voyage', 'zoey', 'ch1', 'ch2'), card('era', 'earth', 'ch1', 'ch3')] },
      characters: [
        { id: 'zoey', type: 'character', name: 'Zoey', colour: '#0f0' },
        { id: 'earth', type: 'character', name: 'Earth', colour: '#00f', rowKind: 'plot', calendarRow: true }
      ],
      timeline: units(unitOver),
      colGroups: groups(groupOver),
      notes: Object.entries(cardDates).map(([id, [d, e]]) => note(id, d, e)),
      views: []
    }) as unknown as BoardData

  it('says when a card is dated outside its column', () => {
    const d = data({ meet: ['1880'] }, { ch1: { date: '1890', end: '1893' } })
    expect(noteDateNotices(d, 'meet', [])).toEqual(["Dated outside its column's dates (“Ch 1”: 1890 – 1893)."])
    expect(noteDateNotices(data({ meet: ['1891'] }, { ch1: { date: '1890', end: '1893' } }), 'meet', [])).toEqual([])
  })

  it('joins the dates of every column a card spans, a group standing in for an undated one', () => {
    const d = data({ voyage: ['1889', '1899'] }, { ch1: { date: '1890', end: '1893' } }, { book1: { date: '1880', end: '1900' } })
    expect(noteDateNotices(d, 'voyage', [])).toEqual([])
    const late = data({ voyage: ['1889', '1901'] }, { ch1: { date: '1890', end: '1893' } }, { book1: { date: '1880', end: '1900' } })
    expect(noteDateNotices(late, 'voyage', [])).toEqual(["Dated outside its column's dates (“Ch 1” to “Book 1”: 1880 – 1900)."])
  })

  it('leaves a calendar row’s periods and undated columns alone', () => {
    expect(noteDateNotices(data({ era: ['4500000000 BC'] }, { ch1: { date: '1890' } }), 'era', [])).toEqual([])
    expect(noteDateNotices(data({ meet: ['1880'] }), 'meet', [])).toEqual([])
  })

  it('counts the cards a column’s new dates leave outside', () => {
    const d = data({ meet: ['1880'], voyage: ['1895'] }, { ch1: { date: '1890', end: '1893' } })
    expect(columnDateNotice(d, 'timeline', 'ch1', [])).toBe('2 cards in “Ch 1” are dated outside its dates: “meet”, “voyage”.')
    expect(columnDateNotice(d, 'timeline', 'ch3', [])).toBeNull()
    const g = data({ voyage: ['1950'] }, {}, { book1: { date: '1880', end: '1900' } })
    expect(columnDateNotice(g, 'colgroup', 'book1', [])).toBe('1 card in “Book 1” is dated outside its dates: “voyage”.')
  })
})

describe('the Dates row on the board (#73)', () => {
  const chars: Character[] = [
    { id: 'aeri', type: 'character', name: 'Aeri', colour: '#111111' },
    { id: 'earth', type: 'character', name: 'Earth', colour: '#3366cc', rowKind: 'plot', calendarRow: true }
  ]
  const board: Board = {
    id: 'main', name: 'Main', cards: [{ id: 'e1', noteUid: 'n', rowId: 'earth', colStart: 'ch1', colEnd: 'ch2' }], hiddenRows: [], hiddenCols: [], presets: [],
    rowOrder: [], rowGroupOrder: [], colOrder: [], collapsedRowGroups: [], collapsedColGroups: [], zoom: 1, members: null, views: []
  }
  const order = (dates: boolean, level: number | null) =>
    buildBoardLayout(board, chars, units(), [{ id: 'n', uid: 'n', title: 'Earth', body: '' }], groups(), level, dates)

  it('is line 0, above the calendar rows and the Manuscript row, and thin', () => {
    const l = order(true, 0)
    expect(l.rows.lines.map((x) => (x.kind === 'row' ? x.char.id : x.kind))).toEqual(['dates', 'earth', 'manuscript', 'aeri'])
    expect(l.rows.lines.map((x) => x.index)).toEqual([0, 1, 2, 3])
    expect(l.rows.lineOfChar.get('earth')).toBe(1)
    expect(l.rows.lineOfChar.get(MANUSCRIPT_ROW_ID)).toBe(2)
    expect(l.manuscript?.lineIndex).toBe(2)
    expect(l.fullCards[0].lineIndex).toBe(1)
    expect(isBandLine(l.rows.lines[0])).toBe(true)
  })

  it('is left out unless asked for', () => {
    expect(order(false, null).rows.lines.map((x) => x.kind)).toEqual(['row', 'row'])
  })
})
