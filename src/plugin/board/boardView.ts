import { FileView, ItemView, Menu, Notice, Setting, Modal, Platform, TFile, setIcon, type ViewStateResult, type WorkspaceLeaf } from 'obsidian'
import { cardsOfNote } from './selection'
import type { Board, Card, Note } from '@shared/types'
import { isCalendarRow, isPlotRow } from '@shared/types'
import type { NewCardInput } from '@shared/ipc'
import { cardStatuses } from '@shared/cardStatus'
import { PROGRESS_STEPS } from '@shared/cardProgress'
import type { CardMenuPatch } from '@shared/cardMenu'
import { boardManuscriptLevel, manuscriptLevel } from '@shared/manuscript'
import { placePatch, type PlacePatch } from '@shared/places'
import { shownStructure } from '@shared/structure'
import { levelLabel, rowLabel, timelineLevelLabels } from '@shared/project'
import { cardsHiddenByLevel, hiddenCardsMessage, manuscriptLevelChoices } from '../../core/manuscriptLevelChange'
import { stepZoom } from '@shared/menu'
import { moveAfter, moveBefore } from '@renderer/lib/reorder'
import { boardTabTitle } from './boardTab'
import {
  addBoardMember,
  boardHasPlacedCards,
  colGroupLevels,
  columnLevelItems,
  nonMembers,
  orderedColumnIds,
  rowGroupNames,
  withAllRowGroups,
  withColumnsAtLevel
} from '@renderer/components/board/grid-utils'
import { defaultStructureOf, structureChoices, withStructureChosen, withStructureReset } from '../../core/structures'
import { api } from '../../storyline/preload'
import type ZyxPlotPlugin from '../main'
import type { ProjectStore } from '../store'
import { askBoard, askCardPlace, askCardSpan, askDependsOn, askHoverText, askPosition, askText, chooseAction, confirmAction } from '../ui/prompt'
import { movedBoard } from './moves'
import { el } from '../ui/dom'
import { BoardGrid, type BoardPlace, type GridHost, type GridTarget } from './boardGrid'
import type { ResolvedItem } from '../deepLink'
import { addLinkItems } from '../ui/linkMenu'
import { longPressToContextMenu } from '../ui/longPress'
import { isSwapped, swapKey, withSwapped } from './swap'
import { BoardUi, type BoardUiSnapshot } from './boardUi'
import { renderFilterBar } from './filterBar'
import { boardForExport, buildBoardLayout, toCsv, toHtmlTable, toTsv, type SheetLayout } from './spreadsheet'
import { toXlsx } from './xlsx'
import { join, normalize } from '@main/data/paths'
import { noProjectNotice } from '../views/projectView'
import { goToProjectTab, projectTabs, renderProjectBanner, renderProjectNav, type NavTab } from '../views/projectNav'
import { ImagePicker } from '../notes'
import { CardDateModal, NewDatedCardModal, type DatePatch } from '../views/cardDate'
import { GREGORIAN, spanLines, spanOf, spanPatch, type DatePoint } from '../../core/dates'
import { orderedLeaves } from '@shared/columns'
import { DEFAULT_BREAKS } from '../../core/timeScale'
import { CalendarBoard, type CalendarHost } from './calendarBoard'
import { anyHidden, boardFlag, showSections, type ShowItem, type ShowSection } from './showMenu'
import { FoldsModal } from '../views/calendarFolds'
import { normalizeCalendarView, type CalendarViewPrefs } from '../settings'
import { columnDateNotice, noteDateNotices, suggestColumn } from '../../core/boardDates'
import { anyColumnDated, groupDates, unitDates, withColumnDates } from '../../core/columnDates'
import { dependsOnBars, readDependsOn, resolveDependsOn, withDependsOn } from '../../core/dependsOn'
import { dragByMouseOnly } from '../touchDrag'
import { lower, words } from '../words'
import { presetInUse } from './presets'
import { showHelpMenu } from '../help'
import { LOGO_ICON } from '../logo'

export const BOARD_VIEW = 'zyx-plot-board'
const MIME_BOARD = 'application/x-znstoryline-board'

interface BoardViewState extends Record<string, unknown> {
  root?: string
  boardId?: string | null
}

/** #197: how a toolbar action looks in a phone's ☰ menu. */
interface PhoneLook {
  section: 'view' | 'add' | 'more'
  title: string
  icon: string
  checked?: boolean
  /** It says something on the board is hidden: ☰ gets a dot. */
  hides?: boolean
}
interface PhoneItem extends PhoneLook {
  disabled?: boolean
  run: (e: MouseEvent, from: HTMLElement) => void
}
const TAB_ICONS: Record<NavTab, string> = { boards: 'layout-grid', characters: 'users', family: 'network', places: 'map-pin', timeline: 'list-tree', settings: 'settings' }

/** Under a button, for a menu it opens. */
const below = (from: HTMLElement): { x: number; y: number } => {
  const r = from.getBoundingClientRect()
  return { x: r.left, y: r.bottom }
}
const clickAt = (from: HTMLElement): MouseEvent => {
  const { x, y } = below(from)
  return new MouseEvent('click', { clientX: x, clientY: y })
}
/** A second menu, once the first has closed: Obsidian has no public submenu. */
const later = (fn: () => void): void => void window.setTimeout(fn, 0)

/** #195: how a board was left, for the tab's Back. */
interface BoardLeft {
  boardId: string | null
  ui: BoardUiSnapshot
  grid: BoardPlace
  calendar: { left: number; top: number }
}

/**
 * The Boards tab of StoryLine as an Obsidian view: board tabs, the two
 * toolbars (BoardsView + BoardToolbar), the optional filter bar and the grid.
 */
export class BoardView extends ItemView {
  root: string | null = null
  boardId: string | null = null
  private store: ProjectStore | null = null
  private unsubscribe: (() => void) | null = null
  private ui = new BoardUi()
  private grid: BoardGrid | null = null
  private calendar: CalendarBoard | null = null
  private headerEl!: HTMLElement
  private mainEl!: HTMLElement
  /**
   * #155: where the board tabs were scrolled to, so a redraw keeps it, and the
   * board they were last drawn for, so a newly chosen board's tab is scrolled
   * into view.
   */
  private tabsScroll = 0
  private tabsBoard: string | null = null

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: ZyxPlotPlugin
  ) {
    super(leaf)
    this.ui.onChange(() => this.refresh())
  }

  getViewType(): string {
    return BOARD_VIEW
  }
  getDisplayText(): string {
    const name = this.store?.snapshot?.project.name
    if (name) return `${name} — board`
    return this.root === null ? 'Zyx Plot' : 'Zyx Plot board'
  }
  override getIcon(): string {
    return LOGO_ICON
  }

  override getState(): Record<string, unknown> {
    return { root: this.root, boardId: this.boardId }
  }

  override async setState(state: BoardViewState, result: ViewStateResult): Promise<void> {
    if (typeof state.root === 'string') {
      const boardId = typeof state.boardId === 'string' ? state.boardId : null
      // Another board (a link to one, #36): start it unfiltered, as a tab click does.
      if (this.boardId !== null && boardId !== null && boardId !== this.boardId) this.ui.resetForBoard()
      this.boardId = boardId
      await this.attach(state.root)
    }
    await super.setState(state, result)
  }

  /**
   * #195: Obsidian keeps this in the tab's history when a note opens in the
   * board's tab, and hands it back on Back: the board comes back as it was left.
   */
  override getEphemeralState(): Record<string, unknown> {
    const state = super.getEphemeralState()
    if (!this.grid || !this.calendar || !this.store) return state
    const left: BoardLeft = { boardId: this.boardId, ui: this.ui.snapshot(), grid: this.grid.place(), calendar: this.calendar.scrollPlace() }
    return { ...state, zyxBoard: left }
  }

  override setEphemeralState(state: unknown): void {
    super.setEphemeralState(state)
    const left = (state as { zyxBoard?: BoardLeft } | null)?.zyxBoard
    if (!left || left.boardId !== this.boardId) return
    this.ui.restore(left.ui)
    this.grid?.goTo(left.grid)
    this.calendar?.scrollToPlace(left.calendar)
  }

  override async onOpen(): Promise<void> {
    const c = this.contentEl
    c.empty()
    c.addClass('zyx-plot', 'boards-view')
    this.headerEl = c.createDiv({ cls: 'zyx-board-header' })
    this.mainEl = c.createDiv({ cls: 'board-main' })
    this.grid = new BoardGrid(this.mainEl, this.gridHost(), this.ui)
    this.register(() => this.grid?.destroy())
    // The same board drawn to scale in time (#60), shown instead of the grid when it is on.
    this.calendar = new CalendarBoard(this.mainEl, this.calendarHost(), this.ui)
    this.register(() => this.calendar?.destroy())
    this.register(this.plugin.onStoreChange(() => this.followStore()))
    // Long-press opens the right-click menus on a touch screen (#47).
    this.register(longPressToContextMenu(this.contentEl))
    // #148: the card of the note being edited is selected on the board.
    this.registerEvent(this.app.workspace.on('file-open', (file) => file && this.followNote(file.path)))
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', (leaf) => {
        const view = leaf?.view
        if (view instanceof FileView && view.file) this.followNote(view.file.path)
      })
    )
    this.refresh()
  }

  /**
   * #148: select the card(s) of the note at `path` on this board, or none when
   * the note isn't on it. Only notes count: switching to this board, or to any
   * other view, leaves the selection as it is.
   */
  private followNote(path: string): void {
    const store = this.store
    const data = store?.board(this.boardId)
    if (!store || !data || !this.grid) return
    this.grid.select(cardsOfNote(store.root, data, path))
  }

  override async onClose(): Promise<void> {
    this.unsubscribe?.()
    this.unsubscribe = null
    // Leaving the board closes the note it opened to the side (#6).
    this.plugin.notes.closeSideFrom(this.leaf)
  }

  /** A project was opened or let go: keep to our own (#164; see ProjectView). */
  private followStore(): void {
    const own = this.plugin.storeFor(this.root)
    if (own === this.store) return
    if (own && this.root !== null) {
      void this.attach(this.root)
      return
    }
    this.unsubscribe?.()
    this.unsubscribe = null
    this.store = null
    this.refresh()
  }

  /** Point the view at a project (opening it in the plugin if needed). */
  async attach(root: string): Promise<void> {
    this.root = root
    const store = await this.plugin.ensureStore(root)
    if (store !== this.store) {
      this.unsubscribe?.()
      this.store = store
      this.unsubscribe = store ? store.subscribe(() => this.refresh()) : null
    }
    this.refresh()
  }

  /**
   * Scroll to a card, column or column group a link points at, and outline it
   * (#36). Says so when the board doesn't show it.
   */
  revealItem(item: ResolvedItem): void {
    if (item.kind === 'character') return
    const target: GridTarget = item.kind === 'card' ? { kind: 'card', id: item.cardId } : { kind: item.kind, id: item.id }
    if (this.grid?.reveal(target)) return
    const what = item.kind === 'card' ? 'card' : 'chapter'
    new Notice(`The ${what} "${item.label}" is not shown on this board: a filter, a hidden row or column, or a folded group hides it.`, 8000)
  }

  selectBoard(boardId: string): void {
    if (boardId === this.boardId) return
    this.boardId = boardId
    this.ui.resetForBoard()
    this.app.workspace.requestSaveLayout()
    this.refresh()
  }

  // ── Rendering ──────────────────────────────────────────────────────────

  refresh(): void {
    if (!this.headerEl) return
    const store = this.store
    const snap = store?.snapshot ?? null
    this.headerEl.empty()
    if (!store || !snap) {
      this.grid?.setData(null)
      if (this.root === null) noProjectNotice(this.headerEl, this.plugin)
      else this.headerEl.createEl('p', { cls: 'muted placeholder', text: 'Loading…' })
      return
    }
    const data = store.board(this.boardId)
    if (data && data.board.id !== this.boardId) this.boardId = data.board.id
    ;(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.()
    const phone = Platform.isPhone
    if (phone) renderProjectBanner(this.headerEl, this.plugin, store)
    else renderProjectNav(this.headerEl, { plugin: this.plugin, store, leaf: this.leaf, current: 'boards', boardId: this.boardId })

    // The read-only and #160 locked banners come with the project nav.
    if (store.error) {
      const bar = this.headerEl.createDiv({ cls: 'zyx-banner zyx-error' })
      bar.createSpan({ text: store.error })
      bar.createEl('button', { text: '✕', cls: 'clickable-icon' }).addEventListener('click', () => {
        store.error = null
        this.refresh()
      })
    }
    if (phone) this.renderPhoneBar(store)
    else this.renderTabs(store)
    if (data) {
      this.ui.keepPlaces(snap.places.map((p) => p.id))
      if (this.ui.filtersOpen) renderFilterBar(this.headerEl, data, cardStatuses(snap.project), snap.places, this.ui, words(snap.project))
      if (!phone) this.renderToolbar(store)
    } else {
      this.headerEl.createEl('p', { cls: 'muted placeholder', text: 'No boards. Create one with the ' + (phone ? 'menu' : '+') + ' above.' })
    }
    this.grid?.setSwapped(this.swapped)
    this.grid?.setData(data)
    const calendarOn = !!data && this.calPrefs(data.board.id).on === true
    this.mainEl.toggleClass('zyx-cal-on', calendarOn)
    this.calendar?.setData(calendarOn ? data : null, this.swapped)
  }

  // ── Calendar view (#60) ────────────────────────────────────────────────

  /** A board's calendar view settings (saved per board in the plugin's data, like swap). */
  private calPrefs(boardId: string): CalendarViewPrefs {
    return this.root === null ? {} : (this.plugin.prefs.calendarViews[swapKey(this.root, boardId)] ?? {})
  }

  private saveCalPrefs(boardId: string, prefs: CalendarViewPrefs): void {
    if (this.root === null) return
    const key = swapKey(this.root, boardId)
    const all = { ...this.plugin.prefs.calendarViews }
    const clean = normalizeCalendarView(prefs)
    if (Object.keys(clean).length) all[key] = clean
    else delete all[key]
    this.plugin.prefs.calendarViews = all
    // Saving redraws every board tab, this one included.
    void this.plugin.saveSettings()
  }

  private calendarHost(): CalendarHost {
    const isReadOnly = (): boolean => this.store?.readOnly ?? true
    return {
      get readOnly() {
        return isReadOnly()
      },
      calendars: () => this.store?.calendars ?? [],
      statuses: () => {
        const p = this.store?.snapshot?.project
        return p ? cardStatuses(p) : []
      },
      places: () => this.store?.snapshot?.places ?? [],
      prefs: (boardId) => this.calPrefs(boardId),
      savePrefs: (boardId, prefs) => this.saveCalPrefs(boardId, prefs),
      saveBoard: (b) => this.saveBoard(b),
      openNote: (boardId, noteId) => this.store && this.plugin.notes.openNote(this.store, boardId, noteId),
      editCardDate: (boardId, noteId) => void this.editCardDate(boardId, noteId),
      saveDates: (boardId, noteId, patch) => this.saveDates(boardId, noteId, patch),
      createDatedCard: (boardId, rowId, year, point) => this.createDatedCard(boardId, rowId, year, point)
    }
  }

  /** The calendar view's own menu (#60): rulers, folding of empty stretches. */
  /** The show/hide menu (#72): a checkbox per kind of row, under its section's heading. */
  private openShowMenu(button: HTMLElement, board: Board, sections: ShowSection[]): void {
    const m = new Menu()
    sections.forEach((section, i) => {
      if (i > 0) m.addSeparator()
      m.addItem((it) => it.setTitle(section.label).setIsLabel(true))
      for (const item of section.items)
        m.addItem((it) => {
          it.setTitle(item.label).setDisabled(item.disabled)
          // #147: an action item has no tick; it opens Edit board….
          if (item.action) it.onClick(() => void this.editBoard(board))
          else it.setChecked(item.shown).onClick(() => this.toggleShown(board, item))
        })
    })
    // Under the button, so it opens in the same place from a click or the keyboard.
    const r = button.getBoundingClientRect()
    m.showAtPosition({ x: r.left, y: r.bottom })
  }

  /** Flip one switch of the show/hide menu, where that switch is kept. */
  private toggleShown(board: Board, item: ShowItem): void {
    const flag = boardFlag(item.key)
    if (flag) {
      if (item.disabled) return
      const next = { ...board }
      if (item.shown) next[flag] = true
      else delete next[flag]
      this.saveBoard(next)
      return
    }
    // The Dates row (#73), the Place row (#122) and calendar rows (#60): Zyx Plot settings per board, not in board.json.
    const prefs = this.calPrefs(board.id)
    if (item.key === 'datesRow') this.saveCalPrefs(board.id, { ...prefs, hideDatesRow: item.shown })
    else if (item.key === 'placeRow') this.saveCalPrefs(board.id, { ...prefs, hidePlaceRow: item.shown })
    else if (item.key === 'dependsLines') this.saveCalPrefs(board.id, { ...prefs, hideDependsLines: item.shown })
    else if (item.key === 'structureRow') this.saveCalPrefs(board.id, { ...prefs, hideStructureRow: item.shown })
    else this.saveCalPrefs(board.id, { ...prefs, hideCalendarRows: item.shown })
  }

  private openCalendarMenu(e: MouseEvent, boardId: string): void {
    const prefs = this.calPrefs(boardId)
    const names = [GREGORIAN, ...(this.store?.calendars ?? []).map((c) => c.name)]
    const shown = prefs.rulers ?? names
    const breaks = prefs.breaks ?? DEFAULT_BREAKS
    const m = new Menu()
    m.addItem((i) => i.setTitle('Rulers').setDisabled(true))
    for (const name of names) {
      const on = shown.includes(name)
      m.addItem((i) =>
        i
          .setTitle(name)
          .setChecked(on)
          // At least one ruler stays.
          .setDisabled(on && shown.length === 1)
          .onClick(() => this.saveCalPrefs(boardId, { ...prefs, rulers: names.filter((n) => (n === name ? !on : shown.includes(n))) }))
      )
    }
    m.addSeparator()
    m.addItem((i) => i.setTitle('Empty stretches').setDisabled(true))
    m.addItem((i) =>
      i
        .setTitle(`Fold automatically (longer than ${breaks.mode === 'auto' ? breaks.pct : 10}% of the span)`)
        .setChecked(breaks.mode === 'auto')
        .onClick(() => this.saveCalPrefs(boardId, { ...prefs, breaks: breaks.mode === 'auto' ? breaks : DEFAULT_BREAKS }))
    )
    m.addItem((i) =>
      i.setTitle('Fold when longer than…').onClick(async () => {
        const typed = await askText(this.app, { title: 'Fold empty stretches longer than this share of the whole span', placeholder: '10', value: breaks.mode === 'auto' ? String(breaks.pct) : '10', cta: 'Fold' })
        const pct = typed === null ? NaN : Number(typed.replace('%', '').trim())
        if (pct > 0 && pct < 100) this.saveCalPrefs(boardId, { ...prefs, breaks: { mode: 'auto', pct } })
        else if (typed !== null) new Notice('Give a number between 1 and 99.')
      })
    )
    m.addItem((i) =>
      i
        .setTitle('Choose the stretches to fold…')
        .setChecked(breaks.mode === 'manual')
        .onClick(() => new FoldsModal(this.app, this.store?.calendars ?? [], breaks.mode === 'manual' ? breaks.ranges : [], (ranges) => this.saveCalPrefs(boardId, { ...prefs, breaks: { mode: 'manual', ranges } })).open())
    )
    m.addItem((i) => i.setTitle('Don’t fold: all to scale').setChecked(breaks.mode === 'off').onClick(() => this.saveCalPrefs(boardId, { ...prefs, breaks: { mode: 'off' } })))
    m.showAtMouseEvent(e)
  }

  /** Whether this board is drawn with chapters as rows (#42). */
  get swapped(): boolean {
    return this.root !== null && this.boardId !== null && isSwapped(this.plugin.prefs.swappedBoards, this.root, this.boardId)
  }

  /** Swap this board's rows and columns, or swap them back (#42). */
  toggleSwap(): void {
    if (this.root === null || this.boardId === null) return
    const on = !this.swapped
    this.plugin.prefs.swappedBoards = withSwapped(this.plugin.prefs.swappedBoards, this.root, this.boardId, on)
    // Saving redraws every board tab, so another tab on this board follows.
    void this.plugin.saveSettings()
  }

  /** The calendars a board's card date line shows (#59); empty = no date line. */
  private dateCalendars(boardId: string): string[] {
    return this.root === null ? [] : (this.plugin.prefs.cardDateCalendars[swapKey(this.root, boardId)] ?? [])
  }

  /** Pick the calendars for the date line under card titles (#59). Saved per board in the plugin's settings. */
  private openDatesMenu(boardId: string, at: { x: number; y: number }): void {
    if (this.root === null) return
    const key = swapKey(this.root, boardId)
    const shown = this.dateCalendars(boardId)
    const save = (next: string[]): void => {
      const all = { ...this.plugin.prefs.cardDateCalendars }
      if (next.length) all[key] = next
      else delete all[key]
      this.plugin.prefs.cardDateCalendars = all
      // Saving redraws every board tab, this one included.
      void this.plugin.saveSettings()
    }
    const names = [GREGORIAN, ...(this.store?.calendars ?? []).map((c) => c.name)]
    const m = new Menu()
    m.addItem((i) => i.setTitle('No dates on cards').setChecked(shown.length === 0).onClick(() => save([])))
    for (const name of names) {
      const on = shown.includes(name)
      // Kept in the order of the calendars, whatever order they were ticked in.
      m.addItem((i) => i.setTitle(name).setChecked(on).onClick(() => save(names.filter((n) => (n === name ? !on : shown.includes(n))))))
    }
    m.showAtPosition(at)
  }

  /**
   * A board's % complete (#63): the author's own estimate, in the same steps
   * as a card's, ticked where it is now. Saved in board.json.
   */
  private openProgressMenu(board: Board, at: { x: number; y: number }): void {
    const save = (progress: number | undefined): void => {
      const { progress: _old, ...rest } = board
      this.saveBoard(progress === undefined ? rest : { ...rest, progress })
    }
    const m = new Menu()
    m.addItem((i) => i.setTitle('Not tracked').setChecked(board.progress === undefined).onClick(() => save(undefined)))
    const steps = board.progress !== undefined && !PROGRESS_STEPS.includes(board.progress) ? [...PROGRESS_STEPS, board.progress].sort((a, b) => a - b) : PROGRESS_STEPS
    for (const p of steps) m.addItem((i) => i.setTitle(`${p}%`).setChecked(board.progress === p).onClick(() => save(p)))
    m.showAtPosition(at)
  }

  /** The Date form for a card's note (#59): saves Gregorian years, then says if the date looks off. */
  private async editCardDate(boardId: string, noteId: string): Promise<void> {
    const store = this.store
    if (!store) return
    const note = await api.getNote(store.root, boardId, noteId)
    new CardDateModal(this.app, {
      title: note.title,
      stored: { date: note.date, end: note.end },
      calendars: store.calendars,
      readOnly: store.readOnly,
      onSave: (patch) => this.saveDates(boardId, noteId, patch)
    }).open()
  }

  /**
   * The Date form for a column or column group (#73): its dates go in the
   * file's frontmatter, Gregorian like a card's, then a notice if cards in it
   * are now dated outside them. Never a block.
   */
  private editColumnDate(boardId: string, kind: 'timeline' | 'colgroup', id: string): void {
    const store = this.store
    const data = store?.board(boardId)
    if (!store || !data) return
    const unit = kind === 'timeline' ? data.timeline.find((u) => u.id === id) : undefined
    const group = kind === 'colgroup' ? data.colGroups.find((g) => g.id === id) : undefined
    if (!unit && !group) return
    new CardDateModal(this.app, {
      title: unit?.label ?? group!.label,
      stored: unit ? unitDates(unit) : groupDates(group!),
      calendars: store.calendars,
      readOnly: store.readOnly,
      onSave: async (patch) => {
        if (unit) {
          const { custom: _old, ...rest } = unit
          const custom = withColumnDates(unit.custom, patch)
          await store.mutate((root) => api.saveTimelineUnit(root, boardId, custom ? { ...rest, custom } : rest))
        } else {
          // A group's unknown keys are taken from its file on save, so its dates have their own call.
          await store.mutate((root) => api.saveColumnGroupDates(root, boardId, id, { date: patch.date, end: patch.end }))
        }
        const after = store.board(boardId)
        const notice = patch.date && after ? columnDateNotice(after, kind, id, store.calendars) : null
        if (notice) new Notice(`${notice}\nSaved anyway.`, 10000)
      }
    }).open()
  }

  /**
   * Depends on… (#75): pick the bars on this board's calendar rows that this
   * card's bar depends on. Saved as links in its note (`dependsOn`), so a
   * rename keeps them right; links to anything else are kept as they were.
   */
  private async editDependsOn(boardId: string, noteId: string): Promise<void> {
    const store = this.store
    const data = store?.board(boardId)
    const note = data?.notes.find((n) => n.id === noteId)
    if (!store || !data || !note) return
    const periods = new Set(data.characters.filter(isCalendarRow).map((c) => c.id))
    const rowName = new Map(data.characters.map((c) => [c.id, c.name]))
    const seen = new Set<string>()
    const options: { id: string; label: string; row: string }[] = []
    for (const card of data.board.cards) {
      if (!periods.has(card.rowId)) continue
      const n = data.notes.find((x) => x.uid === card.noteUid)
      if (!n || n.id === noteId || seen.has(n.id)) continue
      seen.add(n.id)
      options.push({ id: n.id, label: n.title, row: rowName.get(card.rowId) ?? '' })
    }
    const current = resolveDependsOn(note, data.notes)
    const picked = await askDependsOn(this.app, { title: note.title, options, chosen: current.flatMap((d) => (d.noteId ? [d.noteId] : [])), readOnly: store.readOnly })
    if (!picked) return
    const notePath = (id: string): string => normalize(join(store.root, 'boards', boardId, 'notes', `${id}.md`))
    const linkTo = (id: string): string => {
      const file = this.app.vault.getAbstractFileByPath(notePath(id))
      const text = file instanceof TFile ? this.app.metadataCache.fileToLinktext(file, notePath(noteId), true) : id
      const title = data.notes.find((n) => n.id === id)?.title
      return title && title !== text ? `[[${text}|${title}]]` : `[[${text}]]`
    }
    // Keep what was there for the bars still picked, and every link that isn't one of these bars.
    const offered = new Set(options.map((o) => o.id))
    const kept = current.filter((d) => !d.noteId || !offered.has(d.noteId) || picked.includes(d.noteId))
    const keptIds = new Set(kept.map((d) => d.noteId))
    const links = [...kept.map((d) => d.text), ...picked.filter((id) => !keptIds.has(id)).map(linkTo)]
    if (links.join('\n') === readDependsOn(note).join('\n')) return
    await this.saveNote(boardId, noteId, { extra: withDependsOn(note.extra, links) })
  }

  /** Save a card's dates (#59, #61), then say if they look off. A notice, never a block: the author decides (a prophecy, a memory…). */
  private async saveDates(boardId: string, noteId: string, patch: DatePatch): Promise<void> {
    const store = this.store
    if (!store) return
    await this.saveNote(boardId, noteId, patch)
    const data = store.board(boardId)
    const notices = patch.date && data ? noteDateNotices(data, noteId, store.calendars) : []
    if (notices.length) new Notice(`${notices.join('\n')}\nSaved anyway.`, 10000)
  }

  /**
   * A card made on the calendar view (#61), dated where it was clicked. Every
   * card sits in a column on the grid, so the author picks one; the column of
   * the card nearest in time is suggested.
   */
  private createDatedCard(boardId: string, rowId: string, year: number, point?: DatePoint): void {
    const store = this.store
    const data = store?.board(boardId)
    if (!store || !data || store.readOnly) return
    const leaves = orderedLeaves(data.colGroups, data.timeline)
    if (leaves.length === 0) {
      new Notice('This board has no columns yet. Add one with + Column first.')
      return
    }
    const groupPath = (parent: string | undefined): string[] => {
      const g = parent ? data.colGroups.find((x) => x.id === parent) : undefined
      return g ? [...groupPath(g.parent), g.label] : []
    }
    // #105: the month or day clicked, when the calendar view was zoomed in that far.
    const span = point ? spanOf(point, point, false) : { start: year, end: year, approx: false }
    const date = spanPatch(span).date
    new NewDatedCardModal(this.app, {
      row: data.characters.find((c) => c.id === rowId)?.name ?? rowId,
      dateText: date,
      dateLines: spanLines(span, store.calendars).map((l) => l.text).join(' · '),
      columns: leaves.map((u) => ({ id: u.id, label: [...groupPath(u.parent), u.label].join(' › ') })),
      suggested: suggestColumn(data, year, store.calendars) ?? leaves[0].id,
      onCreate: async (title, columnId) => {
        const before = new Set(data.board.cards.map((c) => c.id))
        await store.mutate((root) => api.createCard(root, { boardId, title, rowId, colStart: columnId, colEnd: columnId }))
        const after = store.board(boardId)
        const card = after?.board.cards.find((c) => !before.has(c.id))
        const note = card && after ? after.notes.find((n) => n.uid === card.noteUid) : undefined
        if (note) await this.saveDates(boardId, note.id, { date, end: undefined })
      }
    }).open()
  }

  private renderTabs(store: ProjectStore): void {
    const snap = store.snapshot!
    // #155: full names on a row that scrolls, or tabs that shrink (Settings → Board tabs).
    const scroll = this.plugin.prefs.boardTabs !== 'shrink'
    const tabs = this.headerEl.createDiv({ cls: ['board-tabs', scroll ? 'tabs-scroll' : 'tabs-shrink'] })
    // A board's % complete (#63) is coloured like a card's.
    const prefs = this.plugin.prefs
    tabs.setCssProps({ '--progress-0': prefs.progressColorStart, '--progress-100': prefs.progressColorEnd, '--progress-h': `${prefs.progressBarHeight ?? 3}px` })
    const ids = snap.boards.map((b) => b.board.id)
    for (const { board: b } of snap.boards) {
      const tab = el('div', {
        cls: ['board-tab', b.id === this.boardId && 'active'],
        attr: { draggable: store.readOnly ? undefined : 'true' },
        title: boardTabTitle(b),
        on: {
          click: () => this.selectBoard(b.id),
          dblclick: () => void this.editBoard(b),
          contextmenu: (e) => {
            e.preventDefault()
            this.openBoardMenu(store, b, e)
          },
          dragstart: (e) => {
            e.dataTransfer?.setData(MIME_BOARD, b.id)
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
            tab.addClass('dragging')
          },
          dragend: () => tab.removeClass('dragging'),
          dragover: (e) => {
            if (e.dataTransfer?.types.includes(MIME_BOARD)) e.preventDefault()
          },
          drop: (e) => {
            const dragged = e.dataTransfer?.getData(MIME_BOARD)
            if (!dragged || dragged === b.id) return
            const rect = tab.getBoundingClientRect()
            const after = e.clientX > rect.left + rect.width / 2
            const next = after ? moveAfter(ids, dragged, b.id) : moveBefore(ids, dragged, b.id)
            if (next.some((id, i) => id !== ids[i])) void store.mutate((root) => api.reorderBoards(root, next))
          }
        }
      }, [
        // #155: the name in a span of its own, so a long one is cut off with …
        // and the % complete after it stays whole.
        el('span', { cls: 'board-tab-name', text: b.name })
      ])
      dragByMouseOnly(tab)
      // How far along the board is (#63): a thin bar along the tab, and the number.
      if (b.progress !== undefined) {
        tab.addClass('has-progress')
        tab.setCssProps({ '--pct': `${b.progress}%` })
        tab.createSpan({ cls: 'board-tab-pct', text: `${b.progress}%` })
      }
      tabs.append(tab)
    }
    tabs.append(el('button', { cls: 'board-tab add', text: '+', title: 'New board', on: { click: () => void this.addBoard() } }))
    if (scroll) this.scrollableTabs(tabs)
  }

  /** A board's own menu: long-press or right-click on its tab, or a phone's "This board…" (#197). */
  private openBoardMenu(store: ProjectStore, b: Board, e: MouseEvent): void {
    const ids = store.snapshot!.boards.map((d) => d.board.id)
    const m = new Menu()
    m.addItem((i) => i.setTitle('Edit board…').setIcon('pencil').onClick(() => void this.editBoard(b)))
    // Which calendars the card date line shows (#59). A second menu, as Obsidian has no public submenu.
    const at = { x: e.clientX, y: e.clientY }
    m.addItem((i) => i.setTitle('Dates on cards…').setIcon('calendar').onClick(() => window.setTimeout(() => this.openDatesMenu(b.id, at), 0)))
    // How far along it is (#63): set by hand, never calculated.
    m.addItem((i) => i.setTitle('% complete…').setIcon('percent').setDisabled(store.readOnly).onClick(() => window.setTimeout(() => this.openProgressMenu(b, at), 0)))
    // Reorder without dragging (#48), as dragging the tab does.
    const left = movedBoard(ids, b.id, -1)
    const right = movedBoard(ids, b.id, 1)
    m.addItem((i) => i.setTitle('Move left').setIcon('arrow-left').setDisabled(!left || store.readOnly).onClick(() => left && void store.mutate((root) => api.reorderBoards(root, left))))
    m.addItem((i) => i.setTitle('Move right').setIcon('arrow-right').setDisabled(!right || store.readOnly).onClick(() => right && void store.mutate((root) => api.reorderBoards(root, right))))
    m.addItem((i) => i.setTitle('Delete').setIcon('trash').setWarning(true).onClick(() => void this.deleteBoard(b)))
    m.addSeparator()
    addLinkItems(m, (how) => void this.plugin.links.copyLink(store.root, b.id, { kind: 'board' }, how), { heading: false })
    m.showAtMouseEvent(e)
  }

  /**
   * #155: a row of board tabs that scrolls sideways. The mouse wheel scrolls it
   * (only while it has somewhere to go, so the page still scrolls otherwise);
   * a redraw keeps where it was; a newly chosen board's tab is brought into view.
   */
  private scrollableTabs(tabs: HTMLElement): void {
    tabs.addEventListener(
      'wheel',
      (e) => {
        const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
        const max = tabs.scrollWidth - tabs.clientWidth
        if (max <= 0 || (delta < 0 && tabs.scrollLeft <= 0) || (delta > 0 && tabs.scrollLeft >= max)) return
        e.preventDefault()
        tabs.scrollLeft += delta
      },
      { passive: false }
    )
    tabs.addEventListener('scroll', () => (this.tabsScroll = tabs.scrollLeft))
    // Once the tabs are laid out: back to where they were, then the chosen board's tab in view.
    window.requestAnimationFrame(() => {
      tabs.scrollLeft = this.tabsScroll
      const active = tabs.querySelector<HTMLElement>('.board-tab.active')
      if (active && this.tabsBoard !== this.boardId) {
        // Where the tab sits within the whole row, scrolled or not.
        const left = active.getBoundingClientRect().left - tabs.getBoundingClientRect().left + tabs.scrollLeft
        const right = left + active.offsetWidth
        if (left < tabs.scrollLeft) tabs.scrollLeft = left
        else if (right > tabs.scrollLeft + tabs.clientWidth) tabs.scrollLeft = right - tabs.clientWidth
      }
      this.tabsBoard = this.boardId
      this.tabsScroll = tabs.scrollLeft
    })
  }

  /**
   * #197: a phone's header, one row instead of about eight: the board's name
   * (tap to switch boards, hold for the board's own menu), the filters, and ☰
   * with everything else the tabs and the toolbar hold.
   */
  private renderPhoneBar(store: ProjectStore): void {
    const project = store.snapshot!.project
    const boards = store.snapshot!.boards.map((d) => d.board)
    const board = store.board(this.boardId)?.board ?? null
    const bar = this.headerEl.createDiv({ cls: 'zyx-phone-bar' })

    const name = bar.createEl('button', { cls: 'zyx-phone-board', attr: { 'aria-label': 'Switch board' } })
    name.createSpan({ cls: 'zyx-phone-board-name', text: board?.name ?? project.name })
    setIcon(name.createSpan({ cls: 'zyx-phone-caret' }), 'chevron-down')
    name.addEventListener('click', () => {
      const m = new Menu()
      for (const b of boards) m.addItem((i) => i.setTitle(b.progress === undefined ? b.name : `${b.name} (${b.progress}%)`).setChecked(b.id === this.boardId).onClick(() => this.selectBoard(b.id)))
      m.addSeparator()
      if (board) m.addItem((i) => i.setTitle('This board…').setIcon('settings-2').onClick(() => later(() => this.openBoardMenu(store, board, clickAt(name)))))
      m.addItem((i) => i.setTitle('New board…').setIcon('plus').setDisabled(store.readOnly).onClick(() => void this.addBoard()))
      m.showAtPosition(below(name))
    })
    if (board)
      name.addEventListener('contextmenu', (e) => {
        e.preventDefault()
        this.openBoardMenu(store, board, e)
      })

    bar.createDiv({ cls: 'zyx-spacer' })
    const iconBtn = (icon: string, label: string, on: boolean, dot: boolean): HTMLButtonElement => {
      const b = bar.createEl('button', { cls: ['zyx-phone-btn', 'clickable-icon', on ? 'is-active' : '', dot ? 'has-dot' : ''].join(' '), attr: { 'aria-label': label } })
      setIcon(b, icon)
      return b
    }
    const items: PhoneItem[] = []
    if (board) {
      const filtering = this.ui.filterActive
      iconBtn('search', filtering ? 'Filters (some cards are hidden)' : 'Filters', this.ui.filtersOpen, filtering).addEventListener('click', () => {
        this.ui.filtersOpen = !this.ui.filtersOpen
        this.ui.changed()
      })
      this.renderToolbar(store, items)
    }
    const hidden = items.some((i) => i.hides)
    const more = iconBtn('menu', hidden ? 'Menu (some rows or columns are hidden)' : 'Menu', false, hidden)
    more.addClass('zyx-phone-menu')
    more.addEventListener('click', () => {
      const m = new Menu()
      const nav = { plugin: this.plugin, store, leaf: this.leaf, current: 'boards' as const, boardId: this.boardId }
      for (const t of projectTabs(project)) if (t.key !== 'boards') m.addItem((i) => i.setTitle(t.label).setIcon(TAB_ICONS[t.key]).onClick(() => goToProjectTab(t.key, nav)))
      for (const section of ['view', 'add', 'more'] as const) {
        const list = items.filter((i) => i.section === section)
        if (list.length > 0) m.addSeparator()
        for (const it of list)
          m.addItem((i) => {
            i.setTitle(it.title).setIcon(it.icon).setDisabled(!!it.disabled).onClick(() => later(() => it.run(clickAt(more), more)))
            if (it.checked) i.setChecked(true)
          })
      }
      m.addItem((i) =>
        i.setTitle(store.locked ? 'Unlock project' : 'Lock project').setIcon(store.locked ? 'lock-open' : 'lock').setDisabled(store.newerVersion).onClick(() => void this.plugin.toggleLock(store))
      )
      if (!board) m.addItem((i) => i.setTitle('Help').setIcon('circle-help').onClick(() => later(() => showHelpMenu(clickAt(more)))))
      m.showAtPosition(below(more))
    })
  }

  /** The board's toolbar; on a phone (#197) the same actions are put in `phone`, for its menu. */
  private renderToolbar(store: ProjectStore, phone?: PhoneItem[]): void {
    const snap = store.snapshot!
    const data = store.board(this.boardId)!
    const board = data.board
    const ro = store.readOnly
    const bar = phone ? createDiv() : this.headerEl.createDiv({ cls: 'board-toolbar' })
    type Run = (e: MouseEvent, from: HTMLElement) => void
    const btn = (text: string, title: string, onClick: Run, opts: { active?: boolean; disabled?: boolean; cls?: string; menu?: PhoneLook } = {}): HTMLButtonElement => {
      if (phone && opts.menu) phone.push({ ...opts.menu, disabled: opts.disabled, run: onClick })
      const b = bar.createEl('button', { cls: ['zyx-btn', opts.cls ?? '', opts.active ? 'is-active' : ''].join(' '), text, attr: { title } })
      b.disabled = !!opts.disabled
      b.addEventListener('click', (e) => onClick(e, b))
      return b
    }
    /** On a phone, a list of choices opens as a second menu. */
    const choices = (look: PhoneLook, fill: (m: Menu) => void, disabled = false): void =>
      void phone?.push({
        ...look,
        disabled,
        run: (_e, from) => {
          const m = new Menu()
          fill(m)
          m.showAtPosition(below(from))
        }
      })

    // Presets / add row and column / off-board characters / hidden chips (BoardsView).
    if (board.presets.length > 0) {
      const sel = bar.createEl('select', { cls: 'dropdown preset-select' })
      sel.createEl('option', { text: 'Presets…', value: '' })
      for (const p of board.presets) sel.createEl('option', { text: p.name, value: p.name })
      // #96: name the preset the board is showing; "Presets…" when it shows none.
      const known = new Set([...data.characters.map((c) => c.id), ...data.timeline.map((t) => t.id), ...(data.colGroups ?? []).map((g) => g.id)])
      sel.value = presetInUse(board, known) ?? ''
      sel.disabled = ro
      const apply = (name: string): void => {
        const preset = board.presets.find((p) => p.name === name)
        if (preset) this.saveBoard({ ...board, hiddenRows: [...preset.hiddenRows], hiddenCols: [...preset.hiddenCols] })
      }
      sel.addEventListener('change', () => apply(sel.value))
      const current = sel.value
      choices({ section: 'more', title: 'Presets…', icon: 'list-checks' }, (m) => {
        for (const p of board.presets) m.addItem((i) => i.setTitle(p.name).setChecked(p.name === current).onClick(() => apply(p.name)))
      }, ro)
    }
    btn('Save preset', 'Save which rows and columns are hidden, by name', () => void this.savePreset(board), { disabled: ro, menu: { section: 'more', title: 'Save preset…', icon: 'save' } })
    btn('+ Column', 'New column', () => this.plugin.forms.timeline(store, board.id, null), { disabled: ro, menu: { section: 'add', title: 'New column…', icon: 'between-vertical-start' } })
    btn('+ Row', 'New row', () => this.plugin.forms.character(store, board.id, null, true), { disabled: ro, menu: { section: 'add', title: 'New row…', icon: 'between-horizontal-start' } })
    const offBoard = nonMembers(board, data.characters)
    if (offBoard.length > 0 && !ro) {
      const word = rowLabel(snap.project).toLowerCase()
      const sel = bar.createEl('select', { cls: 'dropdown preset-select', attr: { title: `Put a ${word} that is already in this project onto this board` } })
      sel.createEl('option', { text: `Add ${word}… (${offBoard.length})`, value: '' })
      for (const c of offBoard) sel.createEl('option', { text: c.name, value: c.id })
      sel.addEventListener('change', () => sel.value && this.saveBoard(addBoardMember(board, data.characters, sel.value)))
      choices({ section: 'add', title: `Add ${word}… (${offBoard.length})`, icon: 'user-plus' }, (m) => {
        for (const c of offBoard) m.addItem((i) => i.setTitle(c.name).onClick(() => this.saveBoard(addBoardMember(board, data.characters, c.id))))
      })
    }
    const hiddenRows = board.hiddenRows.map((id) => data.characters.find((c) => c.id === id)).filter((c) => !!c)
    const hiddenCols = board.hiddenCols.map((id) => data.timeline.find((t) => t.id === id)).filter((t) => !!t)
    if (hiddenRows.length + hiddenCols.length > 0) {
      const showRow = (id: string): void => this.saveBoard({ ...board, hiddenRows: board.hiddenRows.filter((r) => r !== id) })
      const showCol = (id: string): void => this.saveBoard({ ...board, hiddenCols: board.hiddenCols.filter((x) => x !== id) })
      choices({ section: 'view', title: `Show hidden… (${hiddenRows.length + hiddenCols.length})`, icon: 'eye-off', hides: true }, (m) => {
        for (const c of hiddenRows) m.addItem((i) => i.setTitle(c.name).onClick(() => showRow(c.id)))
        for (const t of hiddenCols) m.addItem((i) => i.setTitle(t.label).onClick(() => showCol(t.id)))
      }, ro)
      const chips = bar.createDiv({ cls: 'hidden-chips' })
      chips.createSpan({ cls: 'muted', text: 'Hidden:' })
      for (const c of hiddenRows)
        chips.createEl('button', { cls: 'chip', text: `${c.name} ✕` }).addEventListener('click', () => showRow(c.id))
      for (const t of hiddenCols)
        chips.createEl('button', { cls: 'chip', text: `${t.label} ✕` }).addEventListener('click', () => showCol(t.id))
    }

    bar.createDiv({ cls: 'zyx-spacer' })

    // BoardToolbar: show/hide, revision mode, groups, expand, filters, export, zoom.
    // One show/hide menu (#72) for every kind of row, on the grid and the calendar alike.
    const cal = this.calPrefs(board.id)
    const sections = showSections({
      board,
      hasColumnDates: anyColumnDated(data.timeline, data.colGroups),
      hideDatesRow: cal.hideDatesRow === true,
      hasPlaces: boardHasPlacedCards(board, data.characters, data.notes, snap.places),
      hidePlaceRow: cal.hidePlaceRow === true,
      hasDependsOn: dependsOnBars(data),
      hideDependsLines: cal.hideDependsLines === true,
      hasStructure: shownStructure(board) !== null,
      hideStructureRow: cal.hideStructureRow === true,
      hasCalendarRows: data.characters.some(isCalendarRow),
      hideCalendarRows: cal.hideCalendarRows === true,
      hasManuscript: boardManuscriptLevel(board, snap.project) !== null,
      hasPlotRows: data.characters.some((c) => isPlotRow(c) && !isCalendarRow(c)),
      rowWord: words(snap.project).row,
      readOnly: ro
    })
    if (sections.length > 0) {
      const hidden = anyHidden(sections)
      btn('👀', hidden ? 'Show or hide rows (some are hidden)' : 'Show or hide rows', (_e, from) => this.openShowMenu(from, board, sections), {
        active: hidden,
        cls: 'zyx-show-menu',
        menu: { section: 'view', title: 'Show or hide rows…', icon: 'eye', hides: hidden }
      })
    }
    const empty = board.cards.length === 0
    const calendarOn = cal.on === true
    if (!calendarOn) btn('🎓', this.ui.revising ? 'Leave revision mode' : 'Revision mode — hide card titles until clicked', () => this.ui.setRevising(!this.ui.revising), {
      active: this.ui.revising,
      disabled: empty,
      menu: { section: 'view', title: 'Revision mode', icon: 'graduation-cap', checked: this.ui.revising }
    })
    if (this.ui.revising && !calendarOn) {
      btn('👁', 'Reveal every card', () => this.ui.revealAll(true), { disabled: empty, menu: { section: 'view', title: 'Reveal every card', icon: 'eye' } })
      btn('⊘', 'Hide every card again', () => this.ui.revealAll(false), { disabled: empty, menu: { section: 'view', title: 'Hide every card again', icon: 'eye-off' } })
    }
    const hasRowGroups = rowGroupNames(board, data.characters).length > 0
    const levelItems = columnLevelItems(snap.project, colGroupLevels(data.colGroups))
    btn('⊟', 'Collapse or expand all row and column groups', (e) => {
      const m = new Menu()
      m.addItem((i) => i.setTitle('Collapse all rows').setDisabled(!hasRowGroups).onClick(() => this.saveBoardView(withAllRowGroups(board, data.characters, true))))
      m.addItem((i) => i.setTitle('Expand all rows').setDisabled(!hasRowGroups).onClick(() => this.saveBoardView(withAllRowGroups(board, data.characters, false))))
      m.addSeparator()
      for (const { depth, label } of levelItems)
        m.addItem((i) => i.setTitle(label).onClick(() => this.saveBoardView(withColumnsAtLevel(board, data.colGroups, depth))))
      m.addItem((i) =>
        i.setTitle('Expand all columns').setDisabled(levelItems.length === 0).onClick(() => this.saveBoardView(withColumnsAtLevel(board, data.colGroups, null)))
      )
      m.showAtMouseEvent(e)
    }, {
      disabled: store.newerVersion || (!hasRowGroups && levelItems.length === 0),
      menu: { section: 'view', title: 'Collapse or expand groups…', icon: 'fold-vertical' }
    })
    const swapped = this.swapped
    if (!calendarOn) {
      btn(this.ui.allExpanded ? '⤡' : '⤢', this.ui.allExpanded ? 'Collapse all cards' : 'Expand all cards', () => this.ui.setAll(!this.ui.allExpanded), {
        disabled: empty,
        menu: { section: 'view', title: this.ui.allExpanded ? 'Collapse all cards' : 'Expand all cards', icon: this.ui.allExpanded ? 'minimize-2' : 'maximize-2' }
      })
    }
    // Chapters as rows, characters as columns (#42): how this board is drawn, saved per board in Zyx Plot.
    const w = words(snap.project)
    const swapTip = swapped ? `Show ${lower(w.rows)} as rows again` : `Swap rows and columns: ${lower(w.cols)} as rows, ${lower(w.rows)} as columns`
    btn('⇄', swapTip, () => this.toggleSwap(), {
      active: swapped,
      menu: { section: 'view', title: 'Swap rows and columns', icon: 'arrow-left-right', checked: swapped }
    })
    // The calendar view (#60): the same board with time drawn to scale.
    btn('🗓', calendarOn ? 'Back to the grid' : 'Calendar view: the cards by their dates, time to scale', () => this.saveCalPrefs(board.id, { ...cal, on: !calendarOn }), {
      active: calendarOn,
      menu: { section: 'view', title: 'Calendar view', icon: 'calendar-range', checked: calendarOn }
    })
    btn('🔍', this.ui.filtersOpen ? 'Hide filters' : 'Filters', () => {
      this.ui.filtersOpen = !this.ui.filtersOpen
      this.ui.changed()
    }, { active: this.ui.filtersOpen || this.ui.filterActive })
    if (calendarOn) {
      // Its own zoom (Ctrl/Cmd + scroll and pinch too), saved per board in Zyx Plot.
      btn('−', 'Zoom out', () => this.calendar?.zoom(0.5))
      btn('Fit', 'Fit the dates to the window', () => this.calendar?.zoom(null), { active: cal.ppy === undefined })
      btn('+', 'Zoom in', () => this.calendar?.zoom(2))
      btn('⚙', 'Calendar view: rulers and empty stretches', (e) => this.openCalendarMenu(e, board.id), { menu: { section: 'view', title: 'Calendar options…', icon: 'sliders-horizontal' } })
      choices({ section: 'view', title: 'Zoom…', icon: 'zoom-in' }, (m) => {
        m.addItem((i) => i.setTitle('Zoom in').setIcon('zoom-in').onClick(() => this.calendar?.zoom(2)))
        m.addItem((i) => i.setTitle('Zoom out').setIcon('zoom-out').onClick(() => this.calendar?.zoom(0.5)))
        m.addItem((i) => i.setTitle('Fit to the screen').setIcon('maximize').onClick(() => this.calendar?.zoom(null)))
      })
    } else {
      btn('−', 'Zoom out', () => this.zoom('out'), { disabled: store.newerVersion })
      btn(`${Math.round((board.zoom || 1) * 100)}%`, 'Reset zoom (Ctrl/Cmd + scroll also zooms)', () => this.zoom('reset'), { disabled: store.newerVersion })
      btn('+', 'Zoom in', () => this.zoom('in'), { disabled: store.newerVersion })
      choices({ section: 'view', title: `Zoom… (${Math.round((board.zoom || 1) * 100)}%)`, icon: 'zoom-in' }, (m) => {
        m.addItem((i) => i.setTitle('Zoom in').setIcon('zoom-in').onClick(() => this.zoom('in')))
        m.addItem((i) => i.setTitle('Zoom out').setIcon('zoom-out').onClick(() => this.zoom('out')))
        m.addItem((i) => i.setTitle('100%').setIcon('rotate-ccw').onClick(() => this.zoom('reset')))
      }, store.newerVersion)
    }
    btn('📤', 'Export board to a Markdown note or a spreadsheet…', () => new ExportModal(this.plugin, store, board.id, this.ui).open(), { menu: { section: 'more', title: 'Export…', icon: 'share' } })
    // Help (#112), always the last button: the tutorial and other pages, in the browser.
    const help = btn('', 'Help', (e) => showHelpMenu(e), { cls: 'zyx-help', menu: { section: 'more', title: 'Help…', icon: 'circle-help' } })
    setIcon(help, 'circle-help')
  }

  // ── Board actions (shared with commands) ───────────────────────────────

  get activeStore(): ProjectStore | null {
    return this.store
  }

  saveBoard(next: Board): void {
    void this.store?.mutate((root) => api.saveBoard(root, next))
  }

  /** #160: zoom and collapsed groups: how the board looks, which a locked project still allows. */
  saveBoardView(next: Board): void {
    void this.store?.mutateView((root) => api.saveBoard(root, next))
  }

  zoom(direction: 'in' | 'out' | 'reset'): void {
    const data = this.store?.board(this.boardId)
    if (data) this.saveBoardView({ ...data.board, zoom: stepZoom(data.board.zoom || 1, direction) })
  }

  async addBoard(): Promise<void> {
    // #143: a new board starts with the project's default structure, which can be changed here.
    const got = await askBoard(this.app, {
      title: 'New board',
      cta: 'Create',
      structure: { choices: structureChoices(null), value: defaultStructureOf(this.store?.snapshot?.project) }
    })
    if (got) {
      const before = new Set(this.store?.snapshot?.boards.map((b) => b.board.id))
      await this.store?.mutate((root) => api.createBoard(root, got.name, got.description))
      const created = this.store?.snapshot?.boards.find((b) => !before.has(b.board.id))
      if (created && got.structure) {
        const next = withStructureChosen(created.board, got.structure, orderedColumnIds(created.timeline, created.colGroups))
        await this.store?.mutate((root) => api.saveBoard(root, next))
      }
      if (created) this.selectBoard(created.board.id)
    }
  }
  /** Edit a board's name, description (#34) and Manuscript level (#106). */
  async editBoard(b: Board): Promise<void> {
    const store = this.store
    const project = store?.snapshot?.project
    if (!store || !project) return
    const own = manuscriptLevel(b)
    const projectLevel = manuscriptLevel(project)
    const got = await askBoard(this.app, {
      title: 'Edit board',
      cta: 'Save',
      name: b.name,
      description: b.description,
      manuscript: {
        choices: manuscriptLevelChoices(timelineLevelLabels(project), own),
        projectLabel: projectLevel === null ? null : levelLabel(project, projectLevel),
        value: own
      },
      // #143: switching keeps every structure's changes; Reset forgets one's.
      structure: {
        choices: structureChoices(b),
        value: shownStructure(b)?.id ?? null,
        confirmReset: (name) =>
          confirmAction(this.app, {
            title: `Reset ${name}?`,
            message: `Forget what you changed in ${name} on this board (beats moved, renamed or removed, and hints) and spread its beats afresh. Other structures are kept.`,
            cta: 'Reset'
          })
      }
    })
    if (!got) return
    const level = got.manuscriptLevel ?? null
    if (level !== own && !(await this.confirmBoardLevel(b.id, own ?? projectLevel, level ?? projectLevel))) return
    if (got.name !== b.name || got.description !== (b.description ?? '')) await store.mutate((root) => api.renameBoard(root, b.id, got.name, got.description))
    if (level !== own) {
      const now = store.board(b.id)?.board
      if (!now) return
      const { manuscriptLevel: _old, ...rest } = now
      await store.mutate((root) => api.saveBoard(root, level === null ? rest : { ...rest, manuscriptLevel: level }))
    }
    const wanted = got.structure ?? null
    if (wanted === (shownStructure(b)?.id ?? null) && !got.structureReset) return
    const data = store.board(b.id)
    if (!data) return
    const cols = orderedColumnIds(data.timeline, data.colGroups)
    let next = withStructureChosen(data.board, wanted, cols)
    if (wanted !== null && got.structureReset) next = withStructureReset(next, wanted, cols)
    await store.mutate((root) => api.saveBoard(root, next))
  }

  /** Ask before a board's new Manuscript level hides its manuscript cards (#106, as #121 for the project). */
  private async confirmBoardLevel(boardId: string, from: number | null, to: number | null): Promise<boolean> {
    const snap = this.store?.snapshot
    const data = snap?.boards.find((d) => d.board.id === boardId)
    if (!snap || !data || from === null) return true
    const count = cardsHiddenByLevel([data], from, to)
    if (count === 0) return true
    return confirmAction(this.app, { title: 'Hide manuscript cards?', message: hiddenCardsMessage(count, levelLabel(snap.project, from)), cta: 'Hide and save' })
  }
  async deleteBoard(b: Board): Promise<void> {
    const ok = await confirmAction(this.app, {
      title: 'Delete board',
      // #131: the folder goes to the trash, so say what goes with it.
      message: `Delete board "${b.name}"? Its cards, notes, columns and column groups go to the trash, where you can get them back. Characters, places and family trees stay in the project.`,
      cta: 'Delete',
      danger: true
    })
    if (ok) await this.store?.mutate((root) => api.deleteBoard(root, b.id))
  }
  async savePreset(board: Board): Promise<void> {
    const name = await askText(this.app, { title: 'Save preset', placeholder: 'Preset name', cta: 'Save' })
    if (!name || !name.trim()) return
    const presets = board.presets.filter((p) => p.name !== name.trim())
    presets.push({ name: name.trim(), hiddenRows: [...board.hiddenRows], hiddenCols: [...board.hiddenCols] })
    this.saveBoard({ ...board, presets })
  }

  get boardUi(): BoardUi {
    return this.ui
  }

  /** Save a change to a card's note from the card menu (StoryLine #234, #235). */
  private async saveNote(boardId: string, noteId: string, patch: CardMenuPatch & Pick<Partial<Note>, 'hover'> | DatePatch | PlacePatch | Pick<Note, 'extra'>): Promise<void> {
    // The board's notes have no body, so start from the full note or the save would empty it.
    const store = this.store
    if (!store) return
    const full = await api.getNote(store.root, boardId, noteId)
    await store.mutate((root) => api.saveNote(root, boardId, { ...full, ...patch }))
  }

  private gridHost(): GridHost {
    const isReadOnly = (): boolean => this.store?.readOnly ?? true
    const canChangeView = (): boolean => !!this.store && !this.store.newerVersion
    return {
      get readOnly() {
        return isReadOnly()
      },
      settings: () => this.plugin.prefs,
      statuses: () => {
        const p = this.store?.snapshot?.project
        return p ? cardStatuses(p) : []
      },
      manuscriptLevel: () => {
        const p = this.store?.snapshot?.project
        return p ? manuscriptLevel(p) : null
      },
      places: () => this.store?.snapshot?.places ?? [],
      newPlace: (boardId, noteId) => {
        const store = this.store
        if (!store) return
        this.plugin.forms.newPlace(store, (id) => {
          const note = store.board(boardId)?.notes.find((n) => n.id === noteId)
          // Added to the card's places (#124), not instead of them.
          if (id && note) void this.saveNote(boardId, noteId, placePatch(note, [...(note.places ?? []), id]))
        })
      },
      words: () => words(this.store?.snapshot?.project),
      saveBoard: (b) => this.saveBoard(b),
      saveBoardView: (b) => this.saveBoardView(b),
      get canChangeView() {
        return canChangeView()
      },
      createCard: async (input: NewCardInput) => {
        await this.store?.mutate((root) => api.createCard(root, input))
      },
      updateCard: (boardId: string, card: Card) => void this.store?.mutate((root) => api.updateCard(root, boardId, card)),
      deleteCard: (boardId: string, cardId: string) => void this.store?.mutate((root) => api.deleteCard(root, boardId, cardId)),
      deleteCardAndNote: (boardId: string, noteId: string) => void this.store?.mutate((root) => api.deleteNote(root, boardId, noteId)),
      openNote: (boardId, noteId) => this.store && this.plugin.notes.openNote(this.store, boardId, noteId),
      saveNote: (boardId, noteId, patch) => this.saveNote(boardId, noteId, patch),
      chooseImage: (boardId, noteId, current) => {
        if (!this.store) return
        new ImagePicker(this.app, this.store, boardId, current, (image) => void this.saveNote(boardId, noteId, { image })).open()
      },
      editHoverText: (boardId, noteId, current) => {
        void askHoverText(this.app, current).then((hover) => {
          if (hover !== null) void this.saveNote(boardId, noteId, { hover: hover || undefined })
        })
      },
      openEntityNote: (boardId, kind, id) => this.store && this.plugin.notes.openEntity(this.store, boardId, kind, id),
      calendars: () => this.store?.calendars ?? [],
      dateCalendars: (boardId) => this.dateCalendars(boardId),
      editCardDate: (boardId, noteId) => void this.editCardDate(boardId, noteId),
      hideCalendarRows: (boardId) => this.calPrefs(boardId).hideCalendarRows === true,
      datesRow: (boardId) => this.calPrefs(boardId).hideDatesRow !== true,
      placeRow: (boardId) => this.calPrefs(boardId).hidePlaceRow !== true,
      structureRow: (boardId) => this.calPrefs(boardId).hideStructureRow !== true,
      hideStructureRow: (boardId) => this.saveCalPrefs(boardId, { ...this.calPrefs(boardId), hideStructureRow: true }),
      editBoard: (boardId) => {
        const b = this.store?.snapshot?.boards.find((d) => d.board.id === boardId)?.board
        if (b) void this.editBoard(b)
      },
      editColumnDate: (boardId, kind, id) => this.editColumnDate(boardId, kind, id),
      askPosition: (opts) => askPosition(this.app, opts),
      dependsLines: (boardId) => this.calPrefs(boardId).hideDependsLines !== true,
      editDependsOn: (boardId, noteId) => void this.editDependsOn(boardId, noteId),
      swappedHeadWidth: (boardId) => (this.root === null ? undefined : this.plugin.prefs.swappedHeaderWidths[swapKey(this.root, boardId)]),
      saveSwappedHeadWidth: (boardId, width) => {
        if (this.root === null) return
        const key = swapKey(this.root, boardId)
        const widths = { ...this.plugin.prefs.swappedHeaderWidths }
        if (width === null) delete widths[key]
        else widths[key] = Math.round(width)
        this.plugin.prefs.swappedHeaderWidths = widths
        // Saving redraws every board tab, this one included.
        void this.plugin.saveSettings()
      },
      chooseCardPlace: (opts) => {
        const project = this.store?.snapshot?.project
        const levels = project ? timelineLevelLabels(project) : ['Column']
        return askCardPlace(this.app, {
          ...opts,
          title: 'Move card',
          rowWord: project ? rowLabel(project) : 'Row',
          colWord: levels[levels.length - 1] ?? 'Column'
        })
      },
      chooseCardSpan: (opts) => {
        const project = this.store?.snapshot?.project
        const levels = project ? timelineLevelLabels(project) : ['Column']
        return askCardSpan(this.app, { ...opts, colWord: levels[levels.length - 1] ?? 'Column' })
      },
      copyLink: (boardId, target, how) => this.store && void this.plugin.links.copyLink(this.store.root, boardId, target, how),
      // `assets/<file>` is the project's assets folder since schema 5 (#87).
      resolveAsset: (_boardId, src) => this.app.vault.adapter.getResourcePath(join(this.root ?? '', src)),
      askText: (opts) => askText(this.app, opts),
      confirm: (opts) => confirmAction(this.app, opts),
      choose: (opts) => chooseAction(this.app, opts)
    }
  }
}

/**
 * Export one board: as a Markdown note (StoryLine's ExportDialog, #125), or as
 * a spreadsheet of card titles — a CSV file or a table on the clipboard (#18),
 * or an Excel file with merged cells (#19).
 */
class ExportModal extends Modal {
  private format: 'markdown' | 'csv' = 'markdown'
  private readonly md = { scenes: true, plotRows: true, includeNotes: true, includePlaces: true }
  /** Spreadsheet: only what the board shows now (hidden rows/columns, filters). */
  private visibleOnly = true
  /** Spreadsheet: the place after each title (#127). Off, as cells are small. */
  private sheetPlaces = false

  constructor(
    private readonly plugin: ZyxPlotPlugin,
    private readonly store: ProjectStore,
    private readonly boardId: string,
    private readonly ui: BoardUi
  ) {
    super(plugin.app)
  }
  override onOpen(): void {
    this.modalEl.addClass('zyx-plot')
    this.setTitle('Export board')
    this.render()
  }

  private render(): void {
    const { contentEl } = this
    contentEl.empty()
    new Setting(contentEl).setName('Format').addDropdown((d) =>
      d
        .addOption('markdown', 'Markdown note')
        .addOption('csv', 'Spreadsheet (Excel or CSV)')
        .setValue(this.format)
        .onChange((v) => {
          this.format = v === 'csv' ? 'csv' : 'markdown'
          this.render()
        })
    )
    if (this.format === 'markdown') this.renderMarkdown(contentEl)
    else this.renderSpreadsheet(contentEl)
  }

  /** Projects without places see no switch for them. */
  private get hasPlaces(): boolean {
    return (this.store.snapshot?.places.length ?? 0) > 0
  }

  private renderMarkdown(contentEl: HTMLElement): void {
    const opts = this.md
    contentEl.createEl('p', {
      cls: 'muted',
      text: 'Writes the board as one Markdown note next to the project folder. Use Obsidian’s “Export to PDF” on it for a PDF.'
    })
    new Setting(contentEl).setName('Scenes').setDesc('The column tree, each level’s own note under it.').addToggle((t) => t.setValue(opts.scenes).onChange((v) => (opts.scenes = v)))
    new Setting(contentEl).setName('Plot rows').setDesc('Each plot row’s cards in column order.').addToggle((t) => t.setValue(opts.plotRows).onChange((v) => (opts.plotRows = v)))
    new Setting(contentEl).setName('Include note text').setDesc('Off: headings and titles only (an outline).').addToggle((t) => t.setValue(opts.includeNotes).onChange((v) => (opts.includeNotes = v)))
    if (this.hasPlaces) {
      new Setting(contentEl).setName('Include places').setDesc('Where each scene and each plot-row card happens.').addToggle((t) => t.setValue(opts.includePlaces).onChange((v) => (opts.includePlaces = v)))
    }
    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText('Export')
        .setCta()
        .onClick(async () => {
          if (!opts.scenes && !opts.plotRows) {
            new Notice('Choose scenes, plot rows, or both.')
            return
          }
          this.close()
          try {
            const result = await api.exportDocument(this.store.root, this.boardId, { ...opts, format: 'markdown' })
            if (result) {
              new Notice(`Exported to ${result.path}`)
              await this.plugin.notes.openFile(result.path, false)
            }
          } catch (err) {
            new Notice(`Export failed: ${err instanceof Error ? err.message : String(err)}`)
          }
        })
    )
  }

  private renderSpreadsheet(contentEl: HTMLElement): void {
    contentEl.createEl('p', {
      cls: 'muted',
      text: 'Card titles on the board’s grid, without note text. The file is written next to the project folder. Excel keeps column groups and cards that span columns as merged cells, with bold, frozen headers; Google Sheets and LibreOffice open it too. CSV is plain text for any program. “Copy as table” lets you paste straight into Excel or Google Sheets.'
    })
    new Setting(contentEl)
      .setName('Only what the board shows')
      .setDesc('Leave out hidden rows and columns, and what the filters hide. Off: every row and column on the board.')
      .addToggle((t) => t.setValue(this.visibleOnly).onChange((v) => (this.visibleOnly = v)))
    if (this.hasPlaces) {
      new Setting(contentEl).setName('Include places').setDesc('The place after each card’s title, as in “Meets Korvaan (Library)”.').addToggle((t) => t.setValue(this.sheetPlaces).onChange((v) => (this.sheetPlaces = v)))
    }
    new Setting(contentEl)
      .addButton((b) => b.setButtonText('Copy as table').onClick(() => void this.copyTable()))
      .addButton((b) => b.setButtonText('Export CSV').onClick(() => void this.saveCsv()))
      .addButton((b) =>
        b
          .setButtonText('Export Excel')
          .setCta()
          .onClick(() => void this.saveXlsx())
      )
  }

  /** The board as a sheet, or null (with a notice) when there is nothing to export. */
  private sheet(): { layout: SheetLayout; name: string } | null {
    const snap = this.store.snapshot
    const data = this.store.board(this.boardId)
    if (!snap || !data) {
      new Notice('The board is no longer open.')
      return null
    }
    const ui = this.ui
    const filters = this.visibleOnly
      ? {
          rowFilter: ui.rowFilter,
          colFilter: ui.colFilter,
          statusFilter: ui.statusFilter,
          progressFilter: ui.progressFilter,
          statusIds: new Set(cardStatuses(snap.project).map((s) => s.id)),
          placeFilter: ui.placeFilter,
          places: snap.places
        }
      : null
    const layout = buildBoardLayout(data, boardForExport(data, filters), snap.project, this.sheetPlaces ? snap.places : [])
    return { layout, name: data.board.name }
  }

  private async saveCsv(): Promise<void> {
    const got = this.sheet()
    if (!got) return
    this.close()
    try {
      const path = await this.plugin.saveSpreadsheet(this.store.root, toCsv(got.layout.cells), got.name)
      new Notice(`Exported to ${path}`, 8000)
    } catch (err) {
      new Notice(`Export failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  private async saveXlsx(): Promise<void> {
    const got = this.sheet()
    if (!got) return
    this.close()
    try {
      const path = await this.plugin.saveWorkbook(this.store.root, toXlsx(got.layout, got.name), got.name)
      new Notice(`Exported to ${path}`, 8000)
    } catch (err) {
      new Notice(`Export failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  private async copyTable(): Promise<void> {
    const got = this.sheet()
    if (!got) return
    const tsv = toTsv(got.layout.cells)
    try {
      // HTML keeps a cell's several titles on separate lines when pasted; the
      // tab-separated text is for anything that only takes plain text.
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([toHtmlTable(got.layout.cells)], { type: 'text/html' }),
          'text/plain': new Blob([tsv], { type: 'text/plain' })
        })
      ])
    } catch {
      try {
        await navigator.clipboard.writeText(tsv)
      } catch (err) {
        new Notice(`Copy failed: ${err instanceof Error ? err.message : String(err)}`)
        return
      }
    }
    this.close()
    new Notice('Board copied as a table. Paste it into Google Sheets or Excel.')
  }

  override onClose(): void {
    this.contentEl.empty()
  }
}
