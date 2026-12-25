// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { Menu } from 'obsidian'
import type { BoardData } from '@shared/ipc'
import type { Board, Character, TimelineUnit } from '@shared/types'
import { shownStructure, type BoardStructure, type StructureBeat } from '@shared/structure'
import { movedBar, positionedBar, resizedBar } from '../../src/core/barInsets'
import {
  beatsMovedByHand,
  placedBeat,
  renamedBeat,
  respreadStructure,
  structureFromTemplate,
  structureTemplate,
  unplacedBeat,
  unplacedBeats,
  withBeat,
  withHint,
  withShownStructure
} from '../../src/core/structures'
import { BoardGrid, type GridHost } from '../../src/plugin/board/boardGrid'
import { BoardUi } from '../../src/plugin/board/boardUi'
import { installDomHelpers } from './obsidian-stub'

// #142: placing, moving and resizing beats, and their menus.

installDomHelpers()

const order = Array.from({ length: 10 }, (_, i) => `ch-${i + 1}`)
const timeline: TimelineUnit[] = order.map((id, i) => ({ id, label: `Chapter ${i + 1}`, order: i + 1 }))
const cat = (): BoardStructure => structureFromTemplate(structureTemplate('save-the-cat')!, order)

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
  structure: 'save-the-cat',
  structures: [cat()],
  ...extra
})

const beat = (extra: Partial<StructureBeat> = {}): StructureBeat & { colStart: string; colEnd: string } => ({
  id: 'b',
  label: 'B',
  colStart: 'ch-2',
  colEnd: 'ch-3',
  ...extra
})

describe('moving and resizing a beat', () => {
  it('moves the whole bar, keeping its length, in tenths of a column', () => {
    expect(movedBar(beat(), 300, order)).toEqual(beat({ colStart: 'ch-5', colEnd: 'ch-6' }))
    expect(movedBar(beat(), 50, order)).toEqual(beat({ colStart: 'ch-2', colEnd: 'ch-4', startAt: 50, endAt: 50 }))
    // 40% into ch-2 to the end of ch-3 is 1.6 columns long, so it ends 80% into ch-3.
    expect(movedBar(beat({ startAt: 40 }), -20, order)).toEqual(beat({ startAt: 20, endAt: 80 }))
  })

  it('stops at either end of the board', () => {
    expect(movedBar(beat(), -900, order)).toEqual(beat({ colStart: 'ch-1', colEnd: 'ch-2' }))
    expect(movedBar(beat(), 900, order)).toEqual(beat({ colStart: 'ch-9', colEnd: 'ch-10' }))
  })

  it('keeps everything else on the beat', () => {
    expect(movedBar(beat({ hint: 'h', act: 'a' }), 100, order)).toMatchObject({ hint: 'h', act: 'a', label: 'B' })
  })

  it('leaves a beat on a column that is gone where it is', () => {
    const gone = beat({ colStart: 'gone' })
    expect(movedBar(gone, 100, order)).toBe(gone)
  })

  it('resizes from either end, as a calendar bar does', () => {
    expect(resizedBar(beat(), 'end', 'ch-5', 50, order)).toEqual(beat({ colEnd: 'ch-5', endAt: 50 }))
    expect(resizedBar(beat(), 'start', 'ch-1', 30, order)).toEqual(beat({ colStart: 'ch-1', startAt: 30 }))
    // Never inside out: at least one step long.
    expect(resizedBar(beat(), 'end', 'ch-1', 0, order)).toEqual(beat({ colEnd: 'ch-2', endAt: 10 }))
  })

  it('takes exact insets from Position…', () => {
    expect(positionedBar(beat(), 20, 80)).toEqual(beat({ startAt: 20, endAt: 80 }))
    expect(positionedBar(beat({ colEnd: 'ch-2' }), 60, 40)).toEqual(beat({ colEnd: 'ch-2', startAt: 60, endAt: 70 }))
  })
})

describe('editing beats on a board', () => {
  it('changes one beat of the shown structure and nothing else', () => {
    const hero = structureFromTemplate(structureTemplate('heros-journey')!, order)
    const b = board({ structures: [cat(), hero] })
    const next = withBeat(b, 'catalyst', (x) => renamedBeat(x, 'Inciting incident'))
    expect(shownStructure(next)!.beats.find((x) => x.id === 'catalyst')!.label).toBe('Inciting incident')
    expect(next.structures![1]).toBe(hero)
    expect(shownStructure(next)!.beats.filter((x, i) => x !== shownStructure(b)!.beats[i]).map((x) => x.id)).toEqual(['catalyst'])
  })

  it('does nothing on a board showing no structure', () => {
    const b = board({ structure: undefined })
    expect(withBeat(b, 'catalyst', () => beat())).toBe(b)
    expect(withShownStructure(b, cat())).toBe(b)
  })

  it('keeps the old name when the new one is blank; a blank hint removes it', () => {
    expect(renamedBeat(beat(), '  ').label).toBe('B')
    expect(renamedBeat(beat(), ' New ').label).toBe('New')
    expect(withHint(beat({ hint: 'old' }), '  ')).not.toHaveProperty('hint')
    expect(withHint(beat(), ' New hint ').hint).toBe('New hint')
  })

  it('Remove from row takes the beat off the board; Place beat… puts it back where it usually falls', () => {
    const off = unplacedBeat(beat({ startAt: 30, endAt: 70, hint: 'h' }))
    expect(off).toEqual({ id: 'b', label: 'B', hint: 'h' })
    const catalyst = cat().beats.find((x) => x.id === 'catalyst')!
    expect(placedBeat('save-the-cat', unplacedBeat(catalyst), order)).toMatchObject({ colStart: 'ch-2', colEnd: 'ch-2' })
    // Not a built-in beat: the first column.
    expect(placedBeat('mine', off, order)).toEqual({ id: 'b', label: 'B', hint: 'h', colStart: 'ch-1', colEnd: 'ch-1' })
    expect(placedBeat('save-the-cat', off, [])).toBe(off)
  })

  it('offers the beats not on the board, unplaced or on a column that is gone', () => {
    const s = cat()
    s.beats[0] = unplacedBeat(s.beats[0])
    s.beats[1] = { ...s.beats[1], colStart: 'gone' }
    expect(unplacedBeats(s, order).map((b) => b.id)).toEqual(['opening-image', 'theme-stated'])
  })

  it('Spread beats asks first only when a beat sits elsewhere than it would put it', () => {
    expect(beatsMovedByHand(cat(), order)).toBe(false)
    const moved = cat()
    moved.beats[3] = movedBar(moved.beats[3] as ReturnType<typeof beat>, 200, order)
    expect(beatsMovedByHand(moved, order)).toBe(true)
    // A rename alone isn't a move.
    const renamed = cat()
    renamed.beats[3] = renamedBeat(renamed.beats[3], 'X')
    expect(beatsMovedByHand(renamed, order)).toBe(false)
    expect(beatsMovedByHand(respreadStructure(moved, order), order)).toBe(false)
  })
})

describe('the beat and row menus', () => {
  type Shown = { entries: { title: string; disabled: boolean; click: () => void }[] }
  const shown = (Menu as unknown as { shown: Shown[] }).shown
  const hero: Character = { id: 'zoe', type: 'character', name: 'Zoe', colour: '#3366cc' }

  const draw = (b: Board, extra: Partial<GridHost> = {}) => {
    const saved: Board[] = []
    const calls: string[] = []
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
      hideStructureRow: (id: string) => calls.push(`hide:${id}`),
      editBoard: (id: string) => calls.push(`edit:${id}`),
      dependsLines: () => true,
      calendars: () => [],
      dateCalendars: () => [],
      saveBoard: (next: Board) => saved.push(next),
      askText: async () => 'Inciting incident',
      askPosition: async () => ({ startAt: 20, endAt: 60 }),
      confirm: async () => true,
      ...extra
    } as unknown as GridHost
    const grid = new BoardGrid(host, gridHost, new BoardUi())
    grid.setData({ board: b, characters: [hero], timeline, colGroups: [], notes: [], views: [], problems: [] } as unknown as BoardData)
    const beatEl = (label: string) => [...host.querySelectorAll('.structure-beat')].find((n) => n.textContent === label)!
    const rightClick = (node: Element) => {
      node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 20 }))
      return shown.at(-1)!
    }
    return { host, saved, calls, beatEl, rightClick, done: () => grid.destroy() }
  }
  const titles = (m: Shown) => m.entries.map((e) => e.title)
  const click = (m: Shown, title: string) => m.entries.find((e) => e.title === title)!.click()

  it('a beat’s menu: its own items, then the row’s', () => {
    const v = draw(board())
    expect(titles(v.rightClick(v.beatEl('Catalyst')))).toEqual(['Rename…', 'Edit hint…', 'Position…', 'Remove from row', 'Place beat…', 'Spread beats', 'Change structure…', 'Hide'])
    v.done()
  })

  it('renames, positions and removes a beat', async () => {
    const v = draw(board())
    const after = (i: number) => shownStructure(v.saved[i])!.beats.find((b) => b.id === 'catalyst')!
    click(v.rightClick(v.beatEl('Catalyst')), 'Rename…')
    await vi.waitFor(() => expect(v.saved).toHaveLength(1))
    expect(after(0).label).toBe('Inciting incident')
    click(v.rightClick(v.beatEl('Catalyst')), 'Position…')
    await vi.waitFor(() => expect(v.saved).toHaveLength(2))
    expect(after(1)).toMatchObject({ colStart: 'ch-2', colEnd: 'ch-2', startAt: 20, endAt: 60 })
    click(v.rightClick(v.beatEl('Catalyst')), 'Remove from row')
    expect(after(2)).not.toHaveProperty('colStart')
    v.done()
  })

  it('places a beat that is off the board from a second menu', async () => {
    const s = cat()
    s.beats = s.beats.map((b) => (b.id === 'midpoint' ? unplacedBeat(b) : b))
    const v = draw(board({ structures: [s] }))
    const menu = v.rightClick(v.host.querySelector('.structure-beats-head')!)
    expect(titles(menu)).toEqual(['Place beat… (1)', 'Spread beats', 'Change structure…', 'Hide'])
    click(menu, 'Place beat… (1)')
    await vi.waitFor(() => expect(shown.at(-1)).not.toBe(menu))
    expect(titles(shown.at(-1)!)).toEqual(['Midpoint'])
    click(shown.at(-1)!, 'Midpoint')
    expect(shownStructure(v.saved[0])!.beats.find((b) => b.id === 'midpoint')).toMatchObject({ colStart: 'ch-6', colEnd: 'ch-6' })
    v.done()
  })

  it('Place beat… is off when every beat is on the board', () => {
    const v = draw(board())
    expect(v.rightClick(v.host.querySelector('.structure-beats-head')!).entries[0]).toMatchObject({ title: 'Place beat…', disabled: true })
    v.done()
  })

  it('Spread beats asks first when beats were moved, and not otherwise', async () => {
    const confirm = vi.fn(async () => false)
    const moved = cat()
    moved.beats[3] = movedBar(moved.beats[3] as ReturnType<typeof beat>, 200, order)
    const v = draw(board({ structures: [moved] }), { confirm } as Partial<GridHost>)
    click(v.rightClick(v.host.querySelector('.structure-beats-head')!), 'Spread beats')
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce())
    expect(v.saved).toHaveLength(0)
    v.done()

    const w = draw(board(), { confirm } as Partial<GridHost>)
    click(w.rightClick(w.host.querySelector('.structure-beats-head')!), 'Spread beats')
    await vi.waitFor(() => expect(w.saved).toHaveLength(1))
    expect(confirm).toHaveBeenCalledOnce()
    w.done()
  })

  it('Change structure… opens Edit board; Hide hides the rows; an empty cell opens the row menu', () => {
    const v = draw(board())
    click(v.rightClick(v.host.querySelector('.structure-acts-head')!), 'Change structure…')
    click(v.rightClick(v.host.querySelector('.structure-cell')!), 'Hide')
    expect(v.calls).toEqual(['edit:main', 'hide:main'])
    v.done()
  })

  it('dragging a beat moves it, dragging its end resizes it, and a click changes nothing', () => {
    const v = draw(board())
    // The row headers are 170px wide and columns 160px (zoom 1); Catalyst sits on Chapter 2.
    const x = (col: number, pct: number) => 170 + col * 160 + (pct / 100) * 160
    const drag = (target: Element, from: number, to: number) => {
      target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: from, clientY: 5 }))
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: to, clientY: 5 }))
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: to, clientY: 5 }))
    }
    const catalyst = (i: number) => shownStructure(v.saved[i])!.beats.find((b) => b.id === 'catalyst')!

    drag(v.beatEl('Catalyst'), x(1, 50), x(3, 50))
    expect(v.saved).toHaveLength(1)
    expect(catalyst(0)).toMatchObject({ colStart: 'ch-4', colEnd: 'ch-4' })
    expect(catalyst(0)).not.toHaveProperty('startAt')

    drag(v.beatEl('Catalyst').querySelector('.resize-handle.right')!, x(2, 0), x(4, 30))
    expect(catalyst(1)).toMatchObject({ colStart: 'ch-2', colEnd: 'ch-5', endAt: 30 })

    drag(v.beatEl('Catalyst'), x(1, 50), x(1, 50))
    expect(v.saved).toHaveLength(2)
    v.done()
  })

  it('beats can be dragged from their body and ends; acts and a read-only board can’t', () => {
    const v = draw(board())
    expect(v.beatEl('Catalyst').classList.contains('movable')).toBe(true)
    expect(v.beatEl('Catalyst').querySelectorAll('.resize-handle')).toHaveLength(2)
    expect(v.host.querySelector('.structure-act .resize-handle, .structure-act.movable')).toBeNull()
    v.done()
    const ro = draw(board(), { readOnly: true } as Partial<GridHost>)
    expect(ro.host.querySelector('.structure-beat.movable, .structure-beat .resize-handle')).toBeNull()
    expect(ro.rightClick(ro.beatEl('Catalyst')).entries.filter((e) => !e.disabled).map((e) => e.title)).toEqual(['Hide'])
    ro.done()
  })
})
