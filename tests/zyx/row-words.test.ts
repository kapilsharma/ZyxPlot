// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { BoardData } from '@shared/ipc'
import type { Board, Character, Project } from '@shared/types'
import { installDomHelpers } from './obsidian-stub'
import { words } from '../../src/plugin/words'
import { showSections, type ShowContext } from '../../src/plugin/board/showMenu'
import { renderFilterBar } from '../../src/plugin/board/filterBar'
import { BoardGrid, type GridHost } from '../../src/plugin/board/boardGrid'
import { BoardUi } from '../../src/plugin/board/boardUi'

/** #94: a project's Row label (and column label) is used wherever the UI names a row, not "character". */

installDomHelpers()

const topics: Pick<Project, 'rowLabel' | 'timelineLabel' | 'timelineLevelLabels'> = {
  rowLabel: 'Topic',
  timelineLabel: 'Chapter',
  timelineLevelLabels: ['Year', 'Month', 'Date']
}

const board: Board = {
  id: 'calendar',
  name: 'Calendar',
  cards: [],
  hiddenRows: [],
  hiddenCols: [],
  presets: [],
  members: ['testing'],
  rowOrder: [],
  rowGroupOrder: [],
  colOrder: [],
  collapsedRowGroups: [],
  collapsedColGroups: [],
  zoom: 1,
  views: []
} as unknown as Board
const row: Character = { id: 'testing', type: 'character', name: 'Testing', colour: '#D08A1E', rowKind: 'plot' }
const data = (over: Partial<BoardData> = {}): BoardData =>
  ({ board, characters: [row], timeline: [{ id: 'jan-04', label: 'Jan 4', order: 1 }], colGroups: [], notes: [], views: [], problems: [], ...over }) as unknown as BoardData

describe('row and column words (#94)', () => {
  it('reads the Row label and the deepest column level, with plurals', () => {
    expect(words(topics)).toEqual({ row: 'Topic', rows: 'Topics', col: 'Date', cols: 'Dates' })
    expect(words({ rowLabel: 'Story', timelineLabel: 'Batch' })).toEqual({ row: 'Story', rows: 'Stories', col: 'Batch', cols: 'Batches' })
  })

  it('falls back to Character and Chapter when no label is set or no project is open', () => {
    expect(words({ timelineLabel: '' })).toEqual({ row: 'Character', rows: 'Characters', col: 'Chapter', cols: 'Chapters' })
    expect(words(null)).toEqual(words(undefined))
    expect(words(null).row).toBe('Character')
  })

  it('names the non-plot rows in the Show menu after the Row label', () => {
    const ctx: ShowContext = {
      board: {},
      hasColumnDates: false,
      hideDatesRow: false,
      hasDependsOn: false,
      hideDependsLines: false,
      hasCalendarRows: false,
      hideCalendarRows: false,
      hasManuscript: false,
      hasPlotRows: true,
      // Read-only, so the band's Story structure… (#147) stays out of this list of row names.
      readOnly: true
    }
    const rowLabels = (c: ShowContext) => showSections(c).flatMap((s) => s.items.map((i) => i.label))
    expect(rowLabels({ ...ctx, rowWord: 'Topic' })).toEqual(['Plot rows', 'Topic rows'])
    expect(rowLabels(ctx)).toEqual(['Plot rows', 'Character rows'])
  })

  it('labels the filter bar with the project words', () => {
    const host = document.createElement('div')
    renderFilterBar(host, data(), [], [], new BoardUi(), words(topics))
    const text = host.textContent ?? ''
    expect(text).toContain('Topics')
    expect(text).toContain('Dates')
    expect(text).not.toMatch(/character|scene/i)
  })

  it('says "topic" and "date" in the empty-board hint', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const gridHost = { readOnly: false, settings: () => ({}), statuses: () => [], places: () => [], manuscriptLevel: () => null, words: () => words(topics), hideCalendarRows: () => false, datesRow: () => true, placeRow: () => true, structureRow: () => true, dependsLines: () => true, calendars: () => [], dateCalendars: () => [] } as unknown as GridHost
    const grid = new BoardGrid(host, gridHost, new BoardUi())
    grid.setData(data({ timeline: [] }))
    const hint = host.querySelector('.placeholder')?.textContent ?? ''
    expect(hint).toBe('Add at least one column (date) and one row (topic) to start plotting.')
    grid.destroy()
  })
})
