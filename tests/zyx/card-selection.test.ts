// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { BoardData } from '@shared/ipc'
import type { Board, Character, ColumnGroup, Note, TimelineUnit } from '@shared/types'
import { cardsOfNote } from '../../src/plugin/board/selection'
import { BoardGrid, type GridHost } from '../../src/plugin/board/boardGrid'
import { BoardUi } from '../../src/plugin/board/boardUi'
import { installDomHelpers } from './obsidian-stub'

// #148: the card of the note being edited is selected; its row name and column headers are marked.

installDomHelpers()

const board = (extra: Partial<Board> = {}): Board => ({
  id: 'main',
  name: 'Main',
  cards: [
    { id: 'c-ana', noteUid: 'n_ana', rowId: 'ana', colStart: 'ch-2', colEnd: 'ch-3' },
    { id: 'c-ben', noteUid: 'n_ben', rowId: 'ben', colStart: 'ch-1', colEnd: 'ch-1' },
    { id: 'c-ben-2', noteUid: 'n_ben', rowId: 'ana', colStart: 'ch-4', colEnd: 'ch-4' }
  ],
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
  ...extra
})
const notes: Note[] = [
  { id: 'ana-scene', uid: 'n_ana', title: 'Ana scene', body: '' },
  { id: 'ben-scene', uid: 'n_ben', title: 'Ben scene', body: '' },
  { id: 'loose', uid: 'n_loose', title: 'Not on the board', body: '' }
]

describe('which cards a note selects', () => {
  const data = { board: board(), notes }

  it('the cards of a note on this board, all of them when it is there twice', () => {
    expect(cardsOfNote('Stories/Book', data, 'Stories/Book/boards/main/notes/ana-scene.md')).toEqual(['c-ana'])
    expect(cardsOfNote('Stories/Book', data, 'Stories/Book/boards/main/notes/ben-scene.md')).toEqual(['c-ben', 'c-ben-2'])
  })

  it('none for any other file: another board, a note not on the board, a column, a note elsewhere', () => {
    expect(cardsOfNote('Stories/Book', data, 'Stories/Book/boards/other/notes/ana-scene.md')).toEqual([])
    expect(cardsOfNote('Stories/Book', data, 'Stories/Book/boards/main/notes/loose.md')).toEqual([])
    expect(cardsOfNote('Stories/Book', data, 'Stories/Book/boards/main/timeline/ch-1.md')).toEqual([])
    expect(cardsOfNote('Stories/Book', data, 'Journal/today.md')).toEqual([])
    expect(cardsOfNote('Stories/Book', data, 'Stories/Book/boards/main/notes/sub/ana-scene.md')).toEqual([])
  })

  it('works for a project at the vault root', () => {
    expect(cardsOfNote('', data, 'boards/main/notes/ana-scene.md')).toEqual(['c-ana'])
  })
})

describe('marking the selected card on the board', () => {
  const ana: Character = { id: 'ana', type: 'character', name: 'Ana', colour: '#3366cc' }
  const ben: Character = { id: 'ben', type: 'character', name: 'Ben', colour: '#cc3366' }
  const groups: ColumnGroup[] = [{ id: 'act-1', type: 'colgroup', label: 'Act 1', order: 1 }]
  const timeline: TimelineUnit[] = [1, 2, 3, 4].map((n) => ({ id: `ch-${n}`, label: `Ch ${n}`, order: n, ...(n <= 2 ? { parent: 'act-1' } : {}) }))

  const draw = (opened: string[] = []) => {
    const host = document.createElement('div')
    document.body.append(host)
    const gridHost = {
      readOnly: false,
      settings: () => ({ cardImageMaxHeight: 120 }),
      statuses: () => [],
      places: () => [],
      manuscriptLevel: () => null,
      words: () => ({ row: 'Character', rows: 'Characters', col: 'Chapter', cols: 'Chapters' }),
      hideCalendarRows: () => false,
      datesRow: () => true,
      placeRow: () => true,
      structureRow: () => true,
      dependsLines: () => true,
      calendars: () => [],
      dateCalendars: () => [],
      calendarRows: () => [],
      openNote: (_b: string, noteId: string) => opened.push(noteId)
    } as unknown as GridHost
    const grid = new BoardGrid(host, gridHost, new BoardUi())
    grid.setData({ board: board(), characters: [ana, ben], timeline, colGroups: groups, notes, views: [], problems: [] } as unknown as BoardData)
    const marked = (sel: string) => [...host.querySelectorAll<HTMLElement>(`${sel}.zyx-selected-head`)].map((e) => e.innerText ?? e.textContent ?? '')
    return { host, grid, marked, done: () => grid.destroy() }
  }
  const text = (els: string[]) => els.map((t) => t.replace(/\s+/g, ' ').trim())

  it('outlines the card and marks its row name and every column it spans, and their group', () => {
    const v = draw()
    v.grid.select(['c-ana'])
    expect(v.host.querySelectorAll('.board-card.zyx-selected')).toHaveLength(1)
    expect(text(v.marked('.row-head'))).toEqual([expect.stringContaining('Ana')])
    expect(text(v.marked('.col-head'))).toEqual(['Ch 2', 'Ch 3'])
    expect(text(v.marked('.col-group-head'))).toEqual([expect.stringContaining('Act 1')])
    v.done()
  })

  it('a note on the board twice marks both cards and both their rows and columns', () => {
    const v = draw()
    v.grid.select(['c-ben', 'c-ben-2'])
    expect(v.host.querySelectorAll('.board-card.zyx-selected')).toHaveLength(2)
    expect(text(v.marked('.row-head')).length).toBe(2)
    expect(text(v.marked('.col-head'))).toEqual(['Ch 1', 'Ch 4'])
    v.done()
  })

  it('clears when nothing is selected', () => {
    const v = draw()
    v.grid.select(['c-ana'])
    v.grid.select([])
    expect(v.host.querySelector('.zyx-selected, .zyx-selected-head')).toBeNull()
    v.done()
  })

  it('a card clicked is selected, and its note opens', () => {
    const opened: string[] = []
    const v = draw(opened)
    const card = [...v.host.querySelectorAll<HTMLElement>('.board-card')].find((c) => c.textContent?.includes('Ana scene'))!
    card.click()
    expect(opened).toEqual(['ana-scene'])
    expect(v.grid.selectedCards).toEqual(['c-ana'])
    expect(v.host.querySelector('.board-card.zyx-selected')?.textContent).toContain('Ana scene')
    v.done()
  })

  it('a card a link goes to stays selected', () => {
    const v = draw()
    expect(v.grid.reveal({ kind: 'card', id: 'c-ana' })).toBe(true)
    expect(v.grid.selectedCards).toEqual(['c-ana'])
    v.done()
  })
})
