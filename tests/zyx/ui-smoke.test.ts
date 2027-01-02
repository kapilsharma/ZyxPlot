// @vitest-environment jsdom
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { DEFAULT_SETTINGS } from '@shared/config'
import { cardStatuses } from '@shared/cardStatus'
import { manuscriptLevel } from '@shared/manuscript'
import { registerIpc, disposeIpc } from '@main/ipc'
import { api } from '../../src/storyline/preload'
import { ProjectStore } from '../../src/plugin/store'
import { BoardGrid, type GridHost } from '../../src/plugin/board/boardGrid'
import { BoardUi } from '../../src/plugin/board/boardUi'
import { CalendarBoard } from '../../src/plugin/board/calendarBoard'
import { renderFilterBar } from '../../src/plugin/board/filterBar'
import { CharactersView } from '../../src/plugin/views/charactersView'
import { TimelineView } from '../../src/plugin/views/timelineView'
import { FamilyView } from '../../src/plugin/views/familyView'
import { BoardView } from '../../src/plugin/board/boardView'
import { installDomHelpers } from './obsidian-stub'
import { loadSettings } from '../../src/plugin/settings'
import { groupDates } from '../../src/core/columnDates'
import { words } from '../../src/plugin/words'
import { Menu } from 'obsidian'
import { EXAMPLES_DIR, hasStoryLine } from './storyline-examples'

/**
 * Smoke test for the views, in jsdom: open a StoryLine example through the real
 * store and IPC handlers, render the board, the filter bar and the project
 * views, and make an edit. jsdom does no layout, so the grid renders every row
 * and column (its "unmeasured" path).
 */

installDomHelpers()
let root = ''

beforeAll(() => {
  registerIpc()
})
afterAll(() => {
  disposeIpc()
  if (root) rmSync(root, { recursive: true, force: true })
})

function gridHost(store: ProjectStore, opened: string[]): GridHost {
  return {
    get readOnly() {
      return store.readOnly
    },
    settings: () => DEFAULT_SETTINGS,
    statuses: () => cardStatuses(store.snapshot!.project),
    places: () => store.snapshot!.places,
    newPlace: (boardId, noteId) => opened.push(`new-place:${boardId}/${noteId}`),
    manuscriptLevel: () => manuscriptLevel(store.snapshot!.project),
    words: () => words(store.snapshot!.project),
    saveBoard: (b) => void store.mutate((r) => api.saveBoard(r, b)),
    saveBoardView: (b) => void store.mutateView((r) => api.saveBoard(r, b)),
    get canChangeView() {
      return !store.newerVersion
    },
    createCard: (input) => store.mutate((r) => api.createCard(r, input)),
    updateCard: (boardId, card) => void store.mutate((r) => api.updateCard(r, boardId, card)),
    deleteCard: (boardId, id) => void store.mutate((r) => api.deleteCard(r, boardId, id)),
    deleteCardAndNote: (boardId, noteId) => void store.mutate((r) => api.deleteNote(r, boardId, noteId)),
    openNote: (_b, id) => opened.push(id),
    saveNote: async (boardId, noteId, patch) => {
      const full = await api.getNote(store.root, boardId, noteId)
      await store.mutate((r) => api.saveNote(r, boardId, { ...full, ...patch }))
    },
    editHoverText: (boardId, noteId) => opened.push(`hover:${boardId}/${noteId}`),
    openEntityNote: (_b, kind, id) => opened.push(`${kind}:${id}`),
    calendars: () => store.calendars,
    dateCalendars: () => [],
    editCardDate: (boardId, noteId) => opened.push(`date:${boardId}/${noteId}`),
    hideCalendarRows: () => false,
    datesRow: () => true,
    placeRow: () => true,
    structureRow: () => true,
    hideStructureRow: () => {},
    editBoard: () => {},
    askPosition: async () => ({ startAt: 60, endAt: 30 }),
    dependsLines: () => true,
    editDependsOn: (boardId, noteId) => opened.push(`depends:${boardId}/${noteId}`),
    editColumnDate: (boardId, kind, id) => opened.push(`column-date:${boardId}/${kind}/${id}`),
    // Moves to the last row, starting at the last column (#48).
    chooseCardSpan: async (opts) => ({ first: opts.first, last: opts.last }),
    chooseCardPlace: async (opts) => ({ row: opts.rows[opts.rows.length - 1].id, col: opts.cols[opts.cols.length - 1].id }),
    swappedHeadWidth: () => undefined,
    saveSwappedHeadWidth: (_b, w) => opened.push(`head-width:${w}`),
    copyLink: (_b, target, how) => opened.push(`copy:${how}:${JSON.stringify(target)}`),
    chooseImage: (_b, id, current) => opened.push(`image:${id}:${current ?? ''}`),
    resolveAsset: (_b, src) => `app://${src}`,
    askText: async () => 'A new card',
    confirm: async () => true,
    choose: async () => null
  }
}

const pluginStub = { prefs: loadSettings(undefined), forms: {}, notes: {}, onStoreChange: () => () => {}, ensureStore: async () => null }

describe.skipIf(!hasStoryLine)('views render a StoryLine project (jsdom smoke test)', { timeout: 60_000 }, () => {
  let store: ProjectStore

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'zyx-ui-'))
    cpSync(join(EXAMPLES_DIR, 'thettana'), root, { recursive: true })
    store = new ProjectStore(root, false)
    await store.open()
  })

  it('renders the board grid: headers, rows and every card', () => {
    const data = store.board(null)!
    const host = document.createElement('div')
    document.body.append(host)
    const grid = new BoardGrid(host, gridHost(store, []), new BoardUi())
    grid.setData(data)
    const el = host.querySelector('.board-grid')!
    expect(el).not.toBeNull()
    expect(el.querySelectorAll('.col-head').length).toBeGreaterThan(0)
    expect(el.querySelectorAll('.row-head').length).toBeGreaterThan(0)
    // Every card on a visible row is drawn (nothing is collapsed in the example).
    expect(el.querySelectorAll('.board-card').length).toBeGreaterThan(0)
    grid.destroy()
  })

  it('draws a swapped board as the same grid transposed, and swaps back (#42)', () => {
    const data = store.board(null)!
    const host = document.createElement('div')
    document.body.append(host)
    const grid = new BoardGrid(host, gridHost(store, []), new BoardUi())
    grid.setData(data)
    const place = (sel: string): { row: string; col: string }[] =>
      [...host.querySelectorAll<HTMLElement>(sel)].map((e) => ({ row: e.style.gridRow, col: e.style.gridColumn }))
    const before = { cards: place('.board-card'), heads: place('.row-head'), cols: place('.col-head') }
    const template = (host.querySelector('.board-grid') as HTMLElement).style

    grid.setSwapped(true)
    const el = host.querySelector<HTMLElement>('.board-grid')!
    expect(el.classList.contains('swapped')).toBe(true)
    // Every card, character header and chapter header trades its row and column.
    const flip = (list: { row: string; col: string }[]) => list.map(({ row, col }) => ({ row: col, col: row }))
    expect(place('.board-card')).toEqual(flip(before.cards))
    expect(place('.row-head')).toEqual(flip(before.heads))
    expect(place('.col-head')).toEqual(flip(before.cols))
    // Characters keep a card's width and chapters a row's height: the sizes don't transpose.
    expect(el.style.gridTemplateRows).toMatch(/^56px( 66px)+$/)
    expect(el.style.gridTemplateColumns).toContain('160px')
    // A card's fixed size runs across its column.
    const card = host.querySelector<HTMLElement>('.board-card')!
    expect(card.style.width).toBe('144px')
    expect(card.style.height).toBe('')
    // The header drag sits on the chapter-name column (#43).
    expect(host.querySelector('.header-resize')!.getAttribute('title')).toContain('chapter names')

    grid.setSwapped(false)
    expect(host.querySelector('.board-grid')!.classList.contains('swapped')).toBe(false)
    expect(place('.board-card')).toEqual(before.cards)
    expect((host.querySelector('.board-grid') as HTMLElement).style.gridTemplateColumns).toBe(template.gridTemplateColumns)
    expect(host.querySelector('.header-resize')).not.toBeNull()
    grid.destroy()
  })

  it('opens a note when a card is clicked, and collapses a column group', async () => {
    const opened: string[] = []
    const data = store.board(null)!
    const host = document.createElement('div')
    const ui = new BoardUi()
    const grid = new BoardGrid(host, gridHost(store, opened), ui)
    grid.setData(data)
    const card = host.querySelector<HTMLElement>('.board-card')!
    card.click()
    expect(opened.length).toBe(1)

    // Revision mode masks every card title.
    ui.setRevising(true)
    grid.render()
    expect(host.querySelectorAll('.board-card.masked').length).toBe(host.querySelectorAll('.board-card').length)
    ui.setRevising(false)
    grid.render()

    const chevron = host.querySelector<HTMLButtonElement>('.col-group-head .chevron')
    if (chevron) {
      const unsub = store.subscribe(() => grid.setData(store.board(null)))
      chevron.click()
      await vi.waitFor(() => expect(store.board(null)!.board.collapsedColGroups.length).toBe(1))
      expect(host.querySelectorAll('.collapsed-cell').length).toBeGreaterThan(0)
      unsub()
    }
    grid.destroy()
  })

  it('creates a card by clicking an empty cell', async () => {
    // The previous test collapsed a column group; open them all again.
    const b = store.board(null)!.board
    await store.mutate((r) => api.saveBoard(r, { ...b, collapsedColGroups: [] }))
    const data = store.board(null)!
    const before = data.board.cards.length
    const host = document.createElement('div')
    const grid = new BoardGrid(host, gridHost(store, []), new BoardUi())
    const unsub = store.subscribe(() => grid.setData(store.board(null)))
    grid.setData(data)
    const cell = host.querySelector<HTMLElement>('.cell[data-row][data-col]')!
    cell.click()
    await vi.waitFor(() => expect(store.board(null)!.board.cards.length).toBe(before + 1))
    expect(store.board(null)!.notes.some((n) => n.title === 'A new card')).toBe(true)
    unsub()
    grid.destroy()
  })

  it('makes room for image cards, expanded cards and names on a swapped board (#43)', async () => {
    const data = store.board(null)!
    const host = document.createElement('div')
    document.body.append(host)
    const ui = new BoardUi()
    const widths: Record<string, number> = {}
    const gh = { ...gridHost(store, []), swappedHeadWidth: (b: string) => widths[b], saveSwappedHeadWidth: () => {} }
    const grid = new BoardGrid(host, gh, ui)
    grid.setSwapped(true)
    grid.setData(data)
    const rows = (): string[] => (host.querySelector('.board-grid') as HTMLElement).style.gridTemplateRows.match(/minmax\([^)]*\)|\S+/g)!

    // An image card: its chapter row grows to the image card's height, and it is drawn with its image.
    const target = data.board.cards[0]
    const note = data.notes.find((n) => n.uid === target.noteUid)!
    const withImage = { ...data, notes: data.notes.map((n) => (n === note ? { ...n, image: 'assets/x.png' } : n)) }
    grid.setData(withImage)
    expect(host.querySelector('.board-card.image-card')).not.toBeNull()
    const sizes = rows().slice(1).map((r) => parseFloat(r))
    expect(Math.max(...sizes)).toBeGreaterThan(66)
    grid.setData(data)
    expect(rows().slice(1).every((r) => r === '66px')).toBe(true)

    // An expanded card: its chapter rows become auto rows, measured after layout.
    ui.toggle(target.id)
    grid.render()
    expect(rows().some((r) => r.startsWith('minmax(66px, auto)'))).toBe(true)
    ui.toggle(target.id)

    // An expanded name: the name row grows instead of the character's column.
    const charId = host.querySelector<HTMLElement>('.row-head[data-rowid]')!.dataset.rowid!
    const colsBefore = (host.querySelector('.board-grid') as HTMLElement).style.gridTemplateColumns
    ui.toggleRow(charId)
    grid.render()
    expect(rows()[0]).toBe('minmax(56px, auto)')
    expect((host.querySelector('.board-grid') as HTMLElement).style.gridTemplateColumns).toBe(colsBefore)
    ui.toggleRow(charId)

    // The chapter-name column takes the saved width.
    widths[data.board.id] = 240
    grid.render()
    expect((host.querySelector('.board-grid') as HTMLElement).style.gridTemplateColumns).toMatch(/(^| )240px /)
    grid.destroy()
  })

  it('creates a card from an empty cell on a swapped board (#42)', async () => {
    const data = store.board(null)!
    const before = data.board.cards.length
    const host = document.createElement('div')
    const grid = new BoardGrid(host, gridHost(store, []), new BoardUi())
    const unsub = store.subscribe(() => grid.setData(store.board(null)))
    grid.setSwapped(true)
    grid.setData(data)
    host.querySelector<HTMLElement>('.cell[data-row][data-col]')!.click()
    await vi.waitFor(() => expect(store.board(null)!.board.cards.length).toBe(before + 1))
    unsub()
    grid.destroy()
  })

  it('sets a card’s status and % complete from its right-click menu (StoryLine #234)', async () => {
    const opened: string[] = []
    const data = store.board(null)!
    const host = document.createElement('div')
    const grid = new BoardGrid(host, gridHost(store, opened), new BoardUi())
    grid.setData(data)
    const cardEl = host.querySelector<HTMLElement>('.board-card')!
    // Clicking the card says which note it is.
    cardEl.click()
    const noteId = opened[0]
    const noteOf = () => store.board(null)!.notes.find((n) => n.id === noteId)!
    const body = (await api.getNote(store.root, data.board.id, noteId)).body
    // Redraw on save, as the board view does, so the menu reads the saved values.
    const unsub = store.subscribe(() => grid.setData(store.board(null)))
    const status = cardStatuses(store.snapshot!.project).at(-1)!
    // The stub records every menu shown (tests/zyx/obsidian-stub.ts).
    type Shown = { entries: { title: string; checked: boolean | null; click: () => void }[] }
    const shown = (Menu as unknown as { shown: Shown[] }).shown
    const pick = async (item: string, choice: string): Promise<void> => {
      host.querySelector('.board-card')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 20 }))
      const menu = shown.at(-1)!
      menu.entries.find((e) => e.title === item)!.click()
      await vi.waitFor(() => expect(shown.at(-1)).not.toBe(menu))
      shown.at(-1)!.entries.find((e) => e.title.endsWith(choice))!.click()
    }

    cardEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    const hoverItem = noteOf().hover ? 'Edit hover text…' : 'Add hover text…'
    expect(shown.at(-1)!.entries.map((e) => e.title)).toEqual([
      'Open note',
      'Copy path',
      'Copy path to heading…',
      'Copy web link',
      'Status…',
      'Complete…',
      'Place…',
      'Colour…',
      noteOf().date ? 'Date…' : 'Set date…',
      'Choose image…',
      'Move card…',
      'Columns…',
      hoverItem,
      'Delete card'
    ])

    // Copy path (#37): the menu asks the host for a link to this card.
    shown.at(-1)!.entries.find((e) => e.title === 'Copy path')!.click()
    const cardId = data.board.cards.find((c) => c.noteUid === noteOf().uid)!.id
    expect(opened.at(-1)).toBe(`copy:path:${JSON.stringify({ kind: 'card', cardId })}`)
    cardEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))

    // Hover text (#13): the menu item asks the host, which saves it on the note.
    shown.at(-1)!.entries.find((e) => e.title === hoverItem)!.click()
    expect(opened.at(-1)).toBe(`hover:${data.board.id}/${noteId}`)

    await pick('Complete…', '60%')
    await vi.waitFor(() => expect(noteOf().progress).toBe(60))
    await pick('Complete…', '60%')
    // The list ticks where the note is now.
    expect(shown.at(-1)!.entries.filter((e) => e.checked).map((e) => e.title)).toEqual(['60%'])
    await pick('Complete…', 'Not tracked')
    await vi.waitFor(() => expect(noteOf().progress).toBeUndefined())

    await pick('Status…', status.label)
    await vi.waitFor(() => expect(noteOf().status).toBe(status.id))
    // The body is kept: the save starts from the full note.
    expect((await api.getNote(store.root, data.board.id, noteId)).body).toBe(body)
    await pick('Status…', 'No status')
    await vi.waitFor(() => expect(noteOf().status).toBeUndefined())

    // What the hover text editor saves (#13): set shows the ℹ️ icon, empty removes it.
    const saveHover = async (hover: string | undefined): Promise<void> => {
      const full = await api.getNote(store.root, data.board.id, noteId)
      await store.mutate((r) => api.saveNote(r, data.board.id, { ...full, hover }))
    }
    const icon = () => host.querySelector('.board-card .card-hover-icon')
    await saveHover('Ana lies.\nSets up chapter 12.')
    await vi.waitFor(() => expect(noteOf().hover).toBe('Ana lies.\nSets up chapter 12.'))
    expect(icon()).not.toBeNull()
    host.querySelector('.board-card')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    expect(shown.at(-1)!.entries.map((e) => e.title)).toContain('Edit hover text…')
    await saveHover(undefined)
    await vi.waitFor(() => expect(noteOf().hover).toBeUndefined())
    expect(icon()).toBeNull()
    expect((await api.getNote(store.root, data.board.id, noteId)).body).toBe(body)
    unsub()
    grid.destroy()
  })

  it('moves a card with Move card…, without dragging (#48)', async () => {
    const data = store.board(null)!
    const host = document.createElement('div')
    let chosen: { row: string; col: string } | null = null
    const gh: GridHost = {
      ...gridHost(store, []),
      chooseCardPlace: async (opts) => (chosen = { row: opts.rows[opts.rows.length - 1].id, col: opts.cols[opts.cols.length - 1].id })
    }
    const grid = new BoardGrid(host, gh, new BoardUi())
    const unsub = store.subscribe(() => grid.setData(store.board(null)))
    grid.setData(data)
    const card = data.board.cards.find((c) => !c.cell)!
    const title = data.notes.find((n) => n.uid === card.noteUid)!.title
    const cardEl = [...host.querySelectorAll<HTMLElement>('.board-card')].find((c) => c.textContent?.includes(title))!
    type Shown = { entries: { title: string; click: () => void }[] }
    const shown = (Menu as unknown as { shown: Shown[] }).shown
    cardEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    shown.at(-1)!.entries.find((e) => e.title === 'Move card…')!.click()
    // Picked: the last row and the last column, where the span is cut short to one column.
    await vi.waitFor(() => expect(chosen).not.toBeNull())
    await vi.waitFor(() => {
      const moved = store.board(null)!.board.cards.find((c) => c.id === card.id)!
      expect(moved).toMatchObject({ rowId: chosen!.row, colStart: chosen!.col, colEnd: chosen!.col })
    })
    unsub()
    grid.destroy()
  })

  it('draws calendar rows as thin, solid bars above the Manuscript row (#71)', () => {
    const data = store.board(null)!
    // Make the row of the first ordinary card a calendar row, in memory only.
    const card = data.board.cards.find((c) => !c.cell)!
    const characters = data.characters.map((c) => (c.id === card.rowId ? { ...c, rowKind: 'plot' as const, calendarRow: true } : c))
    const title = data.notes.find((n) => n.uid === card.noteUid)!.title
    const host = document.createElement('div')
    const grid = new BoardGrid(host, gridHost(store, []), new BoardUi())
    grid.setData({ ...data, characters })
    const rowOf = (e: Element | null): number => Number((e as HTMLElement).style.gridRow)
    const head = host.querySelector(`.row-head[data-rowid="${card.rowId}"]`)!
    expect(head.classList.contains('band-head')).toBe(true)
    expect(head.querySelector('.row-expand')).toBeNull()
    // Above the Manuscript row, and above every other row.
    const ms = host.querySelector('.manuscript-head')
    if (ms) expect(rowOf(head)).toBeLessThan(rowOf(ms))
    for (const other of host.querySelectorAll('.row-head[data-rowid]:not(.band-head):not(.manuscript-head)')) expect(rowOf(head)).toBeLessThan(rowOf(other))
    // Its card: a bar, fill and border one colour, title only, thin, no thread under it.
    const bar = [...host.querySelectorAll<HTMLElement>('.board-card.band-card')].find((c) => c.textContent === title)!
    expect(bar).toBeDefined()
    expect(bar.style.getPropertyValue('--card-bg')).toBe(bar.style.getPropertyValue('--card-border'))
    expect(bar.style.height).toBe('22px')
    expect(bar.querySelector('.card-date, .card-expand, .card-hover-icon')).toBeNull()
    expect(bar.classList.contains('has-progress')).toBe(false)
    expect([...host.querySelectorAll<HTMLElement>('.thread')].some((t) => rowOf(t) === rowOf(head))).toBe(false)
    grid.destroy()
  })

  it('insets a calendar-row bar inside its columns, and sets it with Position… (#74)', async () => {
    const data = store.board(null)!
    const card = data.board.cards.find((c) => !c.cell)!
    const title = data.notes.find((n) => n.uid === card.noteUid)!.title
    const characters = data.characters.map((c) => (c.id === card.rowId ? { ...c, rowKind: 'plot' as const, calendarRow: true } : c))
    const host = document.createElement('div')
    const grid = new BoardGrid(host, gridHost(store, []), new BoardUi())
    const bar = (): HTMLElement => [...host.querySelectorAll<HTMLElement>('.board-card.band-card')].find((c) => c.textContent === title)!
    grid.setData({ ...data, characters, board: { ...data.board, cards: data.board.cards.map((c) => (c.id === card.id ? { ...c, startAt: 60 } : c)) } })
    // 60% of a 160px column.
    expect(bar().style.marginLeft).toBe('96px')
    expect(bar().style.marginRight).toBe('')
    // Position… asks (the stub answers 60% / 30%) and saves the card.
    type Shown = { entries: { title: string; click: () => void }[] }
    const shown = (Menu as unknown as { shown: Shown[] }).shown
    bar().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    shown.at(-1)!.entries.find((e) => e.title === 'Position…')!.click()
    await vi.waitFor(() => expect(store.board(null)!.board.cards.find((c) => c.id === card.id)).toMatchObject({ startAt: 60 }))
    const saved = store.board(null)!.board.cards.find((c) => c.id === card.id)!
    // One column: the end moves a step after the start. Several: kept as typed.
    expect(saved.endAt).toBe(card.colStart === card.colEnd ? 70 : 30)
    await store.mutate((r) => api.updateCard(r, data.board.id, card))
    grid.destroy()
  })

  it('draws a depends-on line between two bars, and offers Depends on… (#75)', () => {
    const data = store.board(null)!
    const [a, b] = data.board.cards.filter((c) => !c.cell)
    const noteA = data.notes.find((n) => n.uid === a.noteUid)!
    const noteB = data.notes.find((n) => n.uid === b.noteUid)!
    // In memory only: both rows become calendar rows, and B depends on A.
    const characters = data.characters.map((c) => (c.id === a.rowId || c.id === b.rowId ? { ...c, rowKind: 'plot' as const, calendarRow: true } : c))
    const notes = data.notes.map((n) => (n.id === noteB.id ? { ...n, extra: { ...(n.extra ?? {}), dependsOn: [`[[${noteA.id}|${noteA.title}]]`] } } : n))
    const opened: string[] = []
    let show = true
    const host = document.createElement('div')
    const grid = new BoardGrid(host, { ...gridHost(store, opened), dependsLines: () => show }, new BoardUi())
    grid.setData({ ...data, characters, notes })
    const paths = [...host.querySelectorAll<SVGPathElement>('svg.zyx-depends path.zyx-dep-line')]
    expect(paths.map((p) => [p.dataset.from, p.dataset.to])).toEqual([[a.id, b.id]])
    expect(paths[0].getAttribute('d')).toMatch(/^M[\d.]+,[\d.]+ C/)
    // Hidden from the show/hide menu: no lines.
    show = false
    grid.setData({ ...data, characters, notes: [...notes] })
    expect(host.querySelector('svg.zyx-depends')).toBeNull()
    // The bar's menu offers Depends on….
    type Shown = { entries: { title: string; click: () => void }[] }
    const shown = (Menu as unknown as { shown: Shown[] }).shown
    const bar = [...host.querySelectorAll<HTMLElement>('.board-card.band-card')].find((c) => c.textContent === noteB.title)!
    bar.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    shown.at(-1)!.entries.find((e) => e.title === 'Depends on…')!.click()
    expect(opened).toEqual([`depends:${data.board.id}/${noteB.id}`])
    grid.destroy()
  })

  it('draws a Dates row when a column is dated, and sets dates from it (#73)', () => {
    const data = store.board(null)!
    const opened: string[] = []
    const host = document.createElement('div')
    const grid = new BoardGrid(host, gridHost(store, opened), new BoardUi())
    // Not dated: no Dates row.
    grid.setData(data)
    expect(host.querySelector('.dates-head')).toBeNull()
    // Date the first column, in memory only.
    const first = data.timeline[0]
    const timeline = data.timeline.map((u) => (u.id === first.id ? { ...u, custom: { ...(u.custom ?? {}), date: '1890', end: '1893' } } : u))
    grid.setData({ ...data, timeline })
    const head = host.querySelector<HTMLElement>('.row-head.dates-head')!
    expect(head).not.toBeNull()
    // Line 0: above every other row.
    for (const other of host.querySelectorAll<HTMLElement>('.row-head:not(.dates-head)')) expect(Number(head.style.gridRow)).toBeLessThanOrEqual(Number(other.style.gridRow))
    const cells = [...host.querySelectorAll<HTMLElement>('.dates-cell')]
    const dated = cells.find((c) => c.textContent === '1890 – 1893')!
    expect(dated).toBeDefined()
    expect(dated.title).toContain('Gregorian: 1890 – 1893')
    dated.click()
    expect(opened).toEqual([`column-date:${data.board.id}/timeline/${first.id}`])
    // The column's header menu offers Date… too.
    type Shown = { entries: { title: string; click: () => void }[] }
    const shown = (Menu as unknown as { shown: Shown[] }).shown
    host.querySelector<HTMLElement>(`.col-head[data-slot="${dated.dataset.slot}"]`)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    shown.at(-1)!.entries.find((e) => e.title === 'Date…')!.click()
    expect(opened.at(-1)).toBe(`column-date:${data.board.id}/timeline/${first.id}`)
    grid.destroy()
  })

  it('saves a column group’s dates in its file, and the group form keeps them (#73)', async () => {
    const data = store.board(null)!
    const group = data.colGroups[0]
    const file = join(root, 'boards', data.board.id, 'colgroups', `${group.id}.md`)
    const text = (): string => readFileSync(file, 'utf8')
    const before = text()
    await store.mutate((r) => api.saveColumnGroupDates(r, data.board.id, group.id, { date: '85000 BC', end: '84750 BC' }))
    expect(text()).toMatch(/^date: 85000 BC$/m)
    expect(text()).toMatch(/^end: 84750 BC$/m)
    expect(groupDates(store.board(null)!.colGroups.find((g) => g.id === group.id)!)).toEqual({ date: '85000 BC', end: '84750 BC' })
    // The group form saves a fresh group: its dates stay.
    await store.mutate((r) => api.saveColumnGroup(r, data.board.id, { id: group.id, type: 'colgroup', label: group.label, order: group.order, ...(group.parent ? { parent: group.parent } : {}) }))
    expect(groupDates(store.board(null)!.colGroups.find((g) => g.id === group.id)!)).toEqual({ date: '85000 BC', end: '84750 BC' })
    // Cleared: no dates left, every other key as it was.
    await store.mutate((r) => api.saveColumnGroupDates(r, data.board.id, group.id, {}))
    expect(text()).not.toMatch(/^(date|end):/m)
    const keys = (t: string): string[] => t.split(/\r?\n---/)[0].split(/\r?\n/).filter((l) => l.trim() && l !== '---')
    expect(keys(text())).toEqual(keys(before))
  })

  it('draws a card’s colour and sets it from its right-click menu (#38)', async () => {
    const data = store.board(null)!
    const host = document.createElement('div')
    const grid = new BoardGrid(host, gridHost(store, []), new BoardUi())
    const unsub = store.subscribe(() => grid.setData(store.board(null)))
    const first = data.board.cards[0]
    const noteOf = () => store.board(null)!.notes.find((n) => n.uid === first.noteUid)!
    const cardEl = (): HTMLElement => {
      const title = noteOf().title
      return [...host.querySelectorAll<HTMLElement>('.board-card')].find((c) => c.textContent?.includes(title))!
    }
    // Two notes, one named colour and one hex, set in the data as a note property would be.
    const second = data.board.cards[1]
    const coloured = {
      ...data,
      notes: data.notes.map((n) => (n.uid === first.noteUid ? { ...n, color: 'green' } : n.uid === second.noteUid ? { ...n, color: '#1a237e' } : n))
    }
    grid.setData(coloured)
    expect(cardEl().classList.contains('zyx-color-green')).toBe(true)
    const hexCard = host.querySelector<HTMLElement>('.board-card.has-color:not(.zyx-tint)')!
    expect(hexCard.style.getPropertyValue('--card-bg')).toBe('#1a237e')
    expect(hexCard.style.color).toBe('rgb(245, 245, 245)')
    grid.setData(data)
    expect(host.querySelectorAll('.board-card.has-color').length).toBe(0)

    // Colour… opens a second menu; picking Blue saves it on the note.
    type Shown = { entries: { title: string; checked: boolean | null; click: () => void }[] }
    const shown = (Menu as unknown as { shown: Shown[] }).shown
    cardEl().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }))
    const menu = shown.at(-1)!
    menu.entries.find((e) => e.title === 'Colour…')!.click()
    await vi.waitFor(() => expect(shown.at(-1)).not.toBe(menu))
    const colours = shown.at(-1)!
    expect(colours.entries.map((e) => e.title)).toEqual(['No colour', 'Red', 'Orange', 'Yellow', 'Green', 'Cyan', 'Blue', 'Purple', 'Pink', 'Grey', 'Custom colour…'])
    colours.entries.find((e) => e.title === 'Blue')!.click()
    await vi.waitFor(() => expect(noteOf().color).toBe('blue'))
    expect(cardEl().classList.contains('zyx-color-blue')).toBe(true)

    // Ticked where it is now; No colour clears it.
    cardEl().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }))
    const again = shown.at(-1)!
    again.entries.find((e) => e.title === 'Colour…')!.click()
    await vi.waitFor(() => expect(shown.at(-1)).not.toBe(again))
    expect(shown.at(-1)!.entries.filter((e) => e.checked).map((e) => e.title)).toEqual(['Blue'])
    shown.at(-1)!.entries.find((e) => e.title === 'No colour')!.click()
    await vi.waitFor(() => expect(noteOf().color).toBeUndefined())
    unsub()
    grid.destroy()
  })

  it('draws a card’s date in the board’s calendars, flags one it can’t use, and opens the Date form (#59)', () => {
    const opened: string[] = []
    const data = store.board(null)!
    const host = document.createElement('div')
    const calendars = [{ name: 'Visok', short: 'VC', start: '376640 BC', yearLength: 20 }]
    const shownCalendars: string[] = []
    const gh: GridHost = { ...gridHost(store, opened), calendars: () => calendars, dateCalendars: () => shownCalendars }
    const grid = new BoardGrid(host, gh, new BoardUi())
    const [first, second] = data.board.cards
    const titleOf = (uid: string): string => data.notes.find((n) => n.uid === uid)!.title
    const cardEl = (uid: string): HTMLElement => [...host.querySelectorAll<HTMLElement>('.board-card')].find((c) => c.textContent?.includes(titleOf(uid)))!
    // One Gregorian date, and one typed straight into Properties in another calendar.
    const dated = {
      ...data,
      notes: data.notes.map((n) => (n.uid === first.noteUid ? { ...n, date: '85000 BC', end: '84750 BC' } : n.uid === second.noteUid ? { ...n, date: '14583 VC' } : n))
    }

    // No calendars chosen for the board: no date line, but the ⚠ still shows.
    grid.setData(dated)
    expect(cardEl(first.noteUid).querySelector('.card-date')).toBeNull()
    expect(cardEl(first.noteUid).querySelector('.card-date-problem')).toBeNull()
    expect(cardEl(second.noteUid).querySelector('.card-date-problem')?.getAttribute('title')).toContain("isn't a Gregorian year")

    // Gregorian and Visok chosen: both on the line, in that order.
    shownCalendars.push('Gregorian', 'Visok')
    grid.setData(dated)
    expect(cardEl(first.noteUid).querySelector('.card-date')?.textContent).toBe('85,000 BC – 84,750 BC · 14,583 – 14,595.5 VC')

    // The card menu opens the Date form through the host.
    type Shown = { entries: { title: string; click: () => void }[] }
    const shown = (Menu as unknown as { shown: Shown[] }).shown
    cardEl(first.noteUid).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }))
    shown.at(-1)!.entries.find((e) => e.title === 'Date…')!.click()
    const noteId = data.notes.find((n) => n.uid === first.noteUid)!.id
    expect(opened.at(-1)).toBe(`date:${data.board.id}/${noteId}`)
    grid.destroy()
  })

  it('draws the calendar view: rulers, bars, points and the Not dated tray, either way round (#60)', async () => {
    const opened: string[] = []
    const data = store.board(null)!
    const [first, second] = data.board.cards
    const dated = {
      ...data,
      notes: data.notes.map((n) => (n.uid === first.noteUid ? { ...n, date: '85000 BC', end: '84750 BC' } : n.uid === second.noteUid ? { ...n, date: '72157 BC' } : n))
    }
    const host = document.createElement('div')
    const calendars = [{ name: 'Visok', short: 'VC', start: '376640 BC', yearLength: 20 }]
    const cal = new CalendarBoard(host, {
      readOnly: false,
      calendars: () => calendars,
      statuses: () => cardStatuses(store.snapshot!.project),
      places: () => store.snapshot!.places,
      prefs: () => ({ on: true }),
      savePrefs: () => {},
      saveBoard: () => {},
      openNote: (_b, id) => opened.push(id),
      editCardDate: (_b, id) => opened.push(`date:${id}`),
      saveDates: async (_b, id, patch) => void opened.push(`save:${id}:${patch.date}:${patch.end ?? ''}`),
      createDatedCard: (_b, row, year) => void opened.push(`new:${row}:${year}`)
    }, new BoardUi())
    for (const swapped of [false, true]) {
      cal.setData(dated, swapped)
      expect(host.querySelector('.zyx-cal')!.classList.contains('swapped')).toBe(swapped)
      // Two rulers, Gregorian and Visok, each with ticks.
      expect([...host.querySelectorAll('.zyx-cal-ruler-name')].map((e) => e.textContent)).toEqual(['Gregorian', 'VC'])
      expect(host.querySelectorAll('.zyx-cal-tick').length).toBeGreaterThan(2)
      // The span is a bar, the single year a point; every other card waits in the tray.
      expect(host.querySelectorAll('.zyx-cal-item.is-bar')).toHaveLength(1)
      expect(host.querySelectorAll('.zyx-cal-item.is-point')).toHaveLength(1)
      const undated = data.board.cards.filter((c) => c.rowId !== '@manuscript').length - 2
      expect(host.querySelector('.zyx-cal-tray-label')!.textContent).toBe(`Not dated (${undated})`)
    }
    // A click opens the card's note.
    cal.setData(dated, false)
    const bar = (): HTMLElement => host.querySelector<HTMLElement>('.zyx-cal-item.is-bar')!
    bar().click()
    const firstId = data.notes.find((n) => n.uid === first.noteUid)!.id
    expect(opened.at(-1)).toBe(firstId)

    // #61: dragging it later in time saves new Gregorian dates, same length, and
    // the click that ends the drag doesn't open the note.
    const fire = (target: EventTarget, type: string, clientX: number): void => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX }))
    fire(bar(), 'pointerdown', 100)
    fire(window, 'pointermove', 400)
    fire(window, 'pointerup', 400)
    bar().click()
    const saved = opened.at(-1)!
    expect(saved).toMatch(new RegExp(`^save:${firstId}:\\d+ BC:\\d+ BC$`))
    const [, , from, to] = saved.split(':')
    expect(parseInt(to) - parseInt(from)).toBe(-250)
    expect(parseInt(from)).toBeLessThan(85000)
    // Dragging its end handle only moves the end.
    fire(bar().querySelector('.zyx-cal-handle.end')!, 'pointerdown', 0)
    fire(window, 'pointermove', 300)
    fire(window, 'pointerup', 300)
    expect(opened.at(-1)).toMatch(new RegExp(`^save:${firstId}:85000 BC:\\d+ BC$`))

    // A click on an empty spot of a row asks for a new card dated there (once the drag's own click has passed).
    await new Promise((r) => window.setTimeout(r, 0))
    const track = [...host.querySelectorAll<HTMLElement>('.zyx-cal-track.is-editable')][0]
    track.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50 }))
    expect(opened.at(-1)).toMatch(/^new:[\w-]+:-?\d+$/)

    // No dates at all (no cards, no births or deaths): a hint instead of an empty axis.
    cal.setData({ ...data, characters: data.characters.map((c) => ({ ...c, birthday: undefined, died: undefined })) }, false)
    expect(host.querySelector('.zyx-cal-empty')).not.toBeNull()
    cal.destroy()
  })

  it('chooses, changes and removes a card’s image from its right-click menu (StoryLine #235)', async () => {
    const opened: string[] = []
    const data = store.board(null)!
    const host = document.createElement('div')
    const grid = new BoardGrid(host, gridHost(store, opened), new BoardUi())
    grid.setData(data)
    const unsub = store.subscribe(() => grid.setData(store.board(null)))
    host.querySelector<HTMLElement>('.board-card')!.click()
    const noteId = opened.shift()!
    const noteOf = () => store.board(null)!.notes.find((n) => n.id === noteId)!
    expect(noteOf().image).toBeUndefined()
    type Shown = { entries: { title: string; click: () => void }[] }
    const shown = (Menu as unknown as { shown: Shown[] }).shown
    const menu = (): Shown => {
      host.querySelector('.board-card')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
      return shown.at(-1)!
    }
    const titles = (m: Shown): string[] => m.entries.map((e) => e.title)

    // A text card: Choose image opens the chooser for this note, with no current image.
    const first = menu()
    expect(titles(first)).toContain('Choose image…')
    expect(titles(first)).not.toContain('Remove image')
    first.entries.find((e) => e.title === 'Choose image…')!.click()
    expect(opened).toEqual([`image:${noteId}:`])

    // What the chooser saves when an image is picked.
    const full = await api.getNote(store.root, data.board.id, noteId)
    await store.mutate((r) => api.saveNote(r, data.board.id, { ...full, image: 'assets/map.png' }))
    await vi.waitFor(() => expect(noteOf().image).toBe('assets/map.png'))

    // An image card: Change image passes the current image; Remove image clears it.
    const second = menu()
    expect(titles(second)).toEqual(expect.arrayContaining(['Change image…', 'Remove image']))
    second.entries.find((e) => e.title === 'Change image…')!.click()
    expect(opened.at(-1)).toBe(`image:${noteId}:assets/map.png`)
    const body = (await api.getNote(store.root, data.board.id, noteId)).body
    second.entries.find((e) => e.title === 'Remove image')!.click()
    await vi.waitFor(() => expect(noteOf().image).toBeUndefined())
    expect((await api.getNote(store.root, data.board.id, noteId)).body).toBe(body)
    unsub()
    grid.destroy()
  })

  it('renders the filter bar and filters rows', () => {
    const data = store.board(null)!
    const ui = new BoardUi()
    const host = document.createElement('div')
    const statuses = cardStatuses(store.snapshot!.project)
    renderFilterBar(host, data, statuses, [], ui)
    expect(host.querySelectorAll('.filter-select').length).toBeGreaterThan(1)
    // The Place filter is there only when the project has places (#115).
    expect(host.textContent).not.toContain('Place')
    host.empty()
    renderFilterBar(host, data, statuses, [{ id: 'home', type: 'place', name: 'Home' }], ui)
    expect(host.textContent).toContain('Place: All')
    const grid = new BoardGrid(document.createElement('div'), gridHost(store, []), ui)
    grid.setData(data)
    const rowsBefore = grid.scrollEl.querySelectorAll('.row-head').length
    ui.rowFilter = new Set([data.characters[0].id])
    grid.render()
    expect(grid.scrollEl.querySelectorAll('.row-head').length).toBeLessThan(rowsBefore)
    grid.destroy()
  })

  const drawView = (View: new (leaf: unknown, plugin: unknown) => unknown, state: Record<string, unknown> = {}): HTMLElement => {
    const view = new View({}, pluginStub) as { draw: (c: HTMLElement, s: ProjectStore, d: unknown) => void; app: unknown }
    view.app = { workspace: { requestSaveLayout: () => {}, on: () => ({}) } }
    Object.assign(view, state)
    const container = document.createElement('div')
    document.body.append(container)
    view.draw(container, store, store.board(null)!)
    return container
  }

  it('renders the Characters view', () => {
    const c = drawView(CharactersView as never)
    expect(c.querySelectorAll('.entity-list .entity-row').length).toBe(store.board(null)!.characters.length)
    // Split view: list, properties and notes columns, as in StoryLine.
    expect(c.querySelector('.editor-layout.character-layout .entity-form')).not.toBeNull()
    expect(c.querySelector('.character-notes')).not.toBeNull()
  })

  it('renders the Timeline view as a tree', () => {
    const c = drawView(TimelineView as never)
    const data = store.board(null)!
    expect(c.querySelectorAll('.tl-row').length).toBe(data.timeline.length + data.colGroups.length)
  })

  it('renders the Family view with its tree', () => {
    const c = drawView(FamilyView as never)
    expect(c.querySelector('.family-view')).not.toBeNull()
    if (store.board(null)!.views.length > 0) expect(c.querySelectorAll('.node').length).toBeGreaterThan(0)
  })

  it('renders the board view: tabs, toolbar and grid', async () => {
    const plugin = { ...pluginStub, ensureStore: async () => store }
    const view = new BoardView({} as never, plugin as never) as unknown as {
      app: unknown
      contentEl: HTMLElement
      onOpen: () => Promise<void>
      attach: (r: string) => Promise<void>
      register: (fn: () => void) => void
    }
    view.app = { workspace: { requestSaveLayout: () => {}, on: () => ({}) }, vault: { adapter: { getResourcePath: (p: string) => p } } }
    document.body.append(view.contentEl)
    await view.onOpen()
    await view.attach(root)
    const c = view.contentEl
    expect(c.querySelectorAll('.board-tab').length).toBe(store.snapshot!.boards.length + 1)
    expect(c.querySelector('.board-toolbar')).not.toBeNull()
    // StoryLine's project tabs: Boards, Characters, Family, <timeline label>s, Settings.
    const tabs = [...c.querySelectorAll('.project-head .tab')].map((t) => t.textContent)
    expect(tabs[0]).toBe('Boards')
    expect(tabs).toContain('Family')
    expect(tabs.at(-1)).toBe('Settings')
    expect(c.querySelector('.project-head .tab.active')?.textContent).toBe('Boards')
    expect(c.querySelectorAll('.board-card').length).toBeGreaterThan(0)

    // One show/hide menu (#72) instead of a button per kind of row. The example
    // has no Manuscript, plot or calendar rows, nor a story structure: the menu
    // only leads to choosing a structure (#147).
    for (const gone of ['📖', '📋', '👥', '⏳']) expect([...c.querySelectorAll('.board-toolbar button')].some((b) => b.textContent === gone)).toBe(false)
    const button = (): HTMLButtonElement | null => c.querySelector<HTMLButtonElement>('.board-toolbar .zyx-show-menu')
    type Shown = { entries: { title: string; checked: boolean | null; click: () => void }[] }
    const shown = (Menu as unknown as { shown: Shown[] }).shown
    button()!.click()
    expect(shown.at(-1)!.entries.map((e) => e.title)).toEqual(['Timeline band', 'Story structure…'])
    expect(shown.at(-1)!.entries[1].checked).toBeNull()
    // With a plot row there is something to switch.
    const boardId = store.board(null)!.board.id
    const first = store.board(null)!.characters[0]
    await store.mutate((r) => api.saveCharacter(r, boardId, { ...first, rowKind: 'plot' }, false))
    await vi.waitFor(() => {
      button()!.click()
      expect(shown.at(-1)!.entries.map((e) => e.title)).toContain('Plot rows')
    })
    const entries = shown.at(-1)!.entries
    expect(entries.map((e) => e.title)).toEqual(['Timeline band', 'Story structure…', 'Rows', 'Plot rows', 'Character rows'])
    const plot = entries.find((e) => e.title === 'Plot rows')!
    expect(plot.checked).toBe(true)
    plot.click()
    await vi.waitFor(() => expect(store.board(null)!.board.hidePlotRows).toBe(true))
    // Hiding something marks the button, and the menu ticks it off.
    await vi.waitFor(() => expect(button()?.classList.contains('is-active')).toBe(true))
    button()!.click()
    const again = shown.at(-1)!.entries.find((e) => e.title === 'Plot rows')!
    expect(again.checked).toBe(false)
    again.click()
    await vi.waitFor(() => expect(store.board(null)!.board.hidePlotRows).toBeUndefined())
    await store.mutate((r) => api.saveCharacter(r, boardId, first, false))
  })

  it('shows the selected character inline: properties and notes, no popup', () => {
    const c0 = store.board(null)!.characters[0]
    const c = drawView(CharactersView as never, { selectedId: c0.id })
    expect(c.querySelector('.entity-row.active')?.textContent).toContain(c0.name)
    expect(c.querySelectorAll('.entity-form input').length).toBeGreaterThan(0)
    expect(c.querySelector('.character-notes-head button')).not.toBeNull()
  })

  it('shows the selected column inline in the Timeline view', () => {
    const u0 = store.board(null)!.timeline[0]
    const c = drawView(TimelineView as never, { selected: { kind: 'unit', id: u0.id } })
    expect(c.querySelector('.tl-row.is-active')?.textContent).toContain(u0.label)
    expect(c.querySelectorAll('.entity-form input').length).toBeGreaterThan(0)
  })
})
