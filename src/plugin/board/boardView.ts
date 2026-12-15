import { ItemView, Menu, Notice, Setting, Modal, type ViewStateResult, type WorkspaceLeaf } from 'obsidian'
import type { Board, Card, Note } from '@shared/types'
import { isPlotRow } from '@shared/types'
import type { NewCardInput } from '@shared/ipc'
import { cardStatuses } from '@shared/cardStatus'
import type { CardMenuPatch } from '@shared/cardMenu'
import { manuscriptLevel } from '@shared/manuscript'
import { rowLabel, timelineLevelLabels } from '@shared/project'
import { stepZoom } from '@shared/menu'
import { moveAfter, moveBefore } from '@renderer/lib/reorder'
import { boardTabTitle } from './boardTab'
import {
  addBoardMember,
  colGroupLevels,
  columnLevelItems,
  nonMembers,
  rowGroupNames,
  withAllRowGroups,
  withColumnsAtLevel
} from '@renderer/components/board/grid-utils'
import { api } from '../../storyline/preload'
import type ZyxPlotPlugin from '../main'
import type { ProjectStore } from '../store'
import { askBoard, askCardPlace, askHoverText, askText, confirmAction } from '../ui/prompt'
import { movedBoard } from './moves'
import { el } from '../ui/dom'
import { BoardGrid, type GridHost, type GridTarget } from './boardGrid'
import type { ResolvedItem } from '../deepLink'
import { addLinkItems } from '../ui/linkMenu'
import { longPressToContextMenu } from '../ui/longPress'
import { isSwapped, swapKey, withSwapped } from './swap'
import { BoardUi } from './boardUi'
import { renderFilterBar } from './filterBar'
import { boardForExport, buildBoardLayout, toCsv, toHtmlTable, toTsv, type SheetLayout } from './spreadsheet'
import { toXlsx } from './xlsx'
import { join, normalize } from '@main/data/paths'
import { detachedNotice } from '../views/projectView'
import { renderProjectNav } from '../views/projectNav'
import { ImagePicker } from '../notes'
import { CardDateModal, type DatePatch } from '../views/cardDate'
import { GREGORIAN } from '../../core/dates'
import { noteDateNotices } from '../../core/boardDates'

export const BOARD_VIEW = 'zyx-plot-board'
const MIME_BOARD = 'application/x-znstoryline-board'

interface BoardViewState extends Record<string, unknown> {
  root?: string
  boardId?: string | null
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
  private headerEl!: HTMLElement
  private mainEl!: HTMLElement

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
    return name ? `${name} — board` : 'Zyx Plot board'
  }
  override getIcon(): string {
    return 'layout-grid'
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

  override async onOpen(): Promise<void> {
    const c = this.contentEl
    c.empty()
    c.addClass('zyx-plot', 'boards-view')
    this.headerEl = c.createDiv({ cls: 'zyx-board-header' })
    this.mainEl = c.createDiv({ cls: 'board-main' })
    this.grid = new BoardGrid(this.mainEl, this.gridHost(), this.ui)
    this.register(() => this.grid?.destroy())
    this.register(this.plugin.onStoreChange(() => this.followStore()))
    // Long-press opens the right-click menus on a touch screen (#47).
    this.register(longPressToContextMenu(this.contentEl))
    this.refresh()
  }

  override async onClose(): Promise<void> {
    this.unsubscribe?.()
    this.unsubscribe = null
    // Leaving the board closes the note it opened to the side (#6).
    this.plugin.notes.closeSideFrom(this.leaf)
  }

  /** Another project was opened: let go of ours rather than reopening it (see ProjectView). */
  private followStore(): void {
    const current = this.plugin.store
    if (current && this.root !== null && normalize(current.root) === normalize(this.root)) {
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
      if (this.root !== null && this.plugin.store && normalize(this.plugin.store.root) !== normalize(this.root)) {
        detachedNotice(this.headerEl, this.root, () => void this.attach(this.root!))
        return
      }
      this.headerEl.createEl('p', { cls: 'muted placeholder', text: this.root === null ? 'No project open.' : 'Loading…' })
      return
    }
    const data = store.board(this.boardId)
    if (data && data.board.id !== this.boardId) this.boardId = data.board.id
    ;(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.()
    renderProjectNav(this.headerEl, { plugin: this.plugin, store, leaf: this.leaf, current: 'boards', boardId: this.boardId })

    if (store.readOnly) {
      this.headerEl.createDiv({
        cls: 'zyx-banner',
        text: 'Read-only: this project was saved by a newer version. Update Zyx Plot to edit it.'
      })
    }
    if (store.error) {
      const bar = this.headerEl.createDiv({ cls: 'zyx-banner zyx-error' })
      bar.createSpan({ text: store.error })
      bar.createEl('button', { text: '✕', cls: 'clickable-icon' }).addEventListener('click', () => {
        store.error = null
        this.refresh()
      })
    }
    this.renderTabs(store)
    if (data) {
      if (this.ui.filtersOpen) renderFilterBar(this.headerEl, data, cardStatuses(snap.project), this.ui)
      this.renderToolbar(store)
    } else {
      this.headerEl.createEl('p', { cls: 'muted placeholder', text: 'No boards. Create one with the + above.' })
    }
    this.grid?.setSwapped(this.swapped)
    this.grid?.setData(data)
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
      onSave: async (patch) => {
        await this.saveNote(boardId, noteId, patch)
        const data = store.board(boardId)
        const notices = patch.date && data ? noteDateNotices(data, noteId, store.calendars) : []
        // A notice, never a block: the author decides (a prophecy, a memory…).
        if (notices.length) new Notice(`${notices.join('\n')}\nSaved anyway.`, 10000)
      }
    }).open()
  }

  private renderTabs(store: ProjectStore): void {
    const snap = store.snapshot!
    const tabs = this.headerEl.createDiv({ cls: 'board-tabs' })
    const ids = snap.boards.map((b) => b.board.id)
    for (const { board: b } of snap.boards) {
      const tab = el('div', {
        cls: ['board-tab', b.id === this.boardId && 'active'],
        text: b.name,
        attr: { draggable: store.readOnly ? undefined : 'true' },
        title: boardTabTitle(b),
        on: {
          click: () => this.selectBoard(b.id),
          dblclick: () => void this.editBoard(b),
          contextmenu: (e) => {
            e.preventDefault()
            const m = new Menu()
            m.addItem((i) => i.setTitle('Edit board…').setIcon('pencil').onClick(() => void this.editBoard(b)))
            // Which calendars the card date line shows (#59). A second menu, as Obsidian has no public submenu.
            const at = { x: e.clientX, y: e.clientY }
            m.addItem((i) => i.setTitle('Dates on cards…').setIcon('calendar').onClick(() => window.setTimeout(() => this.openDatesMenu(b.id, at), 0)))
            // Reorder without dragging (#48), as dragging the tab does.
            const left = movedBoard(ids, b.id, -1)
            const right = movedBoard(ids, b.id, 1)
            m.addItem((i) => i.setTitle('Move left').setIcon('arrow-left').setDisabled(!left || store.readOnly).onClick(() => left && void store.mutate((root) => api.reorderBoards(root, left))))
            m.addItem((i) => i.setTitle('Move right').setIcon('arrow-right').setDisabled(!right || store.readOnly).onClick(() => right && void store.mutate((root) => api.reorderBoards(root, right))))
            m.addItem((i) => i.setTitle('Delete').setIcon('trash').setWarning(true).onClick(() => void this.deleteBoard(b)))
            m.addSeparator()
            addLinkItems(m, (how) => void this.plugin.links.copyLink(store.root, b.id, { kind: 'board' }, how), { heading: false })
            m.showAtMouseEvent(e)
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
      })
      tabs.append(tab)
    }
    tabs.append(el('button', { cls: 'board-tab add', text: '+', title: 'New board', on: { click: () => void this.addBoard() } }))
  }

  private renderToolbar(store: ProjectStore): void {
    const snap = store.snapshot!
    const data = store.board(this.boardId)!
    const board = data.board
    const ro = store.readOnly
    const bar = this.headerEl.createDiv({ cls: 'board-toolbar' })
    const btn = (text: string, title: string, onClick: () => void, opts: { active?: boolean; disabled?: boolean; cls?: string } = {}): HTMLButtonElement => {
      const b = bar.createEl('button', { cls: ['zyx-btn', opts.cls ?? '', opts.active ? 'is-active' : ''].join(' '), text, attr: { title } })
      b.disabled = !!opts.disabled
      b.addEventListener('click', onClick)
      return b
    }

    // Presets / add row and column / off-board characters / hidden chips (BoardsView).
    if (board.presets.length > 0) {
      const sel = bar.createEl('select', { cls: 'dropdown preset-select' })
      sel.createEl('option', { text: 'Presets…', value: '' })
      for (const p of board.presets) sel.createEl('option', { text: p.name, value: p.name })
      sel.disabled = ro
      sel.addEventListener('change', () => {
        const preset = board.presets.find((p) => p.name === sel.value)
        if (preset) this.saveBoard({ ...board, hiddenRows: [...preset.hiddenRows], hiddenCols: [...preset.hiddenCols] })
      })
    }
    btn('Save preset', 'Save which rows and columns are hidden, by name', () => void this.savePreset(board), { disabled: ro })
    btn('+ Column', 'New column', () => this.plugin.forms.timeline(store, board.id, null), { disabled: ro })
    btn('+ Row', 'New row', () => this.plugin.forms.character(store, board.id, null, true), { disabled: ro })
    const offBoard = nonMembers(board, data.characters)
    if (offBoard.length > 0 && !ro) {
      const word = rowLabel(snap.project).toLowerCase()
      const sel = bar.createEl('select', { cls: 'dropdown preset-select', attr: { title: `Put a ${word} that is already in this project onto this board` } })
      sel.createEl('option', { text: `Add ${word}… (${offBoard.length})`, value: '' })
      for (const c of offBoard) sel.createEl('option', { text: c.name, value: c.id })
      sel.addEventListener('change', () => sel.value && this.saveBoard(addBoardMember(board, data.characters, sel.value)))
    }
    const hiddenRows = board.hiddenRows.map((id) => data.characters.find((c) => c.id === id)).filter((c) => !!c)
    const hiddenCols = board.hiddenCols.map((id) => data.timeline.find((t) => t.id === id)).filter((t) => !!t)
    if (hiddenRows.length + hiddenCols.length > 0) {
      const chips = bar.createDiv({ cls: 'hidden-chips' })
      chips.createSpan({ cls: 'muted', text: 'Hidden:' })
      for (const c of hiddenRows)
        chips.createEl('button', { cls: 'chip', text: `${c.name} ✕` }).addEventListener('click', () =>
          this.saveBoard({ ...board, hiddenRows: board.hiddenRows.filter((r) => r !== c.id) })
        )
      for (const t of hiddenCols)
        chips.createEl('button', { cls: 'chip', text: `${t.label} ✕` }).addEventListener('click', () =>
          this.saveBoard({ ...board, hiddenCols: board.hiddenCols.filter((x) => x !== t.id) })
        )
    }

    bar.createDiv({ cls: 'zyx-spacer' })

    // BoardToolbar: row-kind toggles, revision mode, groups, expand, filters, export, zoom.
    const setFlag = (key: 'hidePlotRows' | 'hideCharacterRows' | 'hideManuscriptRow', on: boolean): void => {
      const next = { ...board }
      if (on) next[key] = true
      else delete next[key]
      this.saveBoard(next)
    }
    if (manuscriptLevel(snap.project) !== null) {
      const hide = board.hideManuscriptRow ?? false
      btn('📖', hide ? 'Show the Manuscript row' : 'Hide the Manuscript row', () => setFlag('hideManuscriptRow', !hide), { active: hide, disabled: ro })
    }
    if (data.characters.some(isPlotRow)) {
      const hidePlot = board.hidePlotRows ?? false
      const hideChars = board.hideCharacterRows ?? false
      btn('📋', hidePlot ? 'Show plot rows' : 'Hide plot rows', () => setFlag('hidePlotRows', !hidePlot), { active: hidePlot, disabled: ro })
      btn('👥', hideChars ? 'Show character rows' : 'Hide character rows', () => setFlag('hideCharacterRows', !hideChars), { active: hideChars, disabled: ro })
    }
    const empty = board.cards.length === 0
    btn('🎓', this.ui.revising ? 'Leave revision mode' : 'Revision mode — hide card titles until clicked', () => this.ui.setRevising(!this.ui.revising), {
      active: this.ui.revising,
      disabled: empty
    })
    if (this.ui.revising) {
      btn('👁', 'Reveal every card', () => this.ui.revealAll(true), { disabled: empty })
      btn('⊘', 'Hide every card again', () => this.ui.revealAll(false), { disabled: empty })
    }
    const hasRowGroups = rowGroupNames(board, data.characters).length > 0
    const levelItems = columnLevelItems(snap.project, colGroupLevels(data.colGroups))
    const groupsBtn = btn('⊟', 'Collapse or expand all row and column groups', () => {}, { disabled: ro || (!hasRowGroups && levelItems.length === 0) })
    groupsBtn.onclick = (e) => {
      const m = new Menu()
      m.addItem((i) => i.setTitle('Collapse all rows').setDisabled(!hasRowGroups).onClick(() => this.saveBoard(withAllRowGroups(board, data.characters, true))))
      m.addItem((i) => i.setTitle('Expand all rows').setDisabled(!hasRowGroups).onClick(() => this.saveBoard(withAllRowGroups(board, data.characters, false))))
      m.addSeparator()
      for (const { depth, label } of levelItems)
        m.addItem((i) => i.setTitle(label).onClick(() => this.saveBoard(withColumnsAtLevel(board, data.colGroups, depth))))
      m.addItem((i) =>
        i.setTitle('Expand all columns').setDisabled(levelItems.length === 0).onClick(() => this.saveBoard(withColumnsAtLevel(board, data.colGroups, null)))
      )
      m.showAtMouseEvent(e)
    }
    const swapped = this.swapped
    btn(this.ui.allExpanded ? '⤡' : '⤢', this.ui.allExpanded ? 'Collapse all cards' : 'Expand all cards', () => this.ui.setAll(!this.ui.allExpanded), {
      disabled: empty
    })
    // Chapters as rows, characters as columns (#42): how this board is drawn, saved per board in Zyx Plot.
    btn('⇄', swapped ? 'Show characters as rows again' : 'Swap rows and columns: chapters as rows, characters as columns', () => this.toggleSwap(), {
      active: swapped
    })
    btn('🔍', this.ui.filtersOpen ? 'Hide filters' : 'Filters', () => {
      this.ui.filtersOpen = !this.ui.filtersOpen
      this.ui.changed()
    }, { active: this.ui.filtersOpen || this.ui.filterActive })
    btn('−', 'Zoom out', () => this.zoom('out'), { disabled: ro })
    btn(`${Math.round((board.zoom || 1) * 100)}%`, 'Reset zoom (Ctrl/Cmd + scroll also zooms)', () => this.zoom('reset'), { disabled: ro })
    btn('+', 'Zoom in', () => this.zoom('in'), { disabled: ro })
    btn('📤', 'Export board to a Markdown note or a spreadsheet…', () => new ExportModal(this.plugin, store, board.id, this.ui).open())
  }

  // ── Board actions (shared with commands) ───────────────────────────────

  get activeStore(): ProjectStore | null {
    return this.store
  }

  saveBoard(next: Board): void {
    void this.store?.mutate((root) => api.saveBoard(root, next))
  }

  zoom(direction: 'in' | 'out' | 'reset'): void {
    const data = this.store?.board(this.boardId)
    if (data) this.saveBoard({ ...data.board, zoom: stepZoom(data.board.zoom || 1, direction) })
  }

  async addBoard(): Promise<void> {
    const got = await askBoard(this.app, { title: 'New board', cta: 'Create' })
    if (got) {
      const before = new Set(this.store?.snapshot?.boards.map((b) => b.board.id))
      await this.store?.mutate((root) => api.createBoard(root, got.name, got.description))
      const created = this.store?.snapshot?.boards.find((b) => !before.has(b.board.id))
      if (created) this.selectBoard(created.board.id)
    }
  }
  /** Edit a board's name and description (#34). */
  async editBoard(b: Board): Promise<void> {
    const got = await askBoard(this.app, { title: 'Edit board', cta: 'Save', name: b.name, description: b.description })
    if (!got || (got.name === b.name && got.description === (b.description ?? ''))) return
    await this.store?.mutate((root) => api.renameBoard(root, b.id, got.name, got.description))
  }
  async deleteBoard(b: Board): Promise<void> {
    const ok = await confirmAction(this.app, {
      title: 'Delete board',
      message: `Delete board "${b.name}"? Card placements are lost; notes are kept.`,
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
  private async saveNote(boardId: string, noteId: string, patch: CardMenuPatch & Pick<Partial<Note>, 'hover'> | DatePatch): Promise<void> {
    // The board's notes have no body, so start from the full note or the save would empty it.
    const store = this.store
    if (!store) return
    const full = await api.getNote(store.root, boardId, noteId)
    await store.mutate((root) => api.saveNote(root, boardId, { ...full, ...patch }))
  }

  private gridHost(): GridHost {
    const isReadOnly = (): boolean => this.store?.readOnly ?? true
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
      saveBoard: (b) => this.saveBoard(b),
      createCard: async (input: NewCardInput) => {
        await this.store?.mutate((root) => api.createCard(root, input))
      },
      updateCard: (boardId: string, card: Card) => void this.store?.mutate((root) => api.updateCard(root, boardId, card)),
      deleteCard: (boardId: string, cardId: string) => void this.store?.mutate((root) => api.deleteCard(root, boardId, cardId)),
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
      copyLink: (boardId, target, how) => this.store && void this.plugin.links.copyLink(this.store.root, boardId, target, how),
      resolveAsset: (boardId, src) => this.app.vault.adapter.getResourcePath(join(this.root ?? '', 'boards', boardId, src)),
      askText: (opts) => askText(this.app, opts),
      confirm: (opts) => confirmAction(this.app, opts)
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
  private readonly md = { scenes: true, plotRows: true, includeNotes: true }
  /** Spreadsheet: only what the board shows now (hidden rows/columns, filters). */
  private visibleOnly = true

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

  private renderMarkdown(contentEl: HTMLElement): void {
    const opts = this.md
    contentEl.createEl('p', {
      cls: 'muted',
      text: 'Writes the board as one Markdown note next to the project folder. Use Obsidian’s “Export to PDF” on it for a PDF.'
    })
    new Setting(contentEl).setName('Scenes').setDesc('The column tree, each level’s own note under it.').addToggle((t) => t.setValue(opts.scenes).onChange((v) => (opts.scenes = v)))
    new Setting(contentEl).setName('Plot rows').setDesc('Each plot row’s cards in column order.').addToggle((t) => t.setValue(opts.plotRows).onChange((v) => (opts.plotRows = v)))
    new Setting(contentEl).setName('Include note text').setDesc('Off: headings and titles only (an outline).').addToggle((t) => t.setValue(opts.includeNotes).onChange((v) => (opts.includeNotes = v)))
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
          statusIds: new Set(cardStatuses(snap.project).map((s) => s.id))
        }
      : null
    const layout = buildBoardLayout(data, boardForExport(data, filters), snap.project)
    return { layout, name: data.board.name }
  }

  private async saveCsv(): Promise<void> {
    const got = this.sheet()
    if (!got) return
    this.close()
    try {
      const path = await this.plugin.saveSpreadsheet(toCsv(got.layout.cells), got.name)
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
      const path = await this.plugin.saveWorkbook(toXlsx(got.layout, got.name), got.name)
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
