import { describe, expect, it } from 'vitest'
import type { Board } from '@shared/types'
import { boardsWithoutStructure, structureFromTemplate, structureTemplate, withStructureChosen } from '../../src/core/structures'
import { anyHidden, showSections, type ShowContext } from '../../src/plugin/board/showMenu'

// #147: a new default structure reaches existing boards when the author says so, and 👀 leads to Edit board….

const board = (id: string, extra: Partial<Board> = {}): Board => ({
  id,
  name: id,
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
  ...extra
})

describe('the boards a new default is offered to', () => {
  const cat = structureFromTemplate(structureTemplate('save-the-cat')!, ['c1'])

  it('only those that never had a structure', () => {
    const fresh = board('fresh')
    const shows = board('shows', { structure: 'save-the-cat', structures: [cat] })
    const wentBackToNone = board('none', { structures: [cat] })
    const emptyList = board('empty', { structures: [] })
    expect(boardsWithoutStructure([fresh, shows, wentBackToNone, emptyList]).map((b) => b.id)).toEqual(['fresh', 'empty'])
  })

  it('applying it spreads the structure over the board’s columns', () => {
    const b = withStructureChosen(board('fresh'), 'heros-journey', ['c1', 'c2'])
    expect(b.structure).toBe('heros-journey')
    expect(b.structures![0].beats[0]).toMatchObject({ colStart: 'c1' })
  })
})

describe('👀 on a board with no structure', () => {
  const ctx: ShowContext = {
    board: {},
    hasColumnDates: false,
    hideDatesRow: false,
    hasDependsOn: false,
    hideDependsLines: false,
    hasCalendarRows: false,
    hideCalendarRows: false,
    hasManuscript: false,
    hasPlotRows: false,
    readOnly: false
  }
  const items = (c: ShowContext) => showSections(c).flatMap((s) => s.items)

  it('offers Story structure…, an action without a tick, that never counts as hidden', () => {
    const sections = showSections(ctx)
    expect(items(ctx)).toEqual([{ key: 'chooseStructure', label: 'Story structure…', shown: true, disabled: false, action: true }])
    expect(anyHidden(sections)).toBe(false)
  })

  it('is the show/hide switch once the board has one, and not there on a read-only project', () => {
    expect(items({ ...ctx, hasStructure: true }).map((i) => i.key)).toEqual(['structureRow'])
    expect(items({ ...ctx, readOnly: true })).toEqual([])
  })
})
