import { describe, expect, it } from 'vitest'
import type { Board, Card, Character, ColumnGroup, Note, Place, TimelineUnit } from '@shared/types'
import { MANUSCRIPT_ROW_ID } from '@shared/types'
import type { BoardData } from '@shared/ipc'
import { FILTER_NONE } from '@renderer/components/board/grid-utils'
import {
  boardForExport,
  buildBoardLayout,
  buildBoardSheet,
  toCsv,
  toHtmlTable,
  toTsv,
  type BoardFilters
} from '../../src/plugin/board/spreadsheet'

// Part 1 holds S1–S2, S3 sits loose between the parts, Part 2 holds S4.
const colGroups: ColumnGroup[] = [
  { id: 'p1', type: 'colgroup', label: 'Part 1', order: 1 },
  { id: 'p2', type: 'colgroup', label: 'Part 2', order: 3 }
]
const timeline: TimelineUnit[] = [
  { id: 's1', label: 'S1', order: 1, parent: 'p1' },
  { id: 's2', label: 'S2', order: 2, parent: 'p1' },
  { id: 's3', label: 'S3', order: 2 },
  { id: 's4', label: 'S4', order: 1, parent: 'p2' }
]
const characters: Character[] = [
  { id: 'a', type: 'character', name: 'Aria', colour: '#111' },
  { id: 'b', type: 'character', name: 'Bob', colour: '#222' }
]
const project = { rowLabel: 'Character', timelineLabel: 'Scene', timelineLevelLabels: ['Part', 'Scene'] }

let uid = 0
const notes: Note[] = []
/** A card on row `rowId` over `from`…`to`, backed by a note titled `title`. */
function card(rowId: string, from: string, to: string, title: string, extra: Partial<Note> = {}): Card {
  const noteUid = `u${++uid}`
  notes.push({ id: `n${uid}`, uid: noteUid, title, body: '', ...extra })
  return { id: `c${uid}`, noteUid, rowId, colStart: from, colEnd: to }
}

const board = (over: Partial<Board>): Board => ({
  id: 'b',
  name: 'Main plot',
  cards: [],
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

const data = (b: Board, chars: Character[] = characters, groups: ColumnGroup[] = colGroups): BoardData => {
  // Without the parts, the columns are numbered 1–4 in a row, as on a real flat board.
  const units = groups.length > 0 ? timeline : timeline.map((u, i) => ({ ...u, parent: undefined, order: i + 1 }))
  return { board: b, characters: chars, timeline: units, colGroups: groups, notes, views: [] } as unknown as BoardData
}

const noFilters = (): BoardFilters => ({
  rowFilter: new Set(),
  colFilter: new Set(),
  statusFilter: new Set(),
  progressFilter: new Set(),
  statusIds: new Set(),
  placeFilter: new Set(),
  places: []
})

/** The sheet of what the board shows, with no filter bar in use. */
const sheetOf = (d: BoardData, filters: BoardFilters | null = noFilters()): string[][] =>
  buildBoardSheet(d, boardForExport(d, filters), project)

describe('buildBoardSheet', () => {
  it('puts one header row per column level, then the column names, then a row per board row', () => {
    const d = data(board({ cards: [card('a', 's1', 's1', 'Arrival'), card('b', 's4', 's4', 'Duel')] }))
    expect(sheetOf(d)).toEqual([
      ['Part', 'Part 1', '', '', 'Part 2'],
      ['Character', 'S1', 'S2', 'S3', 'S4'],
      ['Aria', 'Arrival', '', '', ''],
      ['Bob', '', '', '', 'Duel']
    ])
  })

  it('has no level rows for a flat board', () => {
    const d = data(board({ cards: [card('a', 's3', 's3', 'Alone')] }), characters, [])
    const flat = sheetOf(d)
    expect(flat[0]).toEqual(['Character', 'S1', 'S2', 'S3', 'S4'])
    expect(flat).toHaveLength(3)
  })

  it('puts a spanning card in its first column, and several cards in one cell on separate lines', () => {
    const d = data(
      board({
        cards: [card('a', 's2', 's1', 'Second'), card('a', 's1', 's3', 'Long arc'), card('a', 's1', 's1', 'First')]
      })
    )
    // Ordered by where each card starts; cards starting together keep board order.
    expect(sheetOf(d)[2][1]).toBe('Second\nLong arc\nFirst')
  })

  it('moves a card whose first column is hidden to its first shown column, and drops one that is fully hidden', () => {
    const d = data(board({ hiddenCols: ['s1'], cards: [card('a', 's1', 's2', 'Spans'), card('b', 's1', 's1', 'Gone')] }))
    expect(sheetOf(d)).toEqual([
      ['Part', 'Part 1', '', 'Part 2'],
      ['Character', 'S2', 'S3', 'S4'],
      ['Aria', 'Spans', '', ''],
      ['Bob', '', '', '']
    ])
  })

  it('exports every row and column when asked to, ignoring what is hidden and filtered', () => {
    const filters = { ...noFilters(), rowFilter: new Set(['a']) }
    const d = data(board({ hiddenRows: ['b'], hiddenCols: ['s4'], cards: [card('b', 's4', 's4', 'Hidden')] }))
    expect(sheetOf(d, filters).slice(2)).toEqual([])
    const all = sheetOf(d, null)
    expect(all[1]).toEqual(['Character', 'S1', 'S2', 'S3', 'S4'])
    expect(all.slice(2).map((r) => r[0])).toEqual(['Aria', 'Bob'])
    expect(all[3][4]).toBe('Hidden')
  })

  it('applies the status filter to single cards', () => {
    const d = data(board({ cards: [card('a', 's1', 's1', 'Done', { status: 'done' }), card('a', 's2', 's2', 'Draft')] }))
    const filters = { ...noFilters(), statusIds: new Set(['done']), statusFilter: new Set(['done']) }
    expect(sheetOf(d, filters)[2]).toEqual(['Aria', '', 'Draft', '', ''])
  })

  it('applies the place filter to single cards (#115)', () => {
    const d = data(board({ cards: [card('a', 's1', 's1', 'At home', { places: ['home'] }), card('a', 's2', 's2', 'Nowhere')] }))
    const filters = { ...noFilters(), places: [{ id: 'home', type: 'place' as const, name: 'Home' }] }
    expect(sheetOf(d, { ...filters, placeFilter: new Set(['home']) })[2]).toEqual(['Aria', '', 'Nowhere', '', ''])
    expect(sheetOf(d, { ...filters, placeFilter: new Set([FILTER_NONE]) })[2]).toEqual(['Aria', 'At home', '', '', ''])
  })

  it('adds the place after a title when asked to (#127)', () => {
    const d = data(
      board({ cards: [card('a', 's1', 's1', 'Meets Bob', { places: ['home'] }), card('a', 's2', 's2', 'Walks'), card('a', 's3', 's3', 'Lost', { places: ['gone'] })] })
    )
    const row = (places: Place[]): string[] => buildBoardLayout(d, boardForExport(d, null), project, places).cells[2]
    expect(row([])).toEqual(['Aria', 'Meets Bob', 'Walks', 'Lost', ''])
    expect(row([{ id: 'home', type: 'place', name: 'Home', icon: '🏠' }])).toEqual(['Aria', 'Meets Bob (Home)', 'Walks', 'Lost', ''])
  })

  it('names every place of a card, in the note’s order (#124)', () => {
    const d = data(board({ cards: [card('a', 's1', 's1', 'Meets Bob', { places: ['office', 'gone', 'home'] })] }))
    const places: Place[] = [
      { id: 'home', type: 'place', name: 'Home' },
      { id: 'office', type: 'place', name: 'Office' }
    ]
    expect(buildBoardLayout(d, boardForExport(d, null), project, places).cells[2][1]).toBe('Meets Bob (Office, Home)')
  })

  it('leaves out the Manuscript row and names untitled and image cards', () => {
    const d = data(
      board({
        cards: [
          card(MANUSCRIPT_ROW_ID, 's1', 's1', 'Chapter prose'),
          card('a', 's1', 's1', '  '),
          card('a', 's2', 's2', '', { image: 'assets/map.png' }),
          { id: 'orphan', noteUid: 'missing', rowId: 'b', colStart: 's3', colEnd: 's3' }
        ]
      })
    )
    const sheet = sheetOf(d)
    expect(sheet.flat()).not.toContain('Chapter prose')
    expect(sheet[2]).toEqual(['Aria', '(untitled)', '(image)', '', ''])
    expect(sheet[3][3]).toBe('(untitled)')
  })

  it('adds a Group column when rows are grouped, and exports collapsed groups expanded', () => {
    const grouped: Character[] = [
      { id: 'a', type: 'character', name: 'Aria', colour: '#111', group: 'Fae' },
      { id: 'b', type: 'character', name: 'Bob', colour: '#222' }
    ]
    const d = data(board({ collapsedRowGroups: ['Fae'], collapsedColGroups: ['p1'], cards: [card('a', 's2', 's2', 'Glamour')] }), grouped)
    expect(sheetOf(d)).toEqual([
      ['', 'Part', 'Part 1', '', '', 'Part 2'],
      ['Group', 'Character', 'S1', 'S2', 'S3', 'S4'],
      ['Fae', 'Aria', '', 'Glamour', '', ''],
      ['', 'Bob', '', '', '', '']
    ])
  })

  it('exports an empty board as its header rows only', () => {
    const d = data(board({ members: [] }), characters, [])
    expect(sheetOf(d)).toEqual([['Character', 'S1', 'S2', 'S3', 'S4']])
  })
})

describe('writers', () => {
  const sheet = [
    ['Name', 'Title'],
    ['Aria', 'Hello, "world"'],
    ['Bob', 'Line one\nLine two'],
    ['Cyra', '- Opening'],
    ['Dov', 'Tab\there <b>']
  ]

  it('writes CSV with spreadsheet quoting, CRLF rows, and formulas made plain text', () => {
    expect(toCsv(sheet)).toBe(
      'Name,Title\r\nAria,"Hello, ""world"""\r\nBob,"Line one\nLine two"\r\nCyra,\'- Opening\r\nDov,Tab\there <b>\r\n'
    )
  })

  it('writes tab-separated text with tabs inside a cell turned into spaces', () => {
    expect(toTsv(sheet).split('\n').slice(-2)).toEqual(['Dov\tTab here <b>', ''])
    expect(toTsv([['a', 'x\ny']])).toBe('a\t"x\ny"\n')
  })

  it('writes an HTML table, escaped, with line breaks kept in the cell', () => {
    const html = toHtmlTable([['Bob', 'One\nTwo <b>&']])
    expect(html).toContain('One<br style="mso-data-placement:same-cell">Two &lt;b&gt;&amp;')
    expect(html.match(/<tr>/g)).toHaveLength(1)
    expect(html.match(/<td /g)).toHaveLength(2)
  })
})

const layoutOf = (d: BoardData, filters: BoardFilters | null = noFilters()) => buildBoardLayout(d, boardForExport(d, filters), project)

describe('buildBoardLayout (#19)', () => {
  it('fills a card’s cell with its colour, when every card in the cell has the same one (#38)', () => {
    const d = data(
      board({
        cards: [
          card('a', 's1', 's1', 'Red', { color: 'red' }),
          card('a', 's2', 's2', 'Hex', { color: '#1A237E' }),
          card('b', 's1', 's1', 'Mixed one', { color: 'red' }),
          card('b', 's1', 's1', 'Mixed two', { color: 'blue' }),
          card('b', 's2', 's2', 'Plain'),
          card('b', 's3', 's3', 'Not a colour', { color: 'teal' })
        ]
      })
    )
    const fills = layoutOf(d).fills
    expect(fills.map(({ row, col, text }) => ({ row, col, text }))).toEqual([
      { row: 2, col: 1, text: null },
      { row: 2, col: 2, text: '#f5f5f5' }
    ])
    expect(fills[1].background).toBe('#1a237e')
  })

  it('gives the same cells as the CSV sheet, with the header rows and row-name columns counted', () => {
    const d = data(board({ cards: [card('a', 's1', 's1', 'Arrival')] }))
    const layout = layoutOf(d)
    expect(layout.cells).toEqual(sheetOf(d))
    expect(layout.headerRows).toBe(2)
    expect(layout.leadCols).toBe(1)
    expect(layoutOf(data(board({}), characters, [])).headerRows).toBe(1)
  })

  it('merges a column group over its columns, not a group of one column', () => {
    const d = data(board({}))
    expect(layoutOf(d).merges).toEqual([{ row: 0, col: 1, rows: 1, cols: 2 }])
  })

  it('merges a spanning card over its columns when nothing else on the row touches them', () => {
    const d = data(board({ cards: [card('a', 's1', 's3', 'Long arc'), card('b', 's2', 's4', 'Chase'), card('b', 's1', 's1', 'Before')] }))
    const cardMerges = layoutOf(d).merges.filter((m) => m.row >= 2)
    expect(cardMerges).toEqual([
      { row: 2, col: 1, rows: 1, cols: 3 },
      { row: 3, col: 2, rows: 1, cols: 3 }
    ])
  })

  it('does not merge over another card, so no title is hidden', () => {
    const d = data(
      board({
        cards: [
          card('a', 's1', 's3', 'Long arc'),
          card('a', 's2', 's2', 'Inside'),
          card('b', 's1', 's2', 'Shared'),
          card('b', 's1', 's1', 'Same cell')
        ]
      })
    )
    const layout = layoutOf(d)
    expect(layout.merges.filter((m) => m.row >= 2)).toEqual([])
    expect(layout.cells[2].slice(1)).toEqual(['Long arc', 'Inside', '', ''])
    expect(layout.cells[3][1]).toBe('Shared\nSame cell')
  })

  it('merges only over the columns still shown', () => {
    const d = data(board({ hiddenCols: ['s2'], cards: [card('a', 's1', 's3', 'Arc')] }))
    // Shown: S1, S3 | S4. The card covers S1 and S3.
    expect(layoutOf(d).merges.filter((m) => m.row >= 2)).toEqual([{ row: 2, col: 1, rows: 1, cols: 2 }])
  })
})
