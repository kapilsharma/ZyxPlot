// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { BoardData } from '@shared/ipc'
import type { Board, Character, ColumnGroup, TimelineUnit } from '@shared/types'
import { MANUSCRIPT_ROW_ID } from '@shared/types'
import type { BoardStructure } from '@shared/structure'
import { buildBoardLayout } from '@renderer/components/board/grid-utils'
import { structureFromTemplate, structureTemplate } from '../../src/core/structures'
import { ACT_COLORS, actTip, beatTip, structureBarColors, structureRowNames } from '../../src/plugin/board/structureRow'
import { showSections, type ShowContext } from '../../src/plugin/board/showMenu'
import { BoardGrid, type GridHost } from '../../src/plugin/board/boardGrid'
import { BoardUi } from '../../src/plugin/board/boardUi'
import { PALETTE } from '../../src/plugin/cardColor'
import { installDomHelpers } from './obsidian-stub'

// #141: the story structure's Acts and Beats rows on the board.

installDomHelpers()

const board = (extra: Partial<Board> = {}): Board => ({
  id: 'main',
  name: 'Main',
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

const timeline: TimelineUnit[] = Array.from({ length: 10 }, (_, i) => ({ id: `ch-${i + 1}`, label: `Chapter ${i + 1}`, order: i + 1 }))
const ids = timeline.map((u) => u.id)
const hero: Character = { id: 'zoe', type: 'character', name: 'Zoe', colour: '#3366cc' }
const earth: Character = { id: 'earth', type: 'character', name: 'Earth', colour: '#33aa33', rowKind: 'plot', calendarRow: true } as Character

const cat = (): BoardStructure => structureFromTemplate(structureTemplate('save-the-cat')!, ids)
const oneLevel = (): BoardStructure => ({
  id: 'three',
  name: 'Three beats',
  acts: [],
  beats: [
    { id: 'a', label: 'A', colStart: 'ch-1', colEnd: 'ch-3' },
    { id: 'b', label: 'B', colStart: 'ch-4', colEnd: 'ch-7' }
  ]
})

const kinds = (structure: BoardStructure | null, extra: Partial<Board> = {}, chars: Character[] = [hero, earth]) =>
  buildBoardLayout(board(extra), chars, timeline, [], [], 0, true, null, structure).rows.lines.map((l) =>
    l.kind === 'row' ? l.char.id : l.kind
  )

describe('where the structure rows go', () => {
  it('after the calendar rows and before the Manuscript row: Dates → calendar → Acts → Beats → Manuscript', () => {
    expect(kinds(cat())).toEqual(['dates', 'earth', 'acts', 'beats', 'manuscript', 'zoe'])
  })

  it('only a Beats row for a one-level structure', () => {
    expect(kinds(oneLevel())).toEqual(['dates', 'earth', 'beats', 'manuscript', 'zoe'])
  })

  it('no Acts row while no act has a beat on the board', () => {
    const s = structureFromTemplate(structureTemplate('save-the-cat')!, [])
    expect(kinds(s)).toEqual(['dates', 'earth', 'beats', 'manuscript', 'zoe'])
  })

  it('a board without a structure draws exactly as before', () => {
    expect(kinds(null)).toEqual(['dates', 'earth', 'manuscript', 'zoe'])
    const plain = buildBoardLayout(board(), [hero, earth], timeline, [], [], 0, true, null)
    expect(plain.structure).toBeNull()
    expect(buildBoardLayout(board(), [hero, earth], timeline, [], [], 0, true, null, null)).toEqual(plain)
  })

  it('keeps every card on its own row', () => {
    const card = { id: 'c1', noteUid: 'n_1', rowId: 'zoe', colStart: 'ch-2', colEnd: 'ch-2' }
    const ms = { id: 'm1', noteUid: 'n_2', rowId: MANUSCRIPT_ROW_ID, colStart: 'ch-1', colEnd: 'ch-1', cell: { kind: 'unit' as const, id: 'ch-1' } }
    const l = buildBoardLayout(board({ cards: [card, ms] }), [hero, earth], timeline, [], [], 0, true, null, cat())
    const lineOf = (id: string) => l.rows.lines[l.fullCards.find((pc) => pc.card.id === id)!.lineIndex].kind
    expect(lineOf('c1')).toBe('row')
    expect(lineOf('m1')).toBe('manuscript')
  })
})

describe('placing the bars', () => {
  const layout = (structure: BoardStructure, extra: Partial<Board> = {}, colGroups: ColumnGroup[] = [], units = timeline) =>
    buildBoardLayout(board(extra), [hero], units, [], colGroups, null, false, null, structure).structure!

  it('puts each beat on its columns, coloured by its act', () => {
    const s = layout(cat())
    const fun = s.beats.find((b) => b.id === 'fun-and-games')!
    expect(fun).toMatchObject({ label: 'Fun and Games', actIndex: 1, startSlot: 2, endSlot: 4, startFrac: 0, endFrac: 1 })
    expect(fun.hint).toBeTruthy()
    expect(s.beats).toHaveLength(15)
  })

  it('draws each act from its first beat to its last', () => {
    expect(layout(cat()).acts.map((a) => [a.id, a.startSlot, a.endSlot])).toEqual([
      ['act-1', 0, 1],
      ['act-2a', 2, 5],
      ['act-2b', 5, 7],
      ['act-3', 8, 9]
    ])
  })

  it('keeps a beat’s insets, and an act’s taken from its beats', () => {
    const s = oneLevel()
    s.acts = [{ id: 'x', label: 'X' }]
    s.beats = [{ id: 'a', label: 'A', act: 'x', colStart: 'ch-2', colEnd: 'ch-3', startAt: 40, endAt: 60 }]
    const l = layout(s)
    expect(l.beats[0]).toMatchObject({ startSlot: 1, endSlot: 2, startFrac: 0.4, endFrac: 0.6 })
    expect(l.acts[0]).toMatchObject({ startSlot: 1, endSlot: 2, startFrac: 0.4, endFrac: 0.6 })
  })

  it('stacks overlapping beats, and the Beats line grows to fit', () => {
    const l = buildBoardLayout(board(), [hero], timeline, [], [], null, false, null, cat())
    // Set-up, Theme Stated and Opening Image share the first column; Fun and Games overlaps B Story.
    expect(Math.max(...l.structure!.beats.map((b) => b.stackIndex))).toBeGreaterThan(0)
    expect(l.stackDepth.get(l.structure!.beatsLine)).toBeGreaterThan(1)
  })

  it('leaves out a beat that is unplaced, on a column that is gone, or on hidden columns only', () => {
    const s = oneLevel()
    s.beats.push({ id: 'c', label: 'C' }, { id: 'd', label: 'D', colStart: 'gone', colEnd: 'ch-2' })
    expect(layout(s).beats.map((b) => b.id)).toEqual(['a', 'b'])
    expect(layout(s, { hiddenCols: ['ch-1', 'ch-2', 'ch-3'] }).beats.map((b) => b.id)).toEqual(['b'])
  })

  it('shrinks a beat to the columns still shown, without insets at a hidden end', () => {
    const s = oneLevel()
    s.beats = [{ id: 'a', label: 'A', colStart: 'ch-1', colEnd: 'ch-3', startAt: 50 }]
    expect(layout(s, { hiddenCols: ['ch-1'] }).beats[0]).toMatchObject({ startSlot: 0, endSlot: 1, startFrac: 0 })
  })

  it('runs a beat across a folded column group instead of folding into it', () => {
    const groups: ColumnGroup[] = [{ id: 'part-1', type: 'colgroup', label: 'Part One', order: 1 }]
    const units: TimelineUnit[] = [
      { id: 'ch-1', label: 'Chapter 1', order: 1, parent: 'part-1' },
      { id: 'ch-2', label: 'Chapter 2', order: 2, parent: 'part-1' },
      { id: 'ch-3', label: 'Chapter 3', order: 3 },
      { id: 'ch-4', label: 'Chapter 4', order: 4 }
    ]
    const s = oneLevel()
    s.beats = [{ id: 'a', label: 'A', colStart: 'ch-2', colEnd: 'ch-3', startAt: 50 }]
    // The folded Part One is slot 0, Chapter 3 slot 1.
    expect(layout(s, { collapsedColGroups: ['part-1'] }, groups, units).beats[0]).toMatchObject({ startSlot: 0, endSlot: 1, startFrac: 0, endFrac: 1 })
  })
})

describe('colours, names and tips', () => {
  it('a solid colour per act, in order, and a lighter tint of it for its beats', () => {
    expect(structureBarColors(0, 'act', 'light').fill).toBe(PALETTE[ACT_COLORS[0]].light)
    expect(structureBarColors(1, 'act', 'dark').fill).toBe(PALETTE[ACT_COLORS[1]].dark)
    expect(structureBarColors(0, 'beat', 'light').fill).not.toBe(structureBarColors(0, 'act', 'light').fill)
    expect(structureBarColors(ACT_COLORS.length, 'act', 'light')).toEqual(structureBarColors(0, 'act', 'light'))
    expect(structureBarColors(-1, 'act', 'light').fill).toBe(PALETTE.grey.light)
  })

  it('names the rows: the structure’s short name on top, Beats under acts', () => {
    expect(structureRowNames(cat(), true)).toEqual({ acts: 'Save the Cat', beats: 'Beats' })
    expect(structureRowNames(structureFromTemplate(structureTemplate('heros-journey')!, ids), true).acts).toBe("Hero's Journey")
    expect(structureRowNames(oneLevel(), false).beats).toBe('Three beats')
    // A name that is all brackets keeps them.
    expect(structureRowNames({ ...oneLevel(), name: '(mine)' }, false).beats).toBe('(mine)')
  })

  it('a beat’s tip is its name and hint; an act’s, its name and beats', () => {
    expect(beatTip({ label: 'Catalyst', hint: 'It begins.' })).toBe('Catalyst\n\nIt begins.')
    expect(beatTip({ label: 'Catalyst' })).toBe('Catalyst')
    expect(actTip(cat(), 'act-3')).toBe('Act 3\n\nBreak into Three, Finale, Final Image')
  })
})

describe('the show/hide menu', () => {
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
  const items = (c: ShowContext) => showSections(c).flatMap((s) => s.items.map((i) => `${i.label}:${i.shown}`))

  it('has a Story structure switch only when the board shows one; otherwise Story structure… (#147)', () => {
    expect(items(ctx)).toEqual(['Story structure…:true'])
    expect(items({ ...ctx, hasStructure: true })).toEqual(['Story structure:true'])
    expect(items({ ...ctx, hasStructure: true, hideStructureRow: true })).toEqual(['Story structure:false'])
  })
})

describe('drawing the rows', () => {
  const draw = (b: Board, shown = true) => {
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
      structureRow: () => shown,
      dependsLines: () => true,
      calendars: () => [],
      dateCalendars: () => []
    } as unknown as GridHost
    const grid = new BoardGrid(host, gridHost, new BoardUi())
    grid.setData({ board: b, characters: [hero], timeline, colGroups: [], notes: [], views: [], problems: [] } as unknown as BoardData)
    return { host, done: () => grid.destroy() }
  }

  it('draws a header, the act and beat bars, and no clickable cells', () => {
    const { host, done } = draw(board({ structure: 'save-the-cat', structures: [cat()] }))
    expect(host.querySelector('.structure-acts-head')?.textContent).toContain('Save the Cat')
    expect(host.querySelector<HTMLElement>('.structure-acts-head')?.title).toContain('Save the Cat (15 beats)')
    expect(host.querySelector('.structure-beats-head')?.textContent).toContain('Beats')
    expect(host.querySelectorAll('.structure-act')).toHaveLength(4)
    expect(host.querySelectorAll('.structure-beat')).toHaveLength(15)
    expect([...host.querySelectorAll('.structure-beat')].map((n) => n.textContent)).toContain('Catalyst')
    expect(host.querySelector('.structure-cell[data-row], .structure-cell[data-col]')).toBeNull()
    done()
  })

  it('says so when no beat is on the board', () => {
    const empty = structureFromTemplate(structureTemplate('heros-journey')!, [])
    const { host, done } = draw(board({ structure: 'heros-journey', structures: [empty] }))
    expect(host.querySelector('.structure-empty')?.textContent).toBe('No beats on the board yet: right-click here → Spread beats.')
    expect(host.querySelector('.structure-acts-head')).toBeNull()
    done()
  })

  it('draws nothing when hidden, or with no structure shown', () => {
    for (const b of [board({ structure: 'save-the-cat', structures: [cat()] }), board({ structures: [cat()] })]) {
      const { host, done } = draw(b, b.structure === undefined)
      expect(host.querySelector('.structure-bar, .structure-head')).toBeNull()
      done()
    }
  })
})
