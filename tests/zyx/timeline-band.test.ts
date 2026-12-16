import { describe, expect, it } from 'vitest'
import type { Board, Card, Character, ColumnGroup, Note, TimelineUnit } from '@shared/types'
import { MANUSCRIPT_ROW_ID } from '@shared/types'
import { buildBoardLayout, isBandLine } from '@renderer/components/board/grid-utils'
import { PALETTE, solidColors, textOn } from '../../src/plugin/cardColor'

/**
 * The timeline band (#71): calendar rows sit above the Manuscript row, drawn
 * thin as solid bars. Here: where the lines go, and the bars' colours.
 */

const colGroups: ColumnGroup[] = [{ id: 'ch-1', type: 'colgroup', label: 'Chapter 1', order: 1 }]
const timeline: TimelineUnit[] = [
  { id: 's1', label: 'Scene 1', order: 1, parent: 'ch-1' },
  { id: 's2', label: 'Scene 2', order: 2, parent: 'ch-1' }
]
const chars: Character[] = [
  { id: 'aeri', type: 'character', name: 'Aeri', colour: '#111111' },
  { id: 'plot', type: 'character', name: 'The mystery', colour: '#222222', rowKind: 'plot' },
  { id: 'earth', type: 'character', name: 'Earth', colour: '#3366cc', rowKind: 'plot', calendarRow: true },
  { id: 'era', type: 'character', name: 'Victorian era', colour: '#cc3333', rowKind: 'plot', calendarRow: true }
]
const notes: Note[] = [
  { id: 'manuscript-chapter-1', uid: 'n_ms1', title: 'Chapter 1', body: '' },
  { id: 'the-earth', uid: 'n_e', title: 'The Earth', body: '' },
  { id: 'a-scene', uid: 'n_a', title: 'A scene', body: '' }
]
const msCard: Card = { id: 'm1', noteUid: 'n_ms1', rowId: MANUSCRIPT_ROW_ID, colStart: 's1', colEnd: 's1', cell: { kind: 'node', id: 'ch-1' } }
const earthCard: Card = { id: 'e1', noteUid: 'n_e', rowId: 'earth', colStart: 's1', colEnd: 's2' }
const sceneCard: Card = { id: 'k1', noteUid: 'n_a', rowId: 'aeri', colStart: 's2', colEnd: 's2' }

const board = (over: Partial<Board> = {}): Board => ({
  id: 'main',
  name: 'Main',
  cards: [msCard, earthCard, sceneCard],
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
const layout = (b: Board, level: number | null = 0, characters = chars) => buildBoardLayout(b, characters, timeline, notes, colGroups, level)
const order = (l: ReturnType<typeof layout>) =>
  l.rows.lines.map((line) => (line.kind === 'row' ? line.char.id : line.kind === 'groupRow' ? `[${line.group}]` : line.kind))

describe('the timeline band on the board (#71)', () => {
  it('puts calendar rows above the Manuscript row, then plot rows, then characters', () => {
    const l = layout(board())
    expect(order(l)).toEqual(['earth', 'era', 'manuscript', 'plot', 'aeri'])
    expect(l.rows.lines.map((line) => line.index)).toEqual([0, 1, 2, 3, 4])
    expect(l.rows.bandLines).toBe(2)
    expect(l.rows.lineOfChar.get('earth')).toBe(0)
    expect(l.rows.lineOfChar.get(MANUSCRIPT_ROW_ID)).toBe(2)
    expect(l.rows.lineOfChar.get('aeri')).toBe(4)
    expect(l.manuscript?.lineIndex).toBe(2)
  })

  it('places each card on its own line after the shift', () => {
    const l = layout(board())
    const lineOf = (id: string) => l.fullCards.find((pc) => pc.card.id === id)?.lineIndex
    expect(lineOf('e1')).toBe(0)
    expect(lineOf('m1')).toBe(2)
    expect(lineOf('k1')).toBe(4)
  })

  it('keeps the Manuscript row on line 0 when there are no calendar rows', () => {
    const l = layout(board({ cards: [msCard, sceneCard] }), 0, chars.filter((c) => !c.calendarRow))
    expect(order(l)).toEqual(['manuscript', 'plot', 'aeri'])
    expect(l.rows.bandLines).toBe(0)
    expect(l.manuscript?.lineIndex).toBe(0)
  })

  it('without a Manuscript row the band is simply on top', () => {
    const l = layout(board(), null)
    expect(order(l)).toEqual(['earth', 'era', 'plot', 'aeri'])
    expect(l.manuscript).toBeNull()
  })

  it('counts a group of calendar rows, open or folded, as band lines', () => {
    const grouped = chars.map((c) => (c.calendarRow ? { ...c, group: 'Ages' } : c))
    const open = layout(board(), 0, grouped)
    expect(order(open)).toEqual(['groupHeader', 'earth', 'era', 'manuscript', 'plot', 'aeri'])
    expect(open.rows.bandLines).toBe(3)
    const folded = layout(board({ collapsedRowGroups: ['Ages'] }), 0, grouped)
    expect(order(folded)).toEqual(['[Ages]', 'manuscript', 'plot', 'aeri'])
    expect(isBandLine(folded.rows.lines[0])).toBe(true)
  })

  it('takes a calendar row out of a group that also holds other rows', () => {
    const mixed = chars.map((c) => (c.id === 'earth' || c.id === 'aeri' ? { ...c, group: 'World' } : c))
    const l = layout(board(), 0, mixed)
    expect(order(l)).toEqual(['earth', 'era', 'manuscript', 'plot', 'groupHeader', 'aeri'])
    const earth = l.rows.lines[0]
    expect(earth.kind === 'row' && earth.group).toBeNull()
  })

  it('keeps the band when plot rows are hidden: it has its own switch (#72)', () => {
    const l = layout(board({ hidePlotRows: true }))
    expect(order(l)).toEqual(['earth', 'era', 'manuscript', 'aeri'])
  })

  it('marks only calendar rows as thin', () => {
    const l = layout(board())
    expect(l.rows.lines.map(isBandLine)).toEqual([true, true, false, false, false])
  })

  it('leaves the band out when calendar rows are hidden on the board', () => {
    const l = layout(board({ hiddenRows: ['earth', 'era'] }))
    expect(order(l)).toEqual(['manuscript', 'plot', 'aeri'])
    expect(l.manuscript?.lineIndex).toBe(0)
  })
})

describe('a bar’s solid colours (#71)', () => {
  it('uses the row colour when the card has none, with text that reads on it', () => {
    expect(solidColors(undefined, '#3366cc', 'light')).toEqual({ fill: '#3366cc', text: textOn('#3366cc') })
  })
  it('uses the card’s own hex colour first', () => {
    expect(solidColors('#ffee00', '#3366cc', 'dark')).toEqual({ fill: '#ffee00', text: '#1e1e1e' })
  })
  it('turns a named colour into its full shade for the theme', () => {
    expect(solidColors('blue', '#3366cc', 'light').fill).toBe(PALETTE.blue.light)
    expect(solidColors('blue', '#3366cc', 'dark').fill).toBe(PALETTE.blue.dark)
  })
  it('falls back to grey when neither is a colour', () => {
    expect(solidColors('nonsense', 'var(--x)', 'light')).toEqual({ fill: PALETTE.grey.light, text: textOn(PALETTE.grey.light) })
  })
})
