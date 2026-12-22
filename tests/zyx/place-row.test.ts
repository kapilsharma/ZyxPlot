import { describe, expect, it } from 'vitest'
import type { Board, Card, Character, ColumnGroup, Note, Place, TimelineUnit } from '@shared/types'
import { MANUSCRIPT_ROW_ID } from '@shared/types'
import { sortedPlaces } from '@shared/places'
import { boardHasPlacedCards, buildBoardLayout, isBandLine, placeRowText, placeRowTip, type BoardLayout } from '@renderer/components/board/grid-utils'
import { showSections } from '../../src/plugin/board/showMenu'
import { normalizeCalendarView } from '../../src/plugin/settings'

/**
 * The Place row (#122): one line under the Dates row, a cell per column naming
 * the places of the cards in it. Worked out from the cards, never stored.
 */

const place = (id: string, name: string, icon?: string): Place => ({ id, type: 'place', name, ...(icon ? { icon } : {}) })
const places = sortedPlaces([place('office', 'Office', '🏣'), place('home', 'Home', '🏠'), place('library', 'Library')])

const colGroups: ColumnGroup[] = [{ id: 'ch-1', type: 'colgroup', label: 'Chapter 1', order: 1 }]
const timeline: TimelineUnit[] = [
  { id: 's1', label: 'Scene 1', order: 1, parent: 'ch-1' },
  { id: 's2', label: 'Scene 2', order: 2, parent: 'ch-1' },
  { id: 's3', label: 'Scene 3', order: 3 }
]
const chars: Character[] = [
  { id: 'aeri', type: 'character', name: 'Aeri', colour: '#111111' },
  { id: 'bo', type: 'character', name: 'Bo', colour: '#222222' },
  { id: 'era', type: 'character', name: 'Era', colour: '#333333', rowKind: 'plot', calendarRow: true }
]
const note = (uid: string, title: string, at?: string[]): Note => ({ id: uid, uid, title, body: '', ...(at ? { places: at } : {}) })
const notes: Note[] = [
  note('n1', 'Wakes up', ['home']),
  note('n2', 'Meeting', ['office', 'home']),
  note('n3', 'Long trip', ['library']),
  note('n4', 'Nowhere'),
  note('n5', 'Lost place', ['gone']),
  note('n6', 'The era', ['office']),
  note('n7', 'Chapter 1', ['office'])
]
const card = (id: string, noteUid: string, rowId: string, colStart: string, colEnd = colStart): Card => ({ id, noteUid, rowId, colStart, colEnd })
const cards: Card[] = [
  card('c1', 'n1', 'aeri', 's1'),
  card('c2', 'n2', 'bo', 's1'),
  card('c3', 'n3', 'bo', 's2', 's3'),
  card('c4', 'n4', 'aeri', 's2'),
  card('c5', 'n5', 'aeri', 's3'),
  card('c6', 'n6', 'era', 's1', 's3'),
  { ...card('c7', 'n7', MANUSCRIPT_ROW_ID, 's1', 's2'), cell: { kind: 'node', id: 'ch-1' } }
]

const board = (over: Partial<Board> = {}): Board => ({
  id: 'main',
  name: 'Main',
  cards,
  hiddenRows: [],
  hiddenCols: [],
  presets: [],
  rowOrder: [],
  rowGroupOrder: [],
  colOrder: [],
  collapsedRowGroups: [],
  collapsedColGroups: [],
  zoom: 1,
  members: null,
  views: [],
  ...over
})

const layout = (b: Board = board(), opts: { dates?: boolean; places?: Place[] | null; level?: number | null } = {}): BoardLayout =>
  buildBoardLayout(b, chars, timeline, notes, colGroups, opts.level ?? null, opts.dates ?? false, opts.places === undefined ? places : opts.places)

/** Each slot's cell text, by the slot's column (or folded group) label. */
const texts = (l: BoardLayout): Record<string, string> => {
  const bySlot = new Map((l.placeRow?.cells ?? []).map((c) => [c.slot, c]))
  return Object.fromEntries(
    l.cols.slots.map((s) => {
      const cell = bySlot.get(s.index)
      return [s.kind === 'col' ? s.unit.label : s.node.label, cell ? placeRowText(cell) : '']
    })
  )
}

describe('the Place row', () => {
  it('is left out when asked to be, and the board is laid out as before', () => {
    const off = layout(board(), { places: null })
    expect(off.placeRow).toBeNull()
    expect(off.rows.lines.some((l) => l.kind === 'places')).toBe(false)
  })

  it('sits on top of the band, under the Dates row, drawn thin', () => {
    const l = layout(board(), { dates: true })
    expect(l.rows.lines.slice(0, 2).map((x) => x.kind)).toEqual(['dates', 'places'])
    expect(l.placeRow!.lineIndex).toBe(1)
    expect(isBandLine(l.rows.lines[1])).toBe(true)
    expect(layout().rows.lines[0].kind).toBe('places')
  })

  it("names each column's places once, in name order, and counts a card in every column it covers", () => {
    // Meeting names Office first: a card is where its first place says, as its icon and the filter have it.
    expect(texts(layout())).toEqual({
      'Scene 1': '🏠 Home, 🏣 Office',
      'Scene 2': '📍 Library',
      'Scene 3': '📍 Library'
    })
  })

  it('leaves out calendar rows, manuscript cards, and places the project no longer has', () => {
    // The era bar (Office, over every scene) and the manuscript card (Office) add nothing.
    expect(texts(layout(board(), { level: 0 }))['Scene 3']).toBe('📍 Library')
  })

  it('counts only the cards on screen', () => {
    expect(texts(layout(board({ hiddenRows: ['bo'] })))).toEqual({ 'Scene 1': '🏠 Home', 'Scene 2': '', 'Scene 3': '' })
    expect(texts(layout(board({ hiddenRows: ['aeri'] })))['Scene 1']).toBe('🏣 Office')
    expect(texts(layout(board({ hiddenCols: ['s1'] })))).toEqual({ 'Scene 2': '📍 Library', 'Scene 3': '📍 Library' })
  })

  it('gives a folded group the places of every card inside it', () => {
    expect(texts(layout(board({ collapsedColGroups: ['ch-1'] })))).toEqual({ 'Chapter 1': '🏠 Home, 📍 Library, 🏣 Office', 'Scene 3': '📍 Library' })
  })

  it('has no cells when no card has a place', () => {
    expect(layout(board({ cards: [card('c4', 'n4', 'aeri', 's2')] })).placeRow!.cells).toEqual([])
  })

  it('says who is where in the hover tip', () => {
    const first = layout().placeRow!.cells[0]
    expect(placeRowTip(first)).toBe('🏠 Home: Wakes up (Aeri)\n🏣 Office: Meeting (Bo)')
  })
})

describe('which boards have a Place row', () => {
  const has = (cs: Card[], ps: Place[] = places): boolean => boardHasPlacedCards(board({ cards: cs }), chars, notes, ps)

  it('one with a card in a place, counting cards hidden or filtered out too', () => {
    expect(has(cards)).toBe(true)
    expect(boardHasPlacedCards(board({ hiddenRows: ['aeri', 'bo'] }), chars, notes, places)).toBe(true)
  })

  it('not one whose only places are on calendar bars, manuscript cards or places that are gone', () => {
    expect(has(cards.filter((c) => ['c4', 'c5', 'c6', 'c7'].includes(c.id)))).toBe(false)
  })

  it('not one in a project without places', () => {
    expect(has(cards, [])).toBe(false)
  })
})

describe('the Place row switch', () => {
  const ctx = { board: {}, hasColumnDates: false, hideDatesRow: false, hasCalendarRows: false, hideCalendarRows: false, hasDependsOn: false, hideDependsLines: false, hasManuscript: false, hasPlotRows: false, readOnly: true }

  it('is in the Show menu only when the project has places, and works on a read-only project', () => {
    expect(showSections(ctx)).toEqual([])
    expect(showSections({ ...ctx, hasPlaces: true })[0].items).toEqual([{ key: 'placeRow', label: 'Place row', shown: true, disabled: false }])
    expect(showSections({ ...ctx, hasPlaces: true, hidePlaceRow: true })[0].items[0].shown).toBe(false)
  })

  it('is kept in the board settings only when hidden', () => {
    expect(normalizeCalendarView({ hidePlaceRow: true })).toEqual({ hidePlaceRow: true })
    expect(normalizeCalendarView({ hidePlaceRow: false })).toEqual({})
  })
})
