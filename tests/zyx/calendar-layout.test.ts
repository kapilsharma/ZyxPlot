import { describe, expect, it } from 'vitest'
import type { BoardData } from '@shared/ipc'
import type { Board } from '@shared/types'
import { buildRowLayout } from '@renderer/components/board/grid-utils'
import { calendarLayout, withCalendarRowsHidden } from '../../src/core/calendarLayout'
import { DEFAULT_BREAKS } from '../../src/core/timeScale'

const unit = (id: string, order: number) => ({ id, label: id, order })
const note = (id: string, extra: Record<string, unknown> = {}) => ({ id, uid: `u-${id}`, title: `Title ${id}`, body: '', ...extra })
const card = (id: string, row: string, col: string) => ({ id, noteUid: `u-${id}`, rowId: row, colStart: col, colEnd: col })

function board(): BoardData {
  return {
    board: {
      id: 'b',
      name: 'B',
      cards: [card('arrival', 'zoey', 'ch1'), card('battle', 'zoey', 'ch2'), card('meeting', 'zoey', 'ch2'), card('undated', 'zoey', 'ch3'), card('era', 'eras', 'ch1'), card('plot', 'arc', 'ch1')],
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
    characters: [
      { id: 'zoey', type: 'character', name: 'Zoey Nyxx', colour: '#0f0', birthday: '2006', died: '2090' },
      { id: 'arc', type: 'character', name: 'Main arc', colour: '#f00', rowKind: 'plot' },
      { id: 'eras', type: 'character', name: 'Eras', colour: '#00f', rowKind: 'plot', calendarRow: true }
    ],
    timeline: [unit('ch1', 1), unit('ch2', 2), unit('ch3', 3)],
    colGroups: [],
    notes: [
      note('arrival', { date: '2010' }),
      note('battle', { date: '2020', end: '2030' }),
      note('meeting', { date: '2025' }),
      note('undated'),
      note('era', { date: '2000', end: '2100', color: 'blue' }),
      note('plot', { date: '2015' })
    ],
    views: []
  } as unknown as BoardData
}

const lay = (data: BoardData, b: Board = data.board) => calendarLayout(data, b, [], { ppy: 10, breaks: DEFAULT_BREAKS, fitWidth: 1000, swapped: false })

describe('the calendar view of a board (#60)', () => {
  it('pins calendar rows above every other row, plot rows next, as the grid does', () => {
    const data = board()
    expect(buildRowLayout(data.board, data.characters).lines.map((l) => (l.kind === 'row' ? l.char.id : l.kind))).toEqual(['eras', 'arc', 'zoey'])
    const layout = lay(data)
    expect(layout.lines.map((l) => (l.line.kind === 'row' ? l.line.char.id : ''))).toEqual(['eras', 'arc', 'zoey'])
    expect(layout.lines.map((l) => l.pinned)).toEqual([true, false, false])
  })

  it('places cards by date, a span as a bar and one year as a point', () => {
    const layout = lay(board())
    const scale = layout.scale!
    const zoey = layout.lines.find((l) => l.line.kind === 'row' && l.line.char.id === 'zoey')!
    const battle = zoey.items.find((i) => i.cardId === 'battle')!
    expect(battle.point).toBe(false)
    expect(battle.t).toBeCloseTo(scale.x(2020))
    expect(battle.len).toBeCloseTo(110)
    expect(zoey.items.find((i) => i.cardId === 'arrival')!.point).toBe(true)
  })

  it('stacks overlapping cards in lanes', () => {
    const zoey = lay(board()).lines.find((l) => l.line.kind === 'row' && l.line.char.id === 'zoey')!
    const lane = (id: string) => zoey.items.find((i) => i.cardId === id)!.lane
    // The meeting (2025) falls inside the battle (2020–2030): a second lane.
    expect(lane('battle')).not.toBe(lane('meeting'))
    expect(zoey.lanes).toBeGreaterThanOrEqual(2)
  })

  it('puts cards without a date in the tray, never on a column’s date', () => {
    expect(lay(board()).undated).toEqual([{ cardId: 'undated', noteId: 'undated', title: 'Title undated' }])
  })

  it('draws a person’s life across their row, and none for plot rows', () => {
    const layout = lay(board())
    const zoey = layout.lines.find((l) => l.line.kind === 'row' && l.line.char.id === 'zoey')!
    expect(zoey.life!.t).toBeCloseTo(layout.scale!.x(2006))
    expect(layout.lines.find((l) => l.line.kind === 'row' && l.line.char.id === 'arc')!.life).toBeNull()
  })

  it('keeps the note colour for the bar', () => {
    const eras = lay(board()).lines[0]
    expect(eras.items[0].noteColor).toBe('blue')
  })

  it('hides calendar rows when the board says so', () => {
    const data = board()
    const hidden = withCalendarRowsHidden(data.board, data.characters)
    expect(hidden.hiddenRows).toEqual(['eras'])
    expect(lay(data, hidden).lines.some((l) => l.pinned)).toBe(false)
  })

  it('has no axis without any dates, and one from a life alone', () => {
    const data = board()
    data.notes = data.notes.map((n) => ({ ...n, date: undefined, end: undefined }))
    // Zoey's birth and death still give the axis something to show.
    expect(lay(data).scale).not.toBeNull()
    expect(lay(data).undated).toHaveLength(6)
    data.characters = data.characters.map((c) => ({ ...c, birthday: undefined, died: undefined }))
    expect(lay(data).scale).toBeNull()
  })
})
