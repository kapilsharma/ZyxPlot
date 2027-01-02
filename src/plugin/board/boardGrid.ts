import { Menu, Notice, Platform } from 'obsidian'
import type { Board, Card, Character, Note, Place } from '@shared/types'
import { measureTextScale, textScaleOf, type TextScale } from '../textScale'
import { dragByMouseOnly } from '../touchDrag'
import { ROW_HEADER_W_DEFAULT, ROW_HEADER_W_MAX_FRACTION, ROW_HEADER_W_MIN, isCalendarRow } from '@shared/types'
import type { BoardData, NewCardInput } from '@shared/ipc'
import type { AppSettings } from '@shared/config'
import type { CardStatus } from '@shared/types'
import { findCardStatus } from '@shared/cardStatus'
import { cardImageActions, cardMenuGroups, type CardMenuGroup, type CardMenuPatch } from '@shared/cardMenu'
import { MANUSCRIPT_ROW_ID, cellKey, isManuscriptCard, manuscriptLevel } from '@shared/manuscript'
import { cardPlaceBadge, placeChoices, placePatch, placesOf, sortedPlaces, togglePlace, type PlacePatch } from '@shared/places'
import {
  boardHasPlacedCards,
  boardMembers,
  buildBoardLayout,
  columnWindow,
  imageCardHeight,
  cardInsets,
  isBandLine,
  markerKey,
  noteForCard,
  orderedColumnIds,
  placeRowText,
  placeRowTip,
  removeBoardMember,
  reorderRowBlocks,
  reorderRowMember,
  rowWindow,
  withCardFilters,
  withPlaceFilter,
  withFilters,
  type BoardLayout,
  type PlacedCard,
  type PlacedManuscriptCell,
  type RowLine
} from '@renderer/components/board/grid-utils'
import { el, rafThrottle } from '../ui/dom'
import { hideCardHoverTip, showCardHoverTip } from '../ui/hoverTip'
import type { BoardUi } from './boardUi'
import { offsets, slotSizes, swapStyle } from './swap'
import { movedCard, movedRow, spannedCard } from './moves'
import { removeBlocked } from '../membership'
import { CARD_COLOR_NAMES, normalizeCardColor, parseCardColor, solidColors, textOn } from '../cardColor'
import { colorTitle } from '../ui/colorSwatch'
import type { LinkTarget } from '../deepLink'
import { addLinkItems, type CopyHow } from '../ui/linkMenu'
import type { ActionChoice } from '../ui/prompt'
import { deleteCardPrompt } from '../../core/deleteCard'
import type { Calendar } from '../../core/calendars'
import { GREGORIAN, cardDateLine, cardSpan, spanLines, storedDateProblems } from '../../core/dates'
import { withCalendarRowsHidden } from '../../core/calendarLayout'
import { movedBar, positionedBar, resizedBar, snapPercent } from '../../core/barInsets'
import { dependsLines, resolveDependsOn, type DependsLine } from '../../core/dependsOn'
import { anyColumnDated, columnSpans, groupDates, unitDates, type ColumnSpan } from '../../core/columnDates'
import { lower, type Words } from '../words'
import { isPlaced, shownStructure, type BoardStructure, type StructureBeat } from '@shared/structure'
import { NO_BEATS_TEXT, actTip, beatTip, structureBarColors, structureRowNames } from './structureRow'
import {
  beatsMovedByHand,
  placedBeat,
  renamedBeat,
  respreadStructure,
  unplacedBeat,
  unplacedBeats,
  withBeat,
  withHint,
  withShownStructure
} from '../../core/structures'

/**
 * The plot grid: a port of StoryLine's BoardGrid.tsx to plain TypeScript.
 *
 * Same layout engine (`buildBoardLayout`), same sizes, same class names and the
 * same behaviour: virtualized rows and columns, sticky headers, collapsible
 * groups, stacked cards, image cards, the Manuscript row, revision mode, drag to
 * move, drag an edge to span, drag row headers to reorder, Ctrl+scroll to zoom.
 *
 * Rendering is "rebuild the window": whenever the data, the UI state or the
 * visible window changes, the grid's children are rebuilt for the rows and
 * columns on screen. Virtualization keeps that to a few hundred elements, so no
 * diffing framework is needed.
 */

const MIME_MEMBER = 'application/x-znstoryline-row-member'
const MIME_BLOCK = 'application/x-znstoryline-row-block'
const BASE_COL_W = 160
const COMPACT_ROW_H = 66
const GROUPHEAD_LINE_H = 30
const GROUP_H = 26
const COLHEAD_H = 44
const ZOOM_SAVE_DELAY = 150
const STACK_GAP = 6
/**
 * The timeline band (#71): calendar rows are thin, their cards one-line solid
 * bars. A row's height and its bar's height, the gap around stacked bars, and on
 * a swapped board the thin column's width (all at zoom 1).
 */
const BAND_ROW_H = 28
const BAND_CARD_H = 22
const BAND_GAP = 3
const BAND_COL_W = 36
const OVERSCAN_COLS = 6
const OVERSCAN_ROWS = 4
/** Card border (2px × 2) plus vertical padding (6.4px × 2); see `.board-card` in styles.css. */
const CARD_CHROME_V = 4 + 12.8
/** Title line height as a multiple of the card font; see `.card-title` in styles.css. */
const CARD_TITLE_LINE_H = 1.25

/** How many whole title lines fit inside a text card of height `cardH` (at least 1). */
export function cardTitleLines(cardH: number, cardFont: number): number {
  return Math.max(1, Math.floor((cardH - CARD_CHROME_V + 0.5) / (cardFont * CARD_TITLE_LINE_H)))
}

/** What the grid needs from the view that hosts it. */
export interface GridHost {
  readonly readOnly: boolean
  /** StoryLine's settings, plus Zyx Plot's own progress bar thickness (#26). */
  settings(): AppSettings & { progressBarHeight?: number }
  statuses(): CardStatus[]
  /** The project's places (#115). */
  places(): Place[]
  /** Make a new place and set it on a card's note (#115). */
  newPlace(boardId: string, noteId: string): void
  /** The project's Manuscript level (#204); a board with its own (#106) uses that instead. */
  manuscriptLevel(): number | null
  /** What the project calls rows and columns (#94). */
  words(): Words
  saveBoard(board: Board): void
  /**
   * #160: save a change to how the board looks (zoom, collapsed groups), which
   * a locked project allows. `canChangeView` is false only for a project saved
   * by a newer version.
   */
  saveBoardView(board: Board): void
  readonly canChangeView: boolean
  createCard(input: NewCardInput): Promise<void>
  updateCard(boardId: string, card: Card): void
  deleteCard(boardId: string, cardId: string): void
  /** #97: move the card's note to the trash; the card goes with it. */
  deleteCardAndNote(boardId: string, noteId: string): void
  openNote(boardId: string, noteId: string): void
  /** Save a change to a card's note, from the card menu (StoryLine #234). */
  saveNote(boardId: string, noteId: string, patch: CardMenuPatch | PlacePatch): Promise<void>
  /** Open the image chooser for a card's note, from the card menu (StoryLine #235). */
  chooseImage(boardId: string, noteId: string, current: string | undefined): void
  /** Ask for and save a card's hover text, from the card menu (#13). */
  editHoverText(boardId: string, noteId: string, current: string | undefined): void
  /** Open a character / column / column-group note. */
  openEntityNote(boardId: string, kind: 'character' | 'timeline' | 'colgroup', id: string): void
  /** The project's own calendars (#58). */
  calendars(): Calendar[]
  /** The calendars shown on this board's card date line (#59), by name; empty = no date line. */
  dateCalendars(boardId: string): string[]
  /** Open the Date form for a card's note (#59). */
  editCardDate(boardId: string, noteId: string): void
  /** Whether this board shows the Dates row (#73) when a column is dated; false when hidden from the show/hide menu. */
  datesRow(boardId: string): boolean
  /** Whether this board shows the Place row (#122) when the project has places; false when hidden from the show/hide menu. */
  placeRow(boardId: string): boolean
  /** Whether this board shows its story structure (#141); false when hidden from the show/hide menu. */
  structureRow(boardId: string): boolean
  /** Hide this board's story structure (#142), as 👀 does. */
  hideStructureRow(boardId: string): void
  /** Open the Edit board dialog (#142, Change structure…). */
  editBoard(boardId: string): void
  /** Whether this board draws depends-on lines (#75); false when hidden from the show/hide menu. */
  dependsLines(boardId: string): boolean
  /** Pick the bars a card's note depends on (#75). */
  editDependsOn(boardId: string, noteId: string): void
  /** Ask where a calendar-row bar starts and ends inside its columns (#74), as whole percentages; null when cancelled. */
  askPosition(opts: { title: string; startAt: number; endAt: number; oneColumn: boolean }): Promise<{ startAt: number; endAt: number } | null>
  /** Open the Date form for a column or column group (#73). */
  editColumnDate(boardId: string, kind: 'timeline' | 'colgroup', id: string): void
  /** Whether this board hides its calendar rows (#60), on the grid as on the calendar view. */
  hideCalendarRows(boardId: string): boolean
  /** A swapped board's chapter-column width (#43), saved in Zyx Plot's settings; undefined for the default. */
  swappedHeadWidth(boardId: string): number | undefined
  /** Save it (null: back to the default). */
  saveSwappedHeadWidth(boardId: string, width: number | null): void
  /**
   * Ask where to move a card (#48): one of `rows`, starting at one of `cols`.
   * Null when cancelled.
   */
  chooseCardPlace(opts: { rows: { id: string; label: string }[]; cols: { id: string; label: string }[]; row: string; col: string }): Promise<{ row: string; col: string } | null>
  /** Ask for a card's first and last column (#204); null on Cancel. */
  chooseCardSpan(opts: { cols: { id: string; label: string }[]; first: string; last: string }): Promise<{ first: string; last: string } | null>
  /** Copy a link to a card, column, column group or character (#37). */
  copyLink(boardId: string, target: LinkTarget, how: CopyHow): void
  /** A URL for a board asset (`assets/<file>`). */
  resolveAsset(boardId: string, src: string): string
  askText(opts: { title: string; placeholder?: string; value?: string; cta?: string }): Promise<string | null>
  confirm(opts: { title: string; message: string; cta?: string; danger?: boolean }): Promise<boolean>
  /** A confirm with more than one way to go ahead (#97). The chosen id, or null on Cancel. */
  choose<T extends string>(opts: { title: string; message: string; actions: ActionChoice<T>[] }): Promise<T | null>
}

type Win = { first: number; last: number }

/** Something on the board a link points at (#36). */
export type GridTarget = { kind: 'card'; id: string } | { kind: 'column'; id: string } | { kind: 'colgroup'; id: string }

/** A swapped board (#42): the character-header band's height, a chapter-group band's width. */
const SWAP_HEAD_H = 56
const SWAP_GROUP_W = 28
/** The inline style properties {@link swapStyle} trades. */
const AXIS_PROPS = ['gridRow', 'gridColumn', 'top', 'left', 'height', 'width', 'marginTop', 'marginLeft', 'marginBottom', 'marginRight', 'alignSelf', 'justifySelf'] as const

/** How long a card or column a link went to stays outlined. */
const TARGET_MS = 3000

interface Preview {
  cardId: string
  colStart: string
  colEnd: string
  /** #74: a calendar-row bar's insets while one of its ends is dragged. */
  startAt?: number
  endAt?: number
}

const lineRowId = (line: RowLine): string | null =>
  line.kind === 'row' ? line.char.id : line.kind === 'manuscript' ? MANUSCRIPT_ROW_ID : null

/**
 * #197: on a phone the names take at most about a quarter of the screen, so two
 * columns fit beside them. Only how it is drawn: the saved width is the desktop's.
 */
export function phoneHeadWidth(width: number, scrollEl: HTMLElement, text: TextScale = textScaleOf(1)): number {
  if (!Platform.isPhone) return width
  // #194: larger text needs wider names, up to a bit over a third of the screen.
  const share = Math.min(0.38, 0.27 * text.high)
  return Math.min(Math.round(width * text.wide), Math.max(96, Math.round(scrollEl.clientWidth * share)))
}

/** Where a board is scrolled to, and its selected cards (#195). */
export interface BoardPlace {
  left: number
  top: number
  selected: string[]
}

export class BoardGrid {
  readonly scrollEl: HTMLElement
  /** How much the device enlarges text (#194): every size that holds text grows with it. */
  private readonly text: TextScale
  private gridEl: HTMLElement | null = null
  private data: BoardData | null = null
  private layout: BoardLayout | null = null
  private layoutKey: unknown[] = []
  private colWin: Win | null = null
  private rowWin: Win | null = null
  private lineTops: number[] = []
  private pendingZoom: number | null = null
  private zoomTimer: number | null = null
  private headerDrag: number | null = null
  private preview: Preview | null = null
  /**
   * #148: the selected card(s): the card whose note is being edited, or the one
   * a link went to. Outlined, with their row name and column headers marked as
   * a spreadsheet marks the headings of the selected cell. Several only when one
   * note is on the board more than once.
   */
  private selected = new Set<string>()
  /** The selected cards' lines and slots in the layout being drawn (#148). */
  private sel: { lines: Set<number>; slots: Set<number> } = { lines: new Set(), slots: new Set() }
  /** #142: a story-structure beat while it is dragged, drawn in place of the saved one. */
  private beatPreview: { beatId: string; beat: StructureBeat } | null = null
  private scrollRaf: number | null = null
  private rowHeights = new Map<string, number>()
  private resizeObserver: ResizeObserver
  private pendingManuscript: string | null = null
  /** A link's target, outlined until the timer clears it (#36). */
  private target: GridTarget | null = null
  private targetTimer: number | null = null
  /** A target still to be scrolled to, once the grid has a size. */
  private pendingScroll: GridTarget | null = null
  /**
   * Chapters as rows and characters as columns (#42). The layout doesn't change:
   * its lines (characters) and slots (chapters) are drawn along the other axes.
   */
  private swapped = false
  /**
   * Where each slot (chapter) starts along the time axis, `slotTops[0]` being
   * the line-header band. Even steps on a normal board; on a swapped board a
   * chapter row is taller for an image card or an expanded card (#43).
   */
  private slotTops: number[] = []
  /** Measured heights of chapter rows grown by an expanded card on a swapped board, by slot id (#43). */
  private slotHeights = new Map<string, number>()
  /** Measured height of a swapped board's name row while a name is expanded (#43). */
  private headHeight: number | null = null
  /** The depends-on lines of this draw (#75): the hover tips say which ones run late. */
  private depLines: DependsLine[] = []

  /**
   * The document the board is drawn in: the main window's, or a popout window's
   * when the board was moved to one (#120). Not the global `document`.
   */
  private get doc(): Document {
    return this.scrollEl.ownerDocument
  }

  constructor(
    parent: HTMLElement,
    private readonly host: GridHost,
    private readonly ui: BoardUi
  ) {
    this.scrollEl = parent.createDiv({ cls: 'board-scroll' })
    this.text = measureTextScale(parent)
    this.scrollEl.addEventListener('scroll', () => this.onScroll(), { passive: true })
    this.scrollEl.addEventListener('wheel', (e) => this.onWheel(e), { passive: false })
    this.resizeObserver = new ResizeObserver(() => this.recomputeWindows(true))
    this.resizeObserver.observe(this.scrollEl)
  }

  destroy(): void {
    this.resizeObserver.disconnect()
    if (this.zoomTimer !== null) window.clearTimeout(this.zoomTimer)
    if (this.scrollRaf !== null) window.cancelAnimationFrame(this.scrollRaf)
    if (this.targetTimer !== null) window.clearTimeout(this.targetTimer)
    hideCardHoverTip()
  }

  /** New data from the store (or a new board). */
  setData(data: BoardData | null): void {
    const boardChanged = this.data?.board.id !== data?.board.id
    this.data = data
    if (boardChanged) {
      this.pendingZoom = null
      this.rowHeights.clear()
      this.slotHeights.clear()
      this.headHeight = null
      this.scrollEl.scrollLeft = 0
      this.scrollEl.scrollTop = 0
    } else if (this.pendingZoom !== null && data && data.board.zoom === this.pendingZoom) {
      this.pendingZoom = null
    }
    this.checkPendingManuscript()
    this.render()
  }

  // ── Sizes ────────────────────────────────────────────────────────────────

  private get board(): Board {
    return this.data!.board
  }
  private get zoom(): number {
    return (this.pendingZoom ?? this.board.zoom) || 1
  }
  private get headerW(): number {
    return phoneHeadWidth(this.headerDrag ?? this.board.rowHeaderWidth ?? ROW_HEADER_W_DEFAULT, this.scrollEl, this.text)
  }
  private get colW(): number {
    return BASE_COL_W * this.zoom * this.text.wide
  }
  private get rowH(): number {
    return COMPACT_ROW_H * this.zoom * this.text.high
  }
  private get cardH(): number {
    return Math.round(this.rowH - 16)
  }
  /** As set in CSS: the device enlarges it by `text.high` when it draws it (#194). */
  private get cardFont(): number {
    return (this.host.settings().cardFontSize ?? 13) * this.zoom
  }
  private get imageCardH(): number {
    const s = this.host.settings()
    return Math.max(this.cardH, imageCardHeight(s.cardImageMaxHeight, this.zoom, s.cardImageTitle, this.cardFont * this.text.high))
  }
  /** A thin line of the timeline band (#71): a calendar row, or a folded group of them. */
  private isBand(lineIndex: number): boolean {
    const line = this.layout?.rows.lines[lineIndex]
    return !!line && isBandLine(line)
  }
  /** The gap around stacked cards on a line. */
  private gapOf(lineIndex: number): number {
    return this.isBand(lineIndex) ? BAND_GAP : STACK_GAP
  }
  /**
   * How far a stacked card or bar sits from the start of its line (#66): its
   * level, moved down by half the levels its cluster leaves empty, so a cluster
   * shallower than the line sits in the middle rather than at the top (#154).
   */
  private stackOffset(lineIndex: number, item: { stackIndex: number; clusterDepth?: number }): number {
    const depth = this.layout!.stackDepth.get(lineIndex) ?? 1
    const gap = this.gapOf(lineIndex)
    const centre = (depth - (item.clusterDepth ?? 1)) / 2
    return gap + (item.stackIndex + centre) * (this.slotHOf(lineIndex) + gap)
  }
  /** Whether a line grows to fit: an expanded card or name. Thin band lines never do (#71). */
  private lineGrows(line: RowLine, expandedLines: Set<number>): boolean {
    const id = lineRowId(line)
    return !!id && !isBandLine(line) && (expandedLines.has(line.index) || this.rowExpanded(id))
  }
  /** A card's size across its line: its height, or on a swapped board its width. */
  private slotHOf(lineIndex: number): number {
    if (this.isBand(lineIndex)) return (this.swapped ? BAND_COL_W * this.text.high - 2 * BAND_GAP - 2 : BAND_CARD_H * this.text.high) * this.zoom
    if (this.swapped) return this.colW - 16
    return this.layout!.imageLines.has(lineIndex) ? this.imageCardH : this.cardH
  }
  /** A line's size: a row's height, or on a swapped board a column's width. */
  private rowHOf(lineIndex: number): number {
    if (this.isBand(lineIndex)) return (this.swapped ? BAND_COL_W : BAND_ROW_H) * this.zoom * this.text.high
    if (this.swapped) return this.colW
    return this.layout!.imageLines.has(lineIndex) ? this.imageCardH + 16 : this.rowH
  }
  /** A slot's size along the time axis: a column's width, or on a swapped board a row's height. */
  private get slotLen(): number {
    return this.swapped ? this.rowH : this.colW
  }
  /**
   * The band of line headers (character names): the row-header width, or on a
   * swapped board the name row's height, taller while a name is expanded (#43).
   */
  private get lineHeadSize(): number {
    if (!this.swapped) return this.headerW
    return this.namesGrow() ? Math.max(this.swapHeadH, this.headHeight ?? 0) : this.swapHeadH
  }
  private get swapHeadH(): number {
    return SWAP_HEAD_H * this.text.high
  }
  /** A swapped board whose name row grows to fit an expanded name (#43). */
  private namesGrow(): boolean {
    return this.swapped && !!this.layout?.rows.lines.some((l) => l.kind === 'row' && !isBandLine(l) && this.ui.isRowExpanded(l.char.id))
  }
  /** A row group's header line. */
  private get groupHeadH(): number {
    return GROUPHEAD_LINE_H * this.zoom * this.text.high
  }
  /** One chapter-group header band, and the chapter-header band, across the lines. */
  private get groupBand(): number {
    return (this.swapped ? SWAP_GROUP_W : GROUP_H) * this.text.high
  }
  /** The chapter-header band: its height, or on a swapped board the chapter-name column's width (dragged, #43). */
  private get slotHeadSize(): number {
    if (!this.swapped) return COLHEAD_H * this.text.high
    return phoneHeadWidth(this.headerDrag ?? this.host.swappedHeadWidth(this.board.id) ?? ROW_HEADER_W_DEFAULT, this.scrollEl, this.text)
  }
  private cardExpanded(id: string): boolean {
    return this.ui.isExpanded(id)
  }
  /** Whether an expanded name makes its line grow: a row does; on a swapped board the name row grows instead (#43). */
  private rowExpanded(id: string): boolean {
    return !this.swapped && this.ui.isRowExpanded(id)
  }

  /** The slot a time-axis position (in the grid's own coordinates) falls in. */
  private slotAtPos(pos: number): number {
    const tops = this.slotTops
    const n = tops.length - 1
    let i = 0
    while (i < n - 1 && tops[i + 1] <= pos) i++
    return Math.max(0, Math.min(n - 1, i))
  }

  /** On a swapped board, the slots an expanded card makes grow (#43). */
  private growingSlots(): Set<number> {
    const s = new Set<number>()
    if (!this.swapped) return s
    for (const pc of this.layout!.fullCards) {
      if (this.cardExpanded(pc.card.id) && !this.isBand(pc.lineIndex)) for (let i = pc.startSlot; i <= pc.endSlot; i++) s.add(i)
    }
    return s
  }

  private computeSlotTops(grows: Set<number>): number[] {
    const { cols, fullCards, loneCards } = this.layout!
    if (!this.swapped) return offsets(this.lineHeadSize, cols.slots.map(() => this.colW))
    const need = this.imageCardH + 16
    const needs = [...fullCards, ...loneCards].filter((pc) => pc.note?.image).map((pc) => ({ start: pc.startSlot, end: pc.endSlot, size: need }))
    const sizes = slotSizes(cols.slots.length, this.rowH, needs, (i) => (grows.has(i) ? this.slotHeights.get(slotKey(cols.slots[i])) : undefined))
    return offsets(this.lineHeadSize, sizes)
  }

  /** The scroll position, visible size and pointer position along the slot (time) axis and the line axis. */
  private axes(): { slotScroll: number; slotClient: number; lineScroll: number; lineClient: number } {
    const el = this.scrollEl
    return this.swapped
      ? { slotScroll: el.scrollTop, slotClient: el.clientHeight, lineScroll: el.scrollLeft, lineClient: el.clientWidth }
      : { slotScroll: el.scrollLeft, slotClient: el.clientWidth, lineScroll: el.scrollTop, lineClient: el.clientHeight }
  }
  private scrollTo(slotScroll: number, lineScroll: number | null): void {
    const el = this.scrollEl
    if (this.swapped) {
      el.scrollTop = slotScroll
      if (lineScroll !== null) el.scrollLeft = lineScroll
    } else {
      el.scrollLeft = slotScroll
      if (lineScroll !== null) el.scrollTop = lineScroll
    }
  }

  /** #195: what is on screen and selected, to come back to. */
  place(): BoardPlace {
    return { left: this.scrollEl.scrollLeft, top: this.scrollEl.scrollTop, selected: [...this.selected] }
  }
  goTo(p: BoardPlace): void {
    this.select(p.selected)
    this.scrollEl.scrollLeft = p.left
    this.scrollEl.scrollTop = p.top
  }

  get isSwapped(): boolean {
    return this.swapped
  }

  /**
   * Swap rows and columns, or swap them back (#42), keeping the first chapter
   * and character on screen in view.
   */
  setSwapped(on: boolean): void {
    if (on === this.swapped) return
    let place: { slot: number; line: number } | null = null
    if (this.data && this.layout && this.scrollEl.clientWidth) {
      const a = this.axes()
      const slot = this.slotAtPos(a.slotScroll + this.slotTops[0])
      const at = a.lineScroll + this.lineTops[0]
      let line = 0
      while (line < this.lineTops.length - 2 && this.lineTops[line + 1] <= at) line++
      place = { slot, line }
    }
    this.swapped = on
    hideCardHoverTip()
    this.render()
    if (place && this.layout) {
      const line = Math.min(place.line, this.lineTops.length - 2)
      const slot = Math.min(place.slot, this.slotTops.length - 2)
      this.scrollTo(Math.max(0, this.slotTops[slot] - this.slotTops[0]), Math.max(0, this.lineTops[line] - this.lineTops[0]))
      this.render()
    }
  }

  // ── Layout ───────────────────────────────────────────────────────────────

  private effectiveBoard(): Board {
    const { board, notes } = this.data!
    const statusIds = new Set(this.host.statuses().map((s) => s.id))
    const byStatus = withCardFilters(
      withFilters(board, this.ui.rowFilter, this.ui.colFilter),
      notes,
      statusIds,
      this.ui.statusFilter,
      this.ui.progressFilter
    )
    const filtered = withPlaceFilter(byStatus, notes, this.host.places(), this.ui.placeFilter)
    const p = this.preview
    // #60: calendar rows hidden on this board (a Zyx Plot setting, not in board.json).
    const shown = this.host.hideCalendarRows(board.id) ? withCalendarRowsHidden(filtered, this.data!.characters) : filtered
    if (!p) return shown
    return {
      ...shown,
      cards: shown.cards.map((c) => {
        if (c.id !== p.cardId) return c
        const { startAt: _s, endAt: _e, ...rest } = c
        return { ...rest, colStart: p.colStart, colEnd: p.colEnd, ...(p.startAt !== undefined ? { startAt: p.startAt } : {}), ...(p.endAt !== undefined ? { endAt: p.endAt } : {}) }
      })
    }
  }

  private computeLayout(): BoardLayout {
    const d = this.data!
    const key = [
      d.board,
      d.characters,
      d.timeline,
      d.notes,
      d.colGroups,
      this.msLevel(),
      this.preview,
      this.ui.rowFilter,
      this.ui.colFilter,
      this.ui.statusFilter,
      this.ui.progressFilter,
      this.host.statuses().map((s) => s.id).join('\n'),
      this.ui.placeFilter,
      this.host.places().map((p) => `${p.id}\t${p.name}\t${p.icon ?? ''}`).join('\n'),
      this.host.hideCalendarRows(d.board.id),
      this.showDates(),
      this.host.placeRow(d.board.id),
      this.host.structureRow(d.board.id),
      this.beatPreview
    ]
    if (this.layout && key.every((k, i) => k === this.layoutKey[i])) return this.layout
    this.layoutKey = key
    this.layout = buildBoardLayout(
      this.effectiveBoard(),
      d.characters,
      d.timeline,
      d.notes,
      d.colGroups ?? [],
      this.msLevel(),
      this.showDates(),
      this.placeRowPlaces(),
      this.drawnStructure()
    )
    return this.layout
  }

  /** The story structure to draw (#141), with a beat being dragged in its new place (#142); null when hidden or none. */
  private drawnStructure(): BoardStructure | null {
    const d = this.data!
    const s = this.host.structureRow(d.board.id) ? shownStructure(d.board) : null
    const p = this.beatPreview
    if (!s || !p) return s
    return { ...s, beats: s.beats.map((b) => (b.id === p.beatId ? p.beat : b)) }
  }

  /**
   * The Place row (#122): the project's places in name order, or null when no
   * card on this board has a place, or this board hides the row.
   */
  private placeRowPlaces(): Place[] | null {
    const d = this.data!
    const places = this.host.places()
    return this.host.placeRow(d.board.id) && boardHasPlacedCards(d.board, d.characters, d.notes, places) ? sortedPlaces(places) : null
  }

  /** This board's Manuscript level: its own (#106), else the project's. */
  private msLevel(): number | null {
    return manuscriptLevel(this.data!.board) ?? this.host.manuscriptLevel()
  }

  /** The Dates row (#73): shown when a column or group has dates, unless hidden on this board. */
  private showDates(): boolean {
    const d = this.data!
    return this.host.datesRow(d.board.id) && anyColumnDated(d.timeline, d.colGroups ?? [])
  }

  /** Each dated column's and group's span (#73), and the calendars to show them in (Gregorian when the board picks none). */
  private columnDating(): { spans: Map<string, ColumnSpan>; shown: string[] } {
    const d = this.data!
    const picked = this.host.dateCalendars(d.board.id)
    return { spans: columnSpans(d.timeline, d.colGroups ?? [], this.host.calendars()), shown: picked.length ? picked : [GREGORIAN] }
  }

  /** A column's or group's dates, every calendar on a line, for a hover tip; '' when it has none. */
  private spanTip(cs: ColumnSpan | undefined): string {
    if (!cs) return ''
    const lines = spanLines(cs.span, this.host.calendars()).map((l) => `${l.name}: ${l.text}`)
    return [cs.derived ? "From its columns' dates:" : '', ...lines].filter(Boolean).join('\n')
  }

  /** Lines that grow: an expanded card, or an expanded name. */
  private expandedLines(): Set<number> {
    const s = new Set<number>()
    if (this.swapped) return s
    for (const pc of this.layout!.fullCards) if (this.cardExpanded(pc.card.id) && !this.isBand(pc.lineIndex)) s.add(pc.lineIndex)
    return s
  }

  private computeLineTops(expandedLines: Set<number>): number[] {
    const { rows, cols, stackDepth } = this.layout!
    const tops = new Array<number>(rows.lines.length + 1)
    tops[0] = cols.depth * this.groupBand + this.slotHeadSize
    for (let i = 0; i < rows.lines.length; i++) {
      const line = rows.lines[i]
      const id = lineRowId(line)
      let h: number
      if (line.kind === 'groupHeader') h = this.groupHeadH
      else if (id && this.lineGrows(line, expandedLines))
        h = this.rowHeights.get(id) ?? this.rowHOf(line.index)
      else {
        // Only lines with cards or structure bars (#141) ever stack.
        const depth = stackDepth.get(line.index) ?? 1
        h = depth > 1 ? depth * this.slotHOf(line.index) + (depth + 1) * this.gapOf(line.index) : this.rowHOf(line.index)
      }
      tops[i + 1] = tops[i] + h
    }
    return tops
  }

  private computeWindows(): { col: Win | null; row: Win | null } {
    if (!this.layout || !this.scrollEl.clientWidth) return { col: null, row: null }
    const a = this.axes()
    // Even columns on a normal board; chapter rows of their own heights on a swapped one (#43).
    const col = this.swapped
      ? rowWindow(a.slotScroll, a.slotClient, this.slotTops, OVERSCAN_COLS)
      : columnWindow(a.slotScroll, a.slotClient, this.lineHeadSize, this.slotLen, this.layout.cols.slots.length, OVERSCAN_COLS)
    const row = rowWindow(a.lineScroll, a.lineClient, this.lineTops, OVERSCAN_ROWS)
    return { col, row }
  }

  private recomputeWindows(force = false): void {
    if (!this.data || !this.layout) return
    const { col, row } = this.computeWindows()
    const same = (a: Win | null, b: Win | null): boolean => a?.first === b?.first && a?.last === b?.last
    if (force || !same(col, this.colWin) || !same(row, this.rowWin)) this.render()
  }

  private onScroll(): void {
    hideCardHoverTip()
    if (this.scrollRaf !== null) return
    this.scrollRaf = window.requestAnimationFrame(() => {
      this.scrollRaf = null
      this.recomputeWindows()
    })
  }

  // ── Render ───────────────────────────────────────────────────────────────

  render(): void {
    const scroll = this.scrollEl
    if (!this.data) {
      scroll.empty()
      this.gridEl = null
      return
    }
    const layout = this.computeLayout()
    const { cols, rows, fullCards, markers, loneCards, stackDepth, manuscript } = layout
    this.ui.cardIds = this.board.cards.map((c) => c.id)
    this.sel = this.selection()
    const sel = this.sel
    /** #148: a header over the selected card's slots, marked as a spreadsheet marks the selected cell's headings. */
    const slotsSelected = (from: number, to: number): boolean => {
      for (let s = from; s <= to; s++) if (sel.slots.has(s)) return true
      return false
    }

    if (cols.slots.length === 0 || rows.lines.length === 0) {
      scroll.empty()
      this.gridEl = null
      const w = this.host.words()
      scroll.createEl('p', {
        cls: 'muted placeholder',
        text: `Add at least one column (${lower(w.col)}) and one row (${lower(w.row)}) to start plotting.`
      })
      return
    }

    const expandedLines = this.expandedLines()
    this.lineTops = this.computeLineTops(expandedLines)
    const growingSlots = this.growingSlots()
    this.slotTops = this.computeSlotTops(growingSlots)
    const win = this.computeWindows()
    this.colWin = win.col
    this.rowWin = win.row
    const colWin = this.colWin
    const inWindow = (a: number, b: number): boolean => !colWin || (a <= colWin.last && b >= colWin.first)
    const visibleSlots = colWin ? cols.slots.slice(colWin.first, colWin.last + 1) : cols.slots
    const visibleLines = this.rowWin ? rows.lines.slice(this.rowWin.first, this.rowWin.last + 1) : rows.lines

    const dating = this.columnDating()
    // #75: lines between the bars of the timeline band.
    this.depLines = dependsLines(fullCards, (pc) => this.isBand(pc.lineIndex), this.data.notes)
    const zoom = this.zoom
    const headerRows = cols.depth + 1
    const colHeadRow = headerRows
    const dataRowBase = colHeadRow + 1
    const settings = this.host.settings()
    const revising = this.ui.revising

    const rowTracks = rows.lines
      .map((line) => {
        if (line.kind === 'groupHeader') return `${this.groupHeadH}px`
        const id = lineRowId(line)
        if (id && this.lineGrows(line, expandedLines)) return `minmax(${this.rowHOf(line.index)}px, auto)`
        const depth = stackDepth.get(line.index) ?? 1
        if (depth > 1) return `${depth * this.slotHOf(line.index) + (depth + 1) * this.gapOf(line.index)}px`
        return `${this.rowHOf(line.index)}px`
      })
      .join(' ')

    // The time axis (slots) and the character axis (lines): columns and rows,
    // or on a swapped board rows and columns (#42).
    // On a swapped board each chapter row has its own height, and a row (or the
    // name row) grown by an expanded card (or name) is measured after layout (#43).
    const slotTracks = this.swapped
      ? [
          this.namesGrow() ? `minmax(${this.swapHeadH}px, auto)` : `${this.swapHeadH}px`,
          ...cols.slots.map((_, i) => {
            const size = this.slotTops[i + 1] - this.slotTops[i]
            return growingSlots.has(i) ? `minmax(${size}px, auto)` : `${size}px`
          })
        ].join(' ')
      : `${this.lineHeadSize}px repeat(${cols.slots.length}, ${this.slotLen}px)`
    const lineTracks = `${`${this.groupBand}px `.repeat(cols.depth)}${this.slotHeadSize}px ${rowTracks}`
    const grid = el('div', {
      cls: ['board-grid', this.swapped && 'swapped'],
      style: {
        gridTemplateColumns: this.swapped ? lineTracks : slotTracks,
        gridTemplateRows: this.swapped ? slotTracks : lineTracks,
        '--card-font': `${this.cardFont}px`,
        '--card-image-h': `${Math.round(settings.cardImageMaxHeight * zoom)}px`,
        '--progress-0': settings.progressColorStart,
        '--progress-100': settings.progressColorEnd,
        '--progress-h': `${settings.progressBarHeight ?? 3}px`
      },
      on: {
        click: (e) => this.onGridClick(e),
        dragover: (e) => {
          if (this.cellFromEvent(e)) e.preventDefault()
        },
        drop: (e) => this.onGridDrop(e)
      }
    })

    // corner
    grid.append(el('div', { cls: 'grid-corner', style: { gridColumn: '1', gridRow: `1 / ${headerRows + 1}` } }))
    // header-width rail
    // On a swapped board it sits on the chapter-name column's right edge (#43);
    // placed here as a band across the board, then transposed like the rest.
    const rail = el('div', {
      cls: 'header-resize-rail',
      style: this.swapped
        ? { gridRow: String(colHeadRow), gridColumn: `1 / ${cols.slots.length + 2}`, top: `${cols.depth * this.groupBand}px` }
        : { gridColumn: '1', gridRow: `1 / ${dataRowBase + rows.lines.length}` }
    })
    rail.append(
      el('span', {
        cls: 'header-resize',
        title: this.swapped ? 'Drag to resize the chapter names · double-click to reset' : 'Drag to resize the row headers · double-click to reset',
        on: {
          pointerdown: (e) => this.beginHeaderResize(e),
          dblclick: () => this.resetHeaderWidth()
        }
      })
    )
    grid.append(rail)

    // column group headers
    cols.headersByDepth.forEach((row, depth) => {
      for (const h of row) {
        if (!inWindow(h.startIndex, h.startIndex + h.span - 1)) continue
        const head = el('div', {
          cls: [
            `col-group-head depth-${Math.min(depth, 2)}`,
            this.isTarget('colgroup', h.node.id) && 'zyx-link-target',
            slotsSelected(h.startIndex, h.startIndex + h.span - 1) && 'zyx-selected-head'
          ],
          style: {
            gridColumn: `${h.startIndex + 2} / ${h.startIndex + 2 + h.span}`,
            gridRow: String(depth + 1),
            top: `${depth * this.groupBand}px`
          },
          // #73: a group's dates, its own or its columns', in the hover tip.
          title: this.spanTip(dating.spans.get(h.node.id)) || undefined,
          on: {
            contextmenu: (e) => {
              e.preventDefault()
              this.openColGroupMenu(e, h.node.id)
            }
          }
        })
        head.append(
          el('button', {
            cls: 'chevron',
            text: h.collapsed ? '▸' : '▾',
            title: h.collapsed ? 'Expand' : 'Collapse',
            attr: { 'aria-label': `${h.collapsed ? 'Expand' : 'Collapse'} ${h.node.label}` },
            on: { click: () => this.toggleColGroup(h.node.id) }
          }),
          el(
            'button',
            {
              cls: 'col-group-label',
              title: `Open the note for ${h.node.label}`,
              on: { click: () => this.host.openEntityNote(this.board.id, 'colgroup', h.node.id) }
            },
            [h.node.label, h.node.hasNote ? el('span', { cls: 'row-note-icon', text: ' 📝', attr: { 'aria-hidden': 'true' } }) : null]
          )
        )
        grid.append(head)
      }
    })

    // column headers
    for (const slot of visibleSlots) {
      if (slot.kind === 'col') {
        const unit = slot.unit
        const head = el('div', {
          cls: ['col-head', this.isTarget('column', unit.id) && 'zyx-link-target', sel.slots.has(slot.index) && 'zyx-selected-head'],
          attr: { 'data-slot': String(slot.index) },
          style: { gridColumn: String(slot.index + 2), gridRow: String(colHeadRow), top: `${cols.depth * this.groupBand}px` },
          title: revising ? `Reveal or re-hide every card in ${unit.label}` : unit.summary,
          on: {
            click: () => {
              if (revising) this.revealColumn(slot.index)
            },
            contextmenu: (e) => {
              e.preventDefault()
              this.openColumnMenu(e, unit.id, unit.label)
            }
          }
        })
        if (unit.hasNote && !revising) {
          head.append(
            el(
              'button',
              {
                cls: 'col-name col-note',
                title: `Read the note for ${unit.label}`,
                on: {
                  click: (e) => {
                    e.stopPropagation()
                    this.host.openEntityNote(this.board.id, 'timeline', unit.id)
                  }
                }
              },
              [unit.label, el('span', { cls: 'row-note-icon', text: ' 📝', attr: { 'aria-hidden': 'true' } })]
            )
          )
        } else {
          head.append(unit.label)
        }
        grid.append(head)
      } else {
        grid.append(
          el('div', {
            cls: ['col-head collapsed', this.isTarget('colgroup', slot.node.id) && 'zyx-link-target', sel.slots.has(slot.index) && 'zyx-selected-head'],
            attr: { 'data-slot': String(slot.index) },
            style: { gridColumn: String(slot.index + 2), gridRow: String(colHeadRow), top: `${cols.depth * this.groupBand}px` },
            text: `${slot.members.length} cols`,
            title: `Expand ${slot.node.label}`,
            on: { click: () => this.toggleColGroup(slot.node.id) }
          })
        )
      }
    }

    const collapsedCell = (lineIndex: number, slotIndex: number, gridRow: number, onClick: () => void): HTMLElement => {
      const count = markers.get(markerKey(lineIndex, slotIndex))
      return el(
        'div',
        { cls: 'cell collapsed-cell', style: { gridColumn: String(slotIndex + 2), gridRow: String(gridRow) }, on: { click: onClick } },
        [count && count > 1 ? el('span', { cls: 'marker', text: String(count) }) : null]
      )
    }
    const lineCards = (lineIndex: number, gridRow: number): HTMLElement[] =>
      fullCards
        .filter((pc) => pc.lineIndex === lineIndex && inWindow(pc.startSlot, pc.endSlot))
        .map((pc) => this.renderCard(pc, gridRow, stackDepth.get(lineIndex) ?? 1, false))
    const lineLoneCards = (lineIndex: number, gridRow: number): HTMLElement[] =>
      loneCards
        .filter((pc) => pc.lineIndex === lineIndex && inWindow(pc.startSlot, pc.endSlot))
        .map((pc) => this.renderCard(pc, gridRow, 1, true))

    for (const line of visibleLines) {
      const gridRow = dataRowBase + line.index

      if (line.kind === 'groupHeader') {
        const head = el(
          'div',
          {
            cls: 'row-group-head draggable',
            style: { gridColumn: `1 / ${cols.slots.length + 2}`, gridRow: String(gridRow) },
            attr: { draggable: !this.host.readOnly ? 'true' : undefined },
            title: 'Click to collapse · drag to reorder group',
            on: {
              dragstart: (e) => e.dataTransfer?.setData(MIME_BLOCK, line.group),
              dragover: (e) => e.preventDefault(),
              drop: (e) => this.onBlockDrop(e, line.group),
              click: () => this.toggleRowGroup(line.group)
            }
          },
          [el('span', { cls: 'row-group-label' }, [el('span', { cls: 'chevron', text: '▾' }), ` ${line.group}`])]
        )
        grid.append(head)
        continue
      }

      if (line.kind === 'groupRow') {
        grid.append(
          el(
            'div',
            {
              cls: ['row-head collapsed draggable', isBandLine(line) && 'band-head', sel.lines.has(line.index) && 'zyx-selected-head'],
              style: { gridColumn: '1', gridRow: String(gridRow) },
              attr: { draggable: !this.host.readOnly ? 'true' : undefined },
              title: 'Click to expand · drag to reorder group',
              on: {
                dragstart: (e) => e.dataTransfer?.setData(MIME_BLOCK, line.group),
                dragover: (e) => e.preventDefault(),
                drop: (e) => this.onBlockDrop(e, line.group),
                click: () => this.toggleRowGroup(line.group)
              }
            },
            [
              el('span', { cls: 'chevron', text: '▸' }),
              el('span', { cls: 'row-name' }, [el('span', { cls: 'row-name-text', text: `${line.group} (${line.members.length})` })])
            ]
          )
        )
        for (const slot of visibleSlots) grid.append(collapsedCell(line.index, slot.index, gridRow, () => this.toggleRowGroup(line.group)))
        grid.append(...lineLoneCards(line.index, gridRow))
        continue
      }

      if (line.kind === 'dates') {
        grid.append(...this.renderDatesLine(gridRow, visibleSlots, dating))
        continue
      }

      if (line.kind === 'places') {
        grid.append(...this.renderPlacesLine(gridRow, visibleSlots))
        continue
      }

      if (line.kind === 'acts' || line.kind === 'beats') {
        grid.append(...this.renderStructureLine(line.kind, line.index, gridRow, visibleSlots, inWindow))
        continue
      }

      if (line.kind === 'manuscript') {
        if (!manuscript) continue
        grid.append(
          el(
            'div',
            {
              cls: ['row-head manuscript-head', sel.lines.has(line.index) && 'zyx-selected-head'],
              attr: { 'data-rowid': MANUSCRIPT_ROW_ID },
              style: { gridColumn: '1', gridRow: String(gridRow) },
              title: "The novel's prose, one cell per column at the level chosen in project settings"
            },
            [el('span', { cls: 'row-name' }, [el('span', { cls: 'row-name-text', text: '📖 Manuscript' })])]
          )
        )
        for (const slot of visibleSlots) {
          if (slot.kind !== 'colGroup' || manuscript.coveredSlots.has(slot.index)) continue
          grid.append(collapsedCell(line.index, slot.index, gridRow, () => this.toggleColGroup(slot.node.id)))
        }
        for (const c of manuscript.cells) {
          if (c.folded || !inWindow(c.startSlot, c.endSlot)) continue
          const writable = !c.filled && !this.host.readOnly
          grid.append(
            el('div', {
              cls: ['cell manuscript-cell', !writable && 'read-only'],
              attr: { 'data-cell': writable ? c.key : undefined },
              style: { gridColumn: `${c.startSlot + 2} / ${c.endSlot + 3}`, gridRow: String(gridRow) },
              title: writable ? `Add a note on ${c.label}` : undefined
            })
          )
        }
        grid.append(...lineCards(line.index, gridRow), ...lineLoneCards(line.index, gridRow))
        continue
      }

      // character row
      const char = line.char
      grid.append(this.renderRowHead(char, line, gridRow))
      // A calendar row's bars are its line (#71): no thread under them.
      if (!isBandLine(line))
        grid.append(
          el('div', {
            cls: 'thread',
            style: { gridColumn: `2 / ${cols.slots.length + 2}`, gridRow: String(gridRow), '--thread': char.colour }
          })
        )
      for (const slot of visibleSlots) {
        if (slot.kind === 'colGroup') {
          grid.append(collapsedCell(line.index, slot.index, gridRow, () => this.toggleColGroup(slot.node.id)))
        } else {
          grid.append(
            el('div', {
              cls: 'cell',
              attr: { 'data-row': char.id, 'data-col': slot.unit.id },
              style: { gridColumn: String(slot.index + 2), gridRow: String(gridRow) }
            })
          )
        }
      }
      grid.append(...lineCards(line.index, gridRow), ...lineLoneCards(line.index, gridRow))
    }

    if (this.swapped) for (const child of Array.from(grid.children)) transpose(child as HTMLElement)
    // Drawn in board coordinates already turned for a swapped board, so after the transpose.
    if (this.depLines.length && this.host.dependsLines(this.board.id)) grid.append(this.renderDependsLines(this.depLines))
    if (this.gridEl) this.gridEl.replaceWith(grid)
    else {
      scroll.empty()
      scroll.append(grid)
    }
    this.gridEl = grid
    this.measureExpandedRows(expandedLines)
    this.measureSwappedGrowth(growingSlots)
    if (this.pendingScroll) this.scrollToTarget(this.pendingScroll)
  }

  // ── Going to a link's target (#36) ─────────────────────────────────────────

  /**
   * Scroll a card, column or column group into the middle of the board and
   * outline it for a moment. False when it isn't drawn: hidden by a filter, a
   * hidden row or column, or a folded group.
   */
  reveal(target: GridTarget): boolean {
    if (!this.data) return false
    this.computeLayout()
    if (!this.box(target)) return false
    this.target = target
    // #148: a card a link went to stays selected, its row and column marked.
    if (target.kind === 'card') this.selected = new Set([target.id])
    this.pendingScroll = target
    if (this.targetTimer !== null) window.clearTimeout(this.targetTimer)
    this.targetTimer = window.setTimeout(() => {
      this.targetTimer = null
      this.target = null
      this.render()
    }, TARGET_MS)
    this.render()
    return true
  }

  /**
   * #148: select these cards (none clears). The board view calls it when the
   * note being edited changes; clicking a card selects it too.
   */
  select(cardIds: string[]): void {
    if (cardIds.length === this.selected.size && cardIds.every((id) => this.selected.has(id))) return
    this.selected = new Set(cardIds)
    if (this.data) this.render()
  }

  /** The cards selected now (#148). */
  get selectedCards(): string[] {
    return [...this.selected]
  }

  /** The lines and slots the selected cards sit on, for marking their headers (#148). */
  private selection(): { lines: Set<number>; slots: Set<number> } {
    const lines = new Set<number>()
    const slots = new Set<number>()
    if (this.selected.size === 0 || !this.layout) return { lines, slots }
    for (const pc of [...this.layout.fullCards, ...this.layout.loneCards]) {
      if (!this.selected.has(pc.card.id)) continue
      lines.add(pc.lineIndex)
      for (let s = pc.startSlot; s <= pc.endSlot; s++) slots.add(s)
    }
    return { lines, slots }
  }

  /** Where a target sits in the grid's own coordinates (rows: line indexes). */
  private box(target: GridTarget): { x: number; w: number; line: number | null; lines: number } | null {
    const layout = this.layout
    if (!layout) return null
    const { cols } = layout
    // x and w run along the time axis: across a normal board, down a swapped one.
    const span = (start: number, end: number): { x: number; w: number } => ({ x: this.slotTops[start], w: this.slotTops[end + 1] - this.slotTops[start] })
    if (target.kind === 'card') {
      const pc = layout.fullCards.find((p) => p.card.id === target.id) ?? layout.loneCards.find((p) => p.card.id === target.id)
      return pc ? { ...span(pc.startSlot, pc.endSlot), line: pc.lineIndex, lines: 1 } : null
    }
    if (target.kind === 'column') {
      const slot = cols.slots.find((s) => s.kind === 'col' && s.unit.id === target.id)
      return slot ? { ...span(slot.index, slot.index), line: null, lines: 0 } : null
    }
    const head = cols.headersByDepth.flat().find((h) => h.node.id === target.id)
    if (head) return { ...span(head.startIndex, head.startIndex + head.span - 1), line: null, lines: 0 }
    const folded = cols.slots.find((s) => s.kind === 'colGroup' && s.node.id === target.id)
    return folded ? { ...span(folded.index, folded.index), line: null, lines: 0 } : null
  }

  private isTarget(kind: GridTarget['kind'], id: string): boolean {
    return this.target?.kind === kind && this.target.id === id
  }

  /** Centre a target in the part of the board not under the sticky headers. */
  private scrollToTarget(target: GridTarget): void {
    const el = this.scrollEl
    if (!el.clientWidth || !el.clientHeight) return // not laid out yet: the next render tries again
    this.pendingScroll = null
    const b = this.box(target)
    if (!b) return
    const a = this.axes()
    const head = this.slotTops[0]
    const seenW = a.slotClient - head
    const slotScroll = Math.max(0, b.x - head - Math.max(0, (seenW - b.w) / 2))
    let lineScroll: number | null = null
    if (b.line !== null) {
      const top = this.lineTops[b.line]
      const h = this.lineTops[b.line + b.lines] - top
      const headH = this.lineTops[0]
      const seenH = a.lineClient - headH
      lineScroll = Math.max(0, top - headH - Math.max(0, (seenH - h) / 2))
    }
    this.scrollTo(slotScroll, lineScroll)
  }

  /** Measure the auto-height rows on screen and feed their heights back (#157). */
  private measureExpandedRows(expandedLines: Set<number>): void {
    if (!this.gridEl || !this.layout || this.swapped) return
    let changed = false
    this.gridEl.querySelectorAll<HTMLElement>('.row-head[data-rowid]').forEach((head) => {
      const id = head.dataset.rowid
      if (!id) return
      const line = this.layout!.rows.lines.find((l) => lineRowId(l) === id)
      if (!line || !this.lineGrows(line, expandedLines)) return
      const h = head.getBoundingClientRect().height
      if (h > 0 && Math.abs((this.rowHeights.get(id) ?? -1) - h) > 0.5) {
        this.rowHeights.set(id, h)
        changed = true
      }
    })
    if (changed) window.requestAnimationFrame(() => this.render())
  }

  /**
   * On a swapped board, measure the chapter rows an expanded card grew and the
   * name row an expanded name grew, and feed them back so the on-screen window
   * and scrolling stay exact (#43, as #157 does for rows).
   */
  private measureSwappedGrowth(grows: Set<number>): void {
    if (!this.gridEl || !this.layout || !this.swapped) return
    let changed = false
    const slots = this.layout.cols.slots
    this.gridEl.querySelectorAll<HTMLElement>('.col-head[data-slot]').forEach((head) => {
      const i = Number(head.dataset.slot)
      if (!grows.has(i)) return
      const h = head.getBoundingClientRect().height
      const key = slotKey(slots[i])
      if (h > 0 && Math.abs((this.slotHeights.get(key) ?? -1) - h) > 0.5) {
        this.slotHeights.set(key, h)
        changed = true
      }
    })
    if (this.namesGrow()) {
      const name = this.gridEl.querySelector<HTMLElement>('.row-head[data-rowid]')
      const h = name?.getBoundingClientRect().height ?? 0
      if (h > 0 && Math.abs((this.headHeight ?? -1) - h) > 0.5) {
        this.headHeight = h
        changed = true
      }
    }
    if (changed) window.requestAnimationFrame(() => this.render())
  }

  /** The Dates row (#73): a cell per column on screen with its dates; click one to set them. */
  private renderDatesLine(gridRow: number, slots: BoardLayout['cols']['slots'], dating: { spans: Map<string, ColumnSpan>; shown: string[] }): HTMLElement[] {
    const calendars = this.host.calendars()
    const writable = !this.host.readOnly
    const out: HTMLElement[] = [
      el(
        'div',
        {
          cls: 'row-head band-head dates-head',
          style: { gridColumn: '1', gridRow: String(gridRow) },
          title: "When each column happens. Click a cell to set a column's dates, or right-click a column header → Date…"
        },
        [el('span', { cls: 'dates-icon', text: '📅', attr: { 'aria-hidden': 'true' } }), el('span', { cls: 'row-name' }, [el('span', { cls: 'row-name-text', text: 'Dates' })])]
      )
    ]
    for (const slot of slots) {
      const kind = slot.kind === 'col' ? 'timeline' : 'colgroup'
      const id = slot.kind === 'col' ? slot.unit.id : slot.node.id
      const label = slot.kind === 'col' ? slot.unit.label : slot.node.label
      const cs = dating.spans.get(id)
      const text = cs ? cardDateLine(cs.span, calendars, dating.shown) : ''
      const tip = this.spanTip(cs)
      out.push(
        el('div', {
          cls: ['cell dates-cell', cs?.derived && 'derived', !writable && 'read-only'],
          attr: { 'data-slot': String(slot.index) },
          style: { gridColumn: String(slot.index + 2), gridRow: String(gridRow) },
          title: [label, tip, writable ? 'Click to set its dates' : ''].filter(Boolean).join('\n'),
          on: {
            click: (e) => {
              e.stopPropagation()
              if (writable) this.host.editColumnDate(this.board.id, kind, id)
            }
          }
        }, [el('span', { cls: 'dates-text', text })])
      )
    }
    return out
  }

  /**
   * The Place row (#122): a cell per column on screen naming the places of its
   * cards. View only: worked out from the cards, so there is nothing to edit.
   */
  private renderPlacesLine(gridRow: number, slots: BoardLayout['cols']['slots']): HTMLElement[] {
    const bySlot = new Map((this.layout!.placeRow?.cells ?? []).map((c) => [c.slot, c]))
    const out: HTMLElement[] = [
      el(
        'div',
        {
          cls: 'row-head band-head places-head',
          style: { gridColumn: '1', gridRow: String(gridRow) },
          title: "Where each column happens: the places of its cards. Set a card's place from its menu."
        },
        [el('span', { cls: 'dates-icon', text: '📍', attr: { 'aria-hidden': 'true' } }), el('span', { cls: 'row-name' }, [el('span', { cls: 'row-name-text', text: 'Places' })])]
      )
    ]
    for (const slot of slots) {
      const cell = bySlot.get(slot.index)
      const label = slot.kind === 'col' ? slot.unit.label : slot.node.label
      out.push(
        el(
          'div',
          {
            cls: 'cell places-cell',
            attr: { 'data-slot': String(slot.index) },
            style: { gridColumn: String(slot.index + 2), gridRow: String(gridRow) },
            title: cell ? `${label}\n${placeRowTip(cell)}` : undefined
          },
          [el('span', { cls: 'places-text', text: cell ? placeRowText(cell) : '' })]
        )
      )
    }
    return out
  }

  /**
   * The story structure's Acts or Beats row (#141): a header, an empty cell per
   * column on screen, and the bars. A guide only: the cells take no clicks, so
   * no card can be made there.
   */
  private renderStructureLine(
    kind: 'acts' | 'beats',
    lineIndex: number,
    gridRow: number,
    slots: BoardLayout['cols']['slots'],
    inWindow: (a: number, b: number) => boolean
  ): HTMLElement[] {
    const layout = this.layout!.structure!
    const names = structureRowNames(layout.structure, layout.actsLine !== null)
    const theme = this.doc.body.classList.contains('theme-dark') ? 'dark' : 'light'
    const name = kind === 'acts' ? names.acts : names.beats
    const out: HTMLElement[] = [
      el(
        'div',
        {
          cls: `row-head band-head structure-head structure-${kind}-head`,
          style: { gridColumn: '1', gridRow: String(gridRow) },
          title:
            kind === 'acts'
              ? `${layout.structure.name}: each act runs from its first beat to its last. Right-click for more.`
              : `${layout.structure.name}: a guide to where each beat falls. Drag a beat to move it, its ends to resize it; right-click for more.`,
          on: {
            contextmenu: (e) => {
              e.preventDefault()
              this.openStructureMenu(e)
            }
          }
        },
        [
          el('span', { cls: 'dates-icon', text: kind === 'acts' || layout.actsLine === null ? '🧭' : '', attr: { 'aria-hidden': 'true' } }),
          el('span', { cls: 'row-name' }, [el('span', { cls: 'row-name-text', text: name })])
        ]
      )
    ]
    for (const slot of slots) {
      out.push(
        el('div', {
          cls: 'cell structure-cell',
          attr: { 'data-slot': String(slot.index) },
          style: { gridColumn: String(slot.index + 2), gridRow: String(gridRow) },
          on: {
            contextmenu: (e) => {
              e.preventDefault()
              this.openStructureMenu(e)
            }
          }
        })
      )
    }
    const bars = kind === 'acts' ? layout.acts : layout.beats
    if (kind === 'beats' && bars.length === 0 && slots.length > 0) {
      out.push(
        el('div', {
          cls: 'structure-empty',
          text: NO_BEATS_TEXT,
          style: { gridColumn: `${slots[0].index + 2} / ${slots[slots.length - 1].index + 3}`, gridRow: String(gridRow) }
        })
      )
    }
    const depth = this.layout!.stackDepth.get(lineIndex) ?? 1
    const slotH = this.slotHOf(lineIndex)
    const size = (slot: number): number => this.slotTops[slot + 1] - this.slotTops[slot]
    for (const bar of bars) {
      if (!inWindow(bar.startSlot, bar.endSlot)) continue
      const colors = structureBarColors(bar.actIndex, kind === 'acts' ? 'act' : 'beat', theme)
      const style: Record<string, string | undefined> = {
        gridColumn: `${bar.startSlot + 2} / ${bar.endSlot + 3}`,
        gridRow: String(gridRow),
        height: `${slotH}px`,
        '--card-border': colors.fill,
        '--card-bg': colors.fill,
        color: colors.text
      }
      if (bar.startFrac > 0) style.marginLeft = `${bar.startFrac * size(bar.startSlot)}px`
      if (bar.endFrac < 1) style.marginRight = `${(1 - bar.endFrac) * size(bar.endSlot)}px`
      if (depth > 1) {
        style.alignSelf = 'start'
        style.marginTop = `${this.stackOffset(lineIndex, bar)}px`
      }
      const tip = kind === 'acts' ? actTip(layout.structure, bar.id) : beatTip(bar)
      const node = el(
        'div',
        {
          cls: ['board-card band-card structure-bar', `structure-${kind === 'acts' ? 'act' : 'beat'}`],
          attr: { 'data-structure-id': bar.id },
          style
        },
        [el('div', { cls: 'card-content' }, [el('div', { cls: 'card-title', text: bar.label })])]
      )
      node.addEventListener('mouseenter', () => showCardHoverTip(node, tip))
      node.addEventListener('mouseleave', hideCardHoverTip)
      node.addEventListener('pointerdown', hideCardHoverTip)
      node.addEventListener('click', (e) => e.stopPropagation())
      node.addEventListener('contextmenu', (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (kind === 'beats') this.openBeatMenu(e, bar.id)
        else this.openStructureMenu(e)
      })
      // #142: a beat moves when dragged and resizes from its ends; an act follows its beats.
      if (kind === 'beats' && !this.host.readOnly) {
        node.classList.add('movable')
        node.addEventListener('pointerdown', (e) => this.beginBeatDrag(e, bar.id, 'move'))
        node.prepend(el('span', { cls: 'resize-handle left', on: { pointerdown: (e) => this.beginBeatDrag(e, bar.id, 'start') } }))
        node.append(el('span', { cls: 'resize-handle right', on: { pointerdown: (e) => this.beginBeatDrag(e, bar.id, 'end') } }))
      }
      out.push(node)
    }
    return out
  }

  private renderRowHead(char: Character, line: Extract<RowLine, { kind: 'row' }>, gridRow: number): HTMLElement {
    // A calendar row's name stays on one line, cut short, the full name in the tip (#71).
    const band = isBandLine(line)
    const expanded = !band && this.ui.isRowExpanded(char.id)
    const revising = this.ui.revising
    const head = el('div', {
      cls: ['row-head draggable', expanded && 'expanded', band && 'band-head', this.sel.lines.has(line.index) && 'zyx-selected-head'],
      attr: { 'data-rowid': char.id, draggable: !this.host.readOnly ? 'true' : undefined },
      style: { gridColumn: '1', gridRow: String(gridRow) },
      title: band ? `${char.name}\nDrag to reorder · right-click for row options` : 'Drag to reorder · right-click for row options',
      on: {
        dragstart: (e) =>
          line.group != null ? e.dataTransfer?.setData(MIME_MEMBER, char.id) : e.dataTransfer?.setData(MIME_BLOCK, char.id),
        dragover: (e) => e.preventDefault(),
        drop: (e) => (line.group != null ? this.onMemberDrop(e, char.id) : this.onBlockDrop(e, line.group ?? char.id)),
        contextmenu: (e) => {
          e.preventDefault()
          this.openRowMenu(e, char)
        }
      }
    })
    dragByMouseOnly(head)
    head.append(
      el('span', {
        cls: 'swatch',
        style: { background: char.colour },
        title: revising ? `Reveal or re-hide ${char.name}'s cards` : undefined,
        on: { click: () => revising && this.revealRow(line.index) }
      })
    )
    const nameText = el('span', { cls: 'row-name-text', text: char.name })
    if (char.hasNote) {
      head.append(
        el(
          'button',
          {
            cls: 'row-name row-note',
            title: `Read ${char.name}’s note`,
            on: { click: () => this.host.openEntityNote(this.board.id, 'character', char.id) }
          },
          [nameText, el('span', { cls: 'row-note-icon', text: '📝', attr: { 'aria-hidden': 'true' } })]
        )
      )
    } else {
      head.append(el('span', { cls: 'row-name' }, [nameText]))
    }
    if (band) return head
    const expand = el('button', {
      cls: 'row-expand',
      text: expanded ? '⤡' : '⤢',
      title: expanded ? 'Collapse name' : 'Show full name',
      on: {
        click: (e) => {
          e.stopPropagation()
          this.ui.toggleRow(char.id)
        }
      }
    })
    if (!expanded) expand.addClass('zyx-hidden')
    head.append(expand)
    // Offer expanding only when the name is actually clipped (measured after layout).
    if (!expanded) {
      window.requestAnimationFrame(() => {
        if (nameText.isConnected && nameText.scrollHeight > nameText.clientHeight + 1) expand.removeClass('zyx-hidden')
      })
    }
    return head
  }

  private renderCard(pc: PlacedCard, gridRow: number, lineDepth: number, readOnly: boolean): HTMLElement {
    const card = pc.card
    const note = pc.note
    const masked = this.ui.revising && !this.ui.isRevealed(card.id)
    const status = findCardStatus(this.host.statuses(), note?.status)
    // Where it happens (#115): an icon before the title, its name in the hover tip.
    // One place's icon, or one 🗺️ for several (#124); the tip names them all.
    const place = masked || isManuscriptCard(card) ? null : cardPlaceBadge(placesOf(note, this.host.places()))
    const image = note?.image ? this.host.resolveAsset(this.board.id, note.image) : undefined
    const imageTitle = this.host.settings().cardImageTitle
    const fixed = isManuscriptCard(card)
    const movable = !readOnly && !fixed && !this.host.readOnly
    // On a calendar row (#71) the card is a thin solid bar: its title on one
    // line, nothing else, and it never expands. Dates move to the hover tip.
    const band = this.isBand(pc.lineIndex)
    const isExp = !readOnly && !band && this.cardExpanded(card.id)
    const progress = masked || band ? undefined : note?.progress
    // Dates (#59): a line under the title in the board's chosen calendars, every
    // calendar in the hover tip, and ⚠ when a date isn't a readable Gregorian year.
    const calendars = this.host.calendars()
    const span = masked || !note ? null : cardSpan(note, calendars)
    const dateLine = span && !band ? cardDateLine(span, calendars, this.host.dateCalendars(this.board.id)) : ''
    const dateProblems = masked || !note ? [] : storedDateProblems(note, calendars)
    const dateTip = span ? spanLines(span, calendars).map((l) => `${l.name}: ${l.text}`).join('\n') : ''
    const title = note?.title ?? '(missing note)'
    const problemTip = band ? dateProblems.map((p) => `⚠️ ${p.message}`).join('\n') : ''
    // #75: what the card depends on; ⚠ where its bar starts before the other ends.
    const depsTip = masked || !note ? '' : this.dependsTip(card.id, note)
    const hoverText = masked ? undefined : [band ? title : '', note?.hover, place?.tip ?? '', dateTip, problemTip, depsTip].filter(Boolean).join('\n\n') || undefined
    const hasBody = !!note?.hasBody
    const hasLinks = !!note?.related && note.related.length > 0
    const pictured = !!image && !masked && !band
    const slotH = this.slotHOf(pc.lineIndex)
    // On a swapped board the fixed size is the card's width; its height is its chapter rows.
    const cardH = this.swapped || band ? slotH : image ? this.imageCardH : this.cardH
    // The card's extent along the time axis on a swapped board: its slots, less its 6px margins.
    const titleH = this.swapped ? this.slotTops[pc.endSlot + 1] - this.slotTops[pc.startSlot] - 12 : cardH

    const titleContent = (): (Node | string)[] => {
      if (masked) return [el('span', { cls: 'card-masked', text: '• • •', attr: { 'aria-label': 'Hidden — click to reveal' } })]
      if (band) return [title]
      const parts: (Node | string)[] = []
      if (status?.icon) parts.push(el('span', { cls: 'card-status-icon', text: `${status.icon} `, title: status.label }))
      if (place) parts.push(el('span', { cls: 'card-place-icon', text: `${place.icon} `, title: place.tip }))
      if (hasBody) parts.push(el('span', { cls: 'card-note-icon', text: '📝 ', title: 'Has note details' }))
      if (dateProblems.length) parts.push(el('span', { cls: 'card-date-problem', text: '⚠️ ', title: `${dateProblems.map((p) => p.message).join('\n')}\nFix it with Date… in the card menu.` }))
      if (!(pictured && imageTitle === 'none')) parts.push(title)
      if (hasLinks) parts.push(el('span', { cls: 'link-icon', text: ' 🔗' }))
      return parts
    }

    const style: Record<string, string | undefined> = {
      gridColumn: `${pc.startSlot + 2} / ${pc.endSlot + 3}`,
      gridRow: String(gridRow),
      height: isExp && !this.swapped ? 'auto' : `${cardH}px`,
      '--card-border': pc.colour
    }
    if (progress !== undefined) style['--pct'] = `${progress}%`
    // The card's own background (#38): a named tint (styles.css), or a hex colour
    // with text that reads on it. The outline stays the character's colour.
    const color = band ? null : parseCardColor(note?.color)
    if (band) {
      // Fill and border the same colour, so the card reads as a bar (#71).
      const solid = solidColors(note?.color, pc.colour, this.doc.body.classList.contains('theme-dark') ? 'dark' : 'light')
      style['--card-border'] = solid.fill
      style['--card-bg'] = solid.fill
      style.color = solid.text
    } else if (color?.kind === 'hex') {
      style['--card-bg'] = color.hex
      style['--card-bg-expanded'] = color.hex
      style.color = textOn(color.hex)
    }
    // Whole title lines that fit the fixed card height (border 2+2, padding 6.4+6.4),
    // so the title ends with an ellipsis instead of a half-cut line.
    // The date line (#59) takes one line of the title's room.
    if (!isExp && !pictured) style['--card-lines'] = String(Math.max(1, cardTitleLines(titleH, this.cardFont * this.text.high) - (dateLine ? 1 : 0)))
    // #74: a bar starting or ending inside a column is inset by that share of the column.
    if (band && (pc.startFrac > 0 || pc.endFrac < 1)) {
      const size = (slot: number): number => this.slotTops[slot + 1] - this.slotTops[slot]
      if (pc.startFrac > 0) style.marginLeft = `${pc.startFrac * size(pc.startSlot)}px`
      if (pc.endFrac < 1) style.marginRight = `${(1 - pc.endFrac) * size(pc.endSlot)}px`
    }
    if (lineDepth > 1) {
      style.alignSelf = 'start'
      style.marginTop = `${this.stackOffset(pc.lineIndex, pc)}px`
    }

    const node = el('div', {
      cls: [
        'board-card',
        pictured && 'image-card',
        progress !== undefined && 'has-progress',
        isExp && 'expanded',
        masked && 'masked',
        readOnly && 'read-only',
        fixed && 'manuscript-card',
        band && 'band-card',
        color && 'has-color',
        color?.kind === 'named' && `zyx-tint zyx-color-${color.name}`,
        this.isTarget('card', card.id) && 'zyx-link-target',
        this.selected.has(card.id) && 'zyx-selected'
      ],
      attr: { draggable: movable ? 'true' : undefined },
      style,
      on: {
        click: (e) => {
          e.stopPropagation()
          if (masked) {
            this.ui.toggleRevealed(card.id)
            return
          }
          // #148: the card whose note opens is the selected one (also in popup mode, where no editor follows).
          this.select([card.id])
          if (note) this.host.openNote(this.board.id, note.id)
        },
        contextmenu: (e) => {
          e.preventDefault()
          e.stopPropagation()
          if (!readOnly) this.openCardMenu(e, card)
        }
      }
    })
    if (movable) {
      dragByMouseOnly(node)
      node.addEventListener('dragstart', (e) => {
        hideCardHoverTip()
        e.dataTransfer?.setData('text/plain', card.id)
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
      })
    }
    if (hoverText) {
      node.addEventListener('mouseenter', () => showCardHoverTip(node, hoverText))
      node.addEventListener('mouseleave', hideCardHoverTip)
      node.addEventListener('pointerdown', hideCardHoverTip)
    }

    // #204: on a phone a swipe that starts on a card's edge scrolls; its menu's Columns… sets the span.
    const resizable = movable && !Platform.isPhone
    if (resizable) node.append(el('span', { cls: 'resize-handle left', on: { pointerdown: (e) => this.beginResize(e, card, 'start') } }))
    if (pictured) {
      const body = el('div', { cls: `card-image-body title-${imageTitle}` })
      body.append(el('img', { cls: 'card-image', attr: { src: image, alt: '', loading: 'lazy', draggable: 'false' } }))
      if (imageTitle !== 'none') body.append(el('div', { cls: 'card-title' }, titleContent()))
      if (imageTitle === 'none' && (!!status?.icon || !!place || hasBody || hasLinks || dateProblems.length > 0)) body.append(el('div', { cls: 'card-image-badges' }, titleContent()))
      if (dateLine && imageTitle !== 'none') body.append(el('div', { cls: 'card-date', text: dateLine }))
      node.append(body)
    } else {
      const content = [el('div', { cls: 'card-title' }, titleContent())]
      if (dateLine) content.push(el('div', { cls: 'card-date', text: dateLine }))
      node.append(el('div', { cls: 'card-content' }, content))
    }
    // The ℹ️ marks the author's own hover text, not a tip that only holds dates.
    if (!masked && !band && note?.hover) node.append(el('span', { cls: 'card-hover-icon', text: 'ℹ️', attr: { 'aria-label': 'Has hover text' } }))
    const expandable = (note?.title?.length ?? 0) > 36
    if (expandable && !readOnly && !band && !(pictured && imageTitle === 'none')) {
      node.append(
        el('button', {
          cls: 'card-expand',
          text: isExp ? '⤡' : '⤢',
          title: isExp ? 'Collapse card' : 'Expand card',
          on: {
            click: (e) => {
              e.stopPropagation()
              this.ui.toggle(card.id)
            }
          }
        })
      )
    }
    if (resizable) node.append(el('span', { cls: 'resize-handle right', on: { pointerdown: (e) => this.beginResize(e, card, 'end') } }))
    return node
  }

  /** The hover tip's lines about what a card depends on (#75); '' when nothing. */
  private dependsTip(cardId: string, note: Note): string {
    const deps = resolveDependsOn(note, this.data!.notes)
    return deps
      .map((d) => {
        const late = this.depLines.some((l) => l.to.card.id === cardId && l.from.note?.id === d.noteId && l.late)
        if (late) return `⚠️ Depends on “${d.name}”, but starts before it ends.`
        return d.noteId ? `Depends on “${d.name}”.` : `Depends on ${d.text} (not on this board).`
      })
      .join('\n')
  }

  /**
   * The depends-on lines (#75) as one SVG over the grid: from the end of each
   * earlier bar to the start of the bar that depends on it, red when that bar
   * starts first. Worked out from the layout, not measured, like the row window.
   */
  private renderDependsLines(lines: DependsLine[]): SVGSVGElement {
    const NS = 'http://www.w3.org/2000/svg'
    const swapped = this.swapped
    const { stackDepth } = this.layout!
    const inset = 6
    const size = (slot: number): number => this.slotTops[slot + 1] - this.slotTops[slot]
    // Along time: where a bar's start and end are drawn (its margins, #74 insets included).
    const startAt = (pc: PlacedCard): number => this.slotTops[pc.startSlot] + (pc.startFrac > 0 ? pc.startFrac * size(pc.startSlot) : inset)
    const endAt = (pc: PlacedCard): number => this.slotTops[pc.endSlot + 1] - (pc.endFrac < 1 ? (1 - pc.endFrac) * size(pc.endSlot) : inset)
    // Across: the middle of the bar, on its stack level.
    const middle = (pc: PlacedCard): number => {
      const top = this.lineTops[pc.lineIndex]
      const depth = stackDepth.get(pc.lineIndex) ?? 1
      if (depth === 1) return (top + this.lineTops[pc.lineIndex + 1]) / 2
      return top + this.stackOffset(pc.lineIndex, pc) + this.slotHOf(pc.lineIndex) / 2
    }
    const xy = (t: number, l: number): string => (swapped ? `${l},${t}` : `${t},${l}`)
    const svg = this.doc.createElementNS(NS, 'svg')
    svg.setAttribute('class', 'zyx-depends')
    const total = { t: this.slotTops[this.slotTops.length - 1], l: this.lineTops[this.lineTops.length - 1] }
    svg.setAttribute('width', String(swapped ? total.l : total.t))
    svg.setAttribute('height', String(swapped ? total.t : total.l))
    svg.setAttribute('aria-hidden', 'true')
    const defs = this.doc.createElementNS(NS, 'defs')
    for (const kind of ['ok', 'late']) {
      const marker = this.doc.createElementNS(NS, 'marker')
      marker.setAttribute('id', `zyx-dep-arrow-${kind}`)
      marker.setAttribute('viewBox', '0 0 8 8')
      marker.setAttribute('refX', '7')
      marker.setAttribute('refY', '4')
      marker.setAttribute('markerWidth', '7')
      marker.setAttribute('markerHeight', '7')
      marker.setAttribute('orient', 'auto-start-reverse')
      const head = this.doc.createElementNS(NS, 'path')
      head.setAttribute('d', 'M0,0 L8,4 L0,8 z')
      head.setAttribute('class', `zyx-dep-head ${kind}`)
      marker.append(head)
      defs.append(marker)
    }
    svg.append(defs)
    for (const line of lines) {
      const t1 = endAt(line.from)
      const l1 = middle(line.from)
      const t2 = startAt(line.to)
      const l2 = middle(line.to)
      const bend = Math.max(24, Math.abs(t2 - t1) / 2)
      const path = this.doc.createElementNS(NS, 'path')
      path.setAttribute('d', `M${xy(t1, l1)} C${xy(t1 + bend, l1)} ${xy(t2 - bend, l2)} ${xy(t2, l2)}`)
      path.setAttribute('class', ['zyx-dep-line', line.late ? 'late' : 'ok'].join(' '))
      path.setAttribute('marker-end', `url(#zyx-dep-arrow-${line.late ? 'late' : 'ok'})`)
      path.dataset.from = line.from.card.id
      path.dataset.to = line.to.card.id
      svg.append(path)
    }
    return svg
  }

  // ── Actions ──────────────────────────────────────────────────────────────

  /** Position… (#74): a calendar-row bar's start and end inside its columns, typed as percentages. */
  private async editPosition(card: Card, title: string): Promise<void> {
    const insets = cardInsets(card)
    const got = await this.host.askPosition({
      title,
      startAt: Math.round(insets.start * 100),
      endAt: Math.round(insets.end * 100),
      oneColumn: card.colStart === card.colEnd
    })
    if (!got) return
    const next = positionedBar(card, got.startAt, got.endAt)
    if (JSON.stringify(next) !== JSON.stringify(card)) this.host.updateCard(this.board.id, next)
  }

  private save(next: Board): void {
    if (this.host.readOnly) return
    this.host.saveBoard(next)
  }

  /** A change to how the board looks only (#160: allowed while the project is locked). */
  private saveView(next: Board): void {
    if (!this.host.canChangeView) return
    this.host.saveBoardView(next)
  }

  private toggleColGroup(id: string): void {
    const b = this.board
    const set = b.collapsedColGroups.includes(id) ? b.collapsedColGroups.filter((g) => g !== id) : [...b.collapsedColGroups, id]
    this.saveView({ ...b, collapsedColGroups: set })
  }
  private toggleRowGroup(group: string): void {
    const b = this.board
    const set = b.collapsedRowGroups.includes(group)
      ? b.collapsedRowGroups.filter((g) => g !== group)
      : [...b.collapsedRowGroups, group]
    this.saveView({ ...b, collapsedRowGroups: set })
  }

  private revealGroup(ids: string[]): void {
    if (ids.length === 0) return
    this.ui.revealMany(ids, !ids.every((id) => this.ui.isRevealed(id)))
  }
  private revealRow(lineIndex: number): void {
    this.revealGroup(this.layout!.fullCards.filter((pc) => pc.lineIndex === lineIndex).map((pc) => pc.card.id))
  }
  private revealColumn(slotIndex: number): void {
    this.revealGroup(
      this.layout!.fullCards.filter((pc) => pc.startSlot <= slotIndex && pc.endSlot >= slotIndex).map((pc) => pc.card.id)
    )
  }

  private onMemberDrop(e: DragEvent, targetId: string): void {
    const id = e.dataTransfer?.getData(MIME_MEMBER)
    if (id) this.save({ ...this.board, rowOrder: reorderRowMember(this.board, this.data!.characters, id, targetId) })
  }
  private onBlockDrop(e: DragEvent, targetKey: string): void {
    const key = e.dataTransfer?.getData(MIME_BLOCK)
    if (key) this.save({ ...this.board, rowGroupOrder: reorderRowBlocks(this.board, this.data!.characters, key, targetKey) })
  }

  private onWheel(e: WheelEvent): void {
    hideCardHoverTip()
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    const next = Math.round(Math.min(2, Math.max(0.5, this.zoom * (1 - e.deltaY * 0.0015))) * 100) / 100
    this.pendingZoom = next
    this.render()
    if (this.zoomTimer !== null) window.clearTimeout(this.zoomTimer)
    this.zoomTimer = window.setTimeout(() => {
      this.zoomTimer = null
      this.saveView({ ...this.board, zoom: next })
    }, ZOOM_SAVE_DELAY)
  }

  private cellFromEvent(e: Event): { row: string; col: string } | null {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('.cell:not(.collapsed-cell)')
    const row = cell?.dataset.row
    const col = cell?.dataset.col
    return row && col ? { row, col } : null
  }

  private onGridClick(e: MouseEvent): void {
    if (this.host.readOnly) return
    const msKey = (e.target as HTMLElement).closest<HTMLElement>('.manuscript-cell')?.dataset.cell
    if (msKey) {
      const cell = this.layout?.manuscript?.cells.find((c) => c.key === msKey)
      if (cell) this.startManuscript(cell)
      return
    }
    const hit = this.cellFromEvent(e)
    if (hit) void this.createAt(hit.row, hit.col)
  }

  private async createAt(rowId: string, colId: string): Promise<void> {
    const title = await this.host.askText({ title: 'New card', placeholder: 'Card title', cta: 'Create' })
    if (title && title.trim()) {
      await this.host.createCard({ boardId: this.board.id, title: title.trim(), rowId, colStart: colId, colEnd: colId })
    }
  }

  /** Start a Manuscript-row cell (#204): its note, then straight into the editor. */
  private startManuscript(cell: PlacedManuscriptCell): void {
    if (this.pendingManuscript) return
    this.pendingManuscript = cell.key
    this.host
      .createCard({
        boardId: this.board.id,
        title: cell.label,
        rowId: MANUSCRIPT_ROW_ID,
        colStart: cell.unitIds[0],
        colEnd: cell.unitIds[cell.unitIds.length - 1],
        cell: cell.ref
      })
      .catch(() => (this.pendingManuscript = null))
  }

  private checkPendingManuscript(): void {
    const key = this.pendingManuscript
    if (!key || !this.data) return
    const card = this.data.board.cards.find((c) => isManuscriptCard(c) && c.cell && cellKey(c.cell) === key)
    const note = card && noteForCard(this.data.notes, card.noteUid)
    if (!note) return
    this.pendingManuscript = null
    this.host.openNote(this.data.board.id, note.id)
  }

  private onGridDrop(e: DragEvent): void {
    const hit = this.cellFromEvent(e)
    if (!hit || this.host.readOnly) return
    e.preventDefault()
    const cardId = e.dataTransfer?.getData('text/plain')
    const card = this.board.cards.find((c) => c.id === cardId)
    if (!card) return
    const fullOrder = orderedColumnIds(this.data!.timeline, this.data!.colGroups)
    this.host.updateCard(this.board.id, movedCard(card, hit.row, hit.col, fullOrder))
  }

  private beginResize(e: PointerEvent, card: Card, edge: 'start' | 'end'): void {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const pointer = e.pointerId
    const grid = this.scrollEl
    const layout = this.layout!
    const unitIdBySlot = layout.cols.slots.map((s) => (s.kind === 'col' ? s.unit.id : null))
    const fullOrder = orderedColumnIds(this.data!.timeline, this.data!.colGroups)
    // Along the time axis: across a normal board, down a swapped one (#42).
    const slotAt = (ev: PointerEvent): number => {
      const rect = grid.getBoundingClientRect()
      if (this.swapped) return this.slotAtPos(ev.clientY - rect.top + grid.scrollTop)
      const x = ev.clientX - rect.left + grid.scrollLeft - this.lineHeadSize
      return Math.min(layout.cols.slots.length - 1, Math.max(0, Math.floor(x / this.slotLen)))
    }
    // #74: a calendar-row bar's end snaps to tenths of a column, not whole columns.
    const period = this.data!.characters.find((c) => c.id === card.rowId)
    const inside = !!period && isCalendarRow(period)
    const posAt = (ev: PointerEvent): number => {
      const rect = grid.getBoundingClientRect()
      return this.swapped ? ev.clientY - rect.top + grid.scrollTop : ev.clientX - rect.left + grid.scrollLeft
    }
    const move = rafThrottle((ev: PointerEvent) => {
      const slot = slotAt(ev)
      const unitId = unitIdBySlot[slot]
      if (!unitId) return
      if (inside) {
        const size = this.slotTops[slot + 1] - this.slotTops[slot]
        const pct = snapPercent((posAt(ev) - this.slotTops[slot]) / (size || 1))
        const next = resizedBar(card, edge, unitId, pct, fullOrder)
        this.preview = { cardId: card.id, colStart: next.colStart, colEnd: next.colEnd, startAt: next.startAt, endAt: next.endAt }
      } else {
        this.preview =
          edge === 'end'
            ? { cardId: card.id, colStart: card.colStart, colEnd: unitId }
            : { cardId: card.id, colStart: unitId, colEnd: card.colEnd }
      }
      this.render()
    })
    const onMove = (ev: PointerEvent): void => {
      if (ev.pointerId === pointer) move.run(ev)
    }
    const stop = (): void => {
      move.flush()
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('pointerdown', onCancel, true)
    }
    // #204: a touch that turns into a scroll saves nothing. Its pointercancel can
    // go missing, as the redraw takes away the edge it began on, so a new press
    // ends the resize too: it must not be what saves it.
    const onCancel = (): void => {
      stop()
      this.preview = null
      this.render()
    }
    const onUp = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointer) return
      stop()
      const p = this.preview
      this.preview = null
      if (p && p.cardId === card.id && inside) {
        const { startAt: _s, endAt: _e, ...rest } = card
        const next = { ...rest, colStart: p.colStart, colEnd: p.colEnd, ...(p.startAt !== undefined ? { startAt: p.startAt } : {}), ...(p.endAt !== undefined ? { endAt: p.endAt } : {}) }
        if (JSON.stringify(next) !== JSON.stringify(card)) this.host.updateCard(this.board.id, next)
        else this.render()
      } else if (p && p.cardId === card.id) {
        const a = fullOrder.indexOf(p.colStart)
        const b = fullOrder.indexOf(p.colEnd)
        this.host.updateCard(this.board.id, { ...card, colStart: fullOrder[Math.min(a, b)], colEnd: fullOrder[Math.max(a, b)] })
      } else {
        this.render()
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('pointerdown', onCancel, true)
  }

  /**
   * Drag a story-structure beat (#142): `move` shifts the whole bar, keeping its
   * length; `start` and `end` resize it from that end. Both snap to tenths of a
   * column, as calendar-row bars do (#74), and are drawn as a preview until the
   * pointer is let go. A pointer let go where it went down changes nothing.
   */
  private beginBeatDrag(e: PointerEvent, beatId: string, mode: 'move' | 'start' | 'end'): void {
    if (e.button !== 0) return
    const beat = shownStructure(this.board)?.beats.find((b) => b.id === beatId)
    if (!beat || !isPlaced(beat)) return
    e.preventDefault()
    e.stopPropagation()
    hideCardHoverTip()
    const grid = this.scrollEl
    const layout = this.layout!
    const unitIdBySlot = layout.cols.slots.map((s) => (s.kind === 'col' ? s.unit.id : null))
    const order = orderedColumnIds(this.data!.timeline, this.data!.colGroups)
    /** Where the pointer is along the time axis: a column and a snapped % into it. Null over a folded group. */
    const pointAt = (ev: PointerEvent): { unitId: string; pct: number; pos: number } | null => {
      const rect = grid.getBoundingClientRect()
      const raw = this.swapped ? ev.clientY - rect.top + grid.scrollTop : ev.clientX - rect.left + grid.scrollLeft
      const slot = this.swapped
        ? this.slotAtPos(raw)
        : Math.min(layout.cols.slots.length - 1, Math.max(0, Math.floor((raw - this.lineHeadSize) / this.slotLen)))
      const unitId = unitIdBySlot[slot]
      if (!unitId) return null
      const size = this.slotTops[slot + 1] - this.slotTops[slot]
      const pct = snapPercent((raw - this.slotTops[slot]) / (size || 1))
      return { unitId, pct, pos: order.indexOf(unitId) * 100 + pct }
    }
    const from = pointAt(e)
    const move = rafThrottle((ev: PointerEvent) => {
      const p = pointAt(ev)
      if (!p) return
      let next: StructureBeat
      if (mode === 'move') {
        if (!from) return
        next = movedBar(beat, p.pos - from.pos, order)
      } else {
        next = resizedBar(beat, mode, p.unitId, p.pct, order)
      }
      this.beatPreview = { beatId, beat: next }
      this.render()
    })
    const stop = (): void => {
      window.removeEventListener('pointermove', move.run)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
    const onUp = (): void => {
      move.flush()
      stop()
      const p = this.beatPreview
      this.beatPreview = null
      if (p && p.beatId === beatId && JSON.stringify(p.beat) !== JSON.stringify(beat)) this.save(withBeat(this.board, beatId, () => p.beat))
      else if (p) this.render()
    }
    // A touch that turns into a scroll cancels the drag: nothing is saved.
    const onCancel = (): void => {
      stop()
      if (this.beatPreview) {
        this.beatPreview = null
        this.render()
      }
    }
    window.addEventListener('pointermove', move.run)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
  }

  /** The beat bar's menu (#142): rename it, its hint, its exact position, or take it off the board. */
  private openBeatMenu(e: MouseEvent, beatId: string): void {
    const beat = shownStructure(this.board)?.beats.find((b) => b.id === beatId)
    if (!beat) return
    const menu = new Menu()
    const ro = this.host.readOnly
    const edit = (fn: (b: StructureBeat) => StructureBeat): void => this.save(withBeat(this.board, beatId, fn))
    menu.addItem((i) =>
      i
        .setTitle('Rename…')
        .setIcon('pencil')
        .setDisabled(ro)
        .onClick(async () => {
          const name = await this.host.askText({ title: 'Rename beat', value: beat.label, cta: 'Rename' })
          if (name !== null) edit((b) => renamedBeat(b, name))
        })
    )
    menu.addItem((i) =>
      i
        .setTitle('Edit hint…')
        .setIcon('info')
        .setDisabled(ro)
        .onClick(async () => {
          const hint = await this.host.askText({ title: `Hint for ${beat.label}`, placeholder: 'What this beat is for', value: beat.hint ?? '', cta: 'Save' })
          if (hint !== null) edit((b) => withHint(b, hint))
        })
    )
    if (isPlaced(beat)) {
      menu.addItem((i) =>
        i
          .setTitle('Position…')
          .setIcon('move-horizontal')
          .setDisabled(ro)
          .onClick(async () => {
            const got = await this.host.askPosition({ title: beat.label, startAt: beat.startAt ?? 0, endAt: beat.endAt ?? 100, oneColumn: beat.colStart === beat.colEnd })
            if (got) edit((b) => positionedBar(b as StructureBeat & { colStart: string; colEnd: string }, got.startAt, got.endAt))
          })
      )
      menu.addItem((i) =>
        i
          .setTitle('Remove from row')
          .setIcon('eye-off')
          .setDisabled(ro)
          .onClick(() => edit(unplacedBeat))
      )
    }
    menu.addSeparator()
    this.addStructureItems(menu, e)
    menu.showAtMouseEvent(e)
  }

  /** The structure rows' header menu (#142). */
  private openStructureMenu(e: MouseEvent): void {
    const menu = new Menu()
    this.addStructureItems(menu, e)
    menu.showAtMouseEvent(e)
  }

  /** Place beat…, Spread beats, Change structure…, Hide: on the header menu and under a beat's own items. */
  private addStructureItems(menu: Menu, e: MouseEvent): void {
    const s = shownStructure(this.board)
    if (!s) return
    const ro = this.host.readOnly
    const order = orderedColumnIds(this.data!.timeline, this.data!.colGroups)
    const away = unplacedBeats(s, order)
    menu.addItem((i) =>
      i
        .setTitle(away.length ? `Place beat… (${away.length})` : 'Place beat…')
        .setIcon('plus')
        .setDisabled(ro || away.length === 0 || order.length === 0)
        .onClick(() => {
          // A second menu where the first was, as Obsidian has no public submenu:
          // the beats not on the board, in story order.
          const at = { x: e.clientX, y: e.clientY }
          window.setTimeout(() => {
            const pick = new Menu()
            for (const beat of away) pick.addItem((i2) => i2.setTitle(beat.label).onClick(() => this.save(withBeat(this.board, beat.id, (b) => placedBeat(s.id, b, order)))))
            pick.showAtPosition(at)
          }, 0)
        })
    )
    menu.addItem((i) =>
      i
        .setTitle('Spread beats')
        .setIcon('align-horizontal-space-around')
        .setDisabled(ro || order.length === 0)
        .onClick(async () => {
          if (beatsMovedByHand(s, order)) {
            const ok = await this.host.confirm({
              title: 'Spread beats',
              message: `Put every beat of ${s.name} back where it usually falls? Beats you moved go back too. Names and hints are kept.`,
              cta: 'Spread beats'
            })
            if (!ok) return
          }
          this.save(withShownStructure(this.board, respreadStructure(s, order)))
        })
    )
    menu.addItem((i) => i.setTitle('Change structure…').setIcon('settings').setDisabled(ro).onClick(() => this.host.editBoard(this.board.id)))
    menu.addItem((i) => i.setTitle('Hide').setIcon('eye-off').onClick(() => this.host.hideStructureRow(this.board.id)))
  }

  private beginHeaderResize(e: PointerEvent): void {
    e.preventDefault()
    e.stopPropagation()
    // A swapped board's width is a Zyx Plot setting, so it can change on a read-only project too.
    if (this.host.readOnly && !this.swapped) return
    const startX = e.clientX
    // A swapped board's chapter-name column (#43), or the row-header column.
    const swapped = this.swapped
    const startW = swapped ? this.slotHeadSize : (this.board.rowHeaderWidth ?? ROW_HEADER_W_DEFAULT)
    const maxW = Math.max(ROW_HEADER_W_MIN, Math.floor(this.scrollEl.clientWidth * ROW_HEADER_W_MAX_FRACTION))
    const move = rafThrottle((ev: PointerEvent) => {
      this.headerDrag = Math.min(maxW, Math.max(ROW_HEADER_W_MIN, startW + ev.clientX - startX))
      this.render()
    })
    const onUp = (): void => {
      move.flush()
      window.removeEventListener('pointermove', move.run)
      window.removeEventListener('pointerup', onUp)
      const w = this.headerDrag
      this.headerDrag = null
      if (w != null && w !== startW && swapped) this.host.saveSwappedHeadWidth(this.board.id, w)
      else if (w != null && w !== startW) this.save({ ...this.board, rowHeaderWidth: w })
      else this.render()
    }
    window.addEventListener('pointermove', move.run)
    window.addEventListener('pointerup', onUp)
  }

  private resetHeaderWidth(): void {
    if (this.swapped) {
      if (this.host.swappedHeadWidth(this.board.id) !== undefined) this.host.saveSwappedHeadWidth(this.board.id, null)
      return
    }
    if ((this.board.rowHeaderWidth ?? ROW_HEADER_W_DEFAULT) !== ROW_HEADER_W_DEFAULT) {
      this.save({ ...this.board, rowHeaderWidth: ROW_HEADER_W_DEFAULT })
    }
  }

  // ── Context menus (Obsidian's Menu) ─────────────────────────────────────

  /** The list for Status or Complete: one pick, ticked where the note is now, saved at once. */
  private openChoiceMenu(group: CardMenuGroup, noteId: string, at: { x: number; y: number }): void {
    const menu = new Menu()
    for (const c of group.choices) {
      menu.addItem((i) =>
        i
          .setTitle(c.icon ? `${c.icon} ${c.label}` : c.label)
          .setChecked(c.checked)
          .onClick(() => void this.host.saveNote(this.board.id, noteId, c.patch))
      )
    }
    menu.showAtPosition(at)
  }

  /**
   * Where a card happens (#115): its places are ticked; picking one adds it, or
   * takes it off (#124). No place clears them; New place… adds a new one.
   */
  private openPlaceMenu(note: Note, at: { x: number; y: number }): void {
    const menu = new Menu()
    for (const c of placeChoices(note, this.host.places())) {
      menu.addItem((i) =>
        i
          .setTitle(c.label)
          .setChecked(c.checked)
          .onClick(() => void this.host.saveNote(this.board.id, note.id, placePatch(note, togglePlace(note, c.id))))
      )
    }
    menu.addSeparator()
    menu.addItem((i) => i.setTitle('New place…').onClick(() => this.host.newPlace(this.board.id, note.id)))
    menu.showAtPosition(at)
  }

  /**
   * A card's colour (#38): none, a named colour, or any colour typed in. One
   * pick, ticked where the note is now, saved at once.
   */
  private openColorMenu(noteId: string, current: string | undefined, at: { x: number; y: number }): void {
    const save = (color: string | undefined): void => void this.host.saveNote(this.board.id, noteId, { color })
    const now = parseCardColor(current)
    const key = now ? (now.kind === 'named' ? now.name : now.hex) : null
    const menu = new Menu()
    menu.addItem((i) => i.setTitle('No colour').setChecked(!current?.trim()).onClick(() => save(undefined)))
    for (const name of CARD_COLOR_NAMES) menu.addItem((i) => i.setTitle(colorTitle(name)).setChecked(key === name).onClick(() => save(name)))
    if (now?.kind === 'hex') menu.addItem((i) => i.setTitle(colorTitle(now.hex)).setChecked(true).onClick(() => save(now.hex)))
    // A value that isn't a colour is kept in the note; say so rather than hide it.
    if (current?.trim() && !now) menu.addItem((i) => i.setTitle(`${current.trim()} (not a colour)`).setChecked(true).setDisabled(true))
    menu.addSeparator()
    menu.addItem((i) =>
      i.setTitle('Custom colour…').onClick(async () => {
        const typed = await this.host.askText({
          title: 'Card colour',
          placeholder: '#ff8800, or a colour name',
          value: now?.kind === 'hex' ? now.hex : '',
          cta: 'Set colour'
        })
        if (typed === null || !typed.trim()) return
        const color = normalizeCardColor(typed)
        if (color) save(color)
        else new Notice(`"${typed.trim()}" isn't a colour. Use a hex colour such as #ff8800, or one of: ${CARD_COLOR_NAMES.join(', ')}.`, 8000)
      })
    )
    menu.showAtPosition(at)
  }

  private openCardMenu(e: MouseEvent, card: Card): void {
    hideCardHoverTip()
    const note = noteForCard(this.data!.notes, card.noteUid)
    const menu = new Menu()
    menu.addItem((i) =>
      i
        .setTitle('Open note')
        .setIcon('file-text')
        .setDisabled(!note)
        .onClick(() => note && this.host.openNote(this.board.id, note.id))
    )
    if (note) this.addLinkItems(menu, { kind: 'card', cardId: card.id })
    if (!this.host.readOnly) {
      if (note) {
        menu.addSeparator()
        // Status and Complete (StoryLine #234), built from the same shared list
        // as StoryLine's menu. Obsidian has no public submenu, so each item opens
        // a second menu where the first one was.
        const at = { x: e.clientX, y: e.clientY }
        for (const group of cardMenuGroups(this.host.statuses(), note)) {
          menu.addItem((i) =>
            i
              .setTitle(`${group.label}…`)
              .setIcon(group.id === 'status' ? 'circle-dot' : 'percent')
              // After this menu has closed, or the same click closes the new one.
              .onClick(() => window.setTimeout(() => this.openChoiceMenu(group, note.id, at), 0))
          )
        }
        // Where it happens (#115). A manuscript card is about the text, so it has no place.
        if (!isManuscriptCard(card)) {
          menu.addItem((i) =>
            i
              .setTitle('Place…')
              .setIcon('map-pin')
              .onClick(() => window.setTimeout(() => this.openPlaceMenu(note, at), 0))
          )
        }
        // The card's background colour (#38).
        menu.addItem((i) =>
          i
            .setTitle('Colour…')
            .setIcon('palette')
            .onClick(() => window.setTimeout(() => this.openColorMenu(note.id, note.color, at), 0))
        )
        // When it happens (#59): typed in any calendar, saved as a Gregorian year.
        menu.addItem((i) =>
          i
            .setTitle(note.date ? 'Date…' : 'Set date…')
            .setIcon('calendar')
            .onClick(() => this.host.editCardDate(this.board.id, note.id))
        )
        // #74: where a calendar-row bar starts and ends inside its columns.
        const period = this.data!.characters.find((c) => c.id === card.rowId)
        if (period && isCalendarRow(period)) {
          menu.addItem((i) => i.setTitle('Position…').setIcon('move-horizontal').onClick(() => void this.editPosition(card, note.title)))
          // #75: the bars this one is plotted on.
          menu.addItem((i) => i.setTitle('Depends on…').setIcon('git-merge').onClick(() => this.host.editDependsOn(this.board.id, note.id)))
        }
        // Choose or change the image, and remove it (StoryLine #235).
        for (const action of cardImageActions(note)) {
          menu.addItem((i) =>
            i
              .setTitle(action.label)
              .setIcon(action.id === 'removeImage' ? 'image-off' : 'image')
              .onClick(() =>
                action.patch
                  ? void this.host.saveNote(this.board.id, note.id, action.patch)
                  : this.host.chooseImage(this.board.id, note.id, note.image)
              )
          )
        }
        // Move it without dragging (#48): drag doesn't work with touch on mobile.
        if (!isManuscriptCard(card)) {
          menu.addItem((i) => i.setTitle('Move card…').setIcon('move').onClick(() => void this.moveCardByMenu(card)))
          // #204: span columns without dragging an edge.
          menu.addItem((i) => i.setTitle('Columns…').setIcon('columns-2').onClick(() => void this.spanCardByMenu(card)))
        }
        // Hover text (#13): Zyx Plot has no note form, so set it from here.
        menu.addItem((i) =>
          i
            .setTitle(note.hover ? 'Edit hover text…' : 'Add hover text…')
            .setIcon('info')
            .onClick(() => this.host.editHoverText(this.board.id, note.id, note.hover))
        )
        menu.addSeparator()
      }
      menu.addItem((i) =>
        i
          .setTitle('Delete card')
          .setIcon('trash')
          .setWarning(true)
          .onClick(() => void this.deleteCardByMenu(card, note))
      )
    }
    menu.showAtMouseEvent(e)
  }

  /**
   * Delete a card, or the card and its note (#97). A note without its card
   * can't be seen in Zyx Plot, so the author may want it gone too; it goes to
   * the trash. A manuscript card's note is the prose itself, so that warning
   * says so plainly.
   */
  private async deleteCardByMenu(card: Card, note: Note | undefined): Promise<void> {
    const choice = await this.host.choose(deleteCardPrompt(isManuscriptCard(card), note?.title))
    if (choice === 'card') this.host.deleteCard(this.board.id, card.id)
    else if (choice === 'cardAndNote' && note) this.host.deleteCardAndNote(this.board.id, note.id)
  }

  /** "Copy path" and friends (#37), after a separator. */
  private addLinkItems(menu: Menu, target: LinkTarget): void {
    menu.addSeparator()
    addLinkItems(menu, (how) => this.host.copyLink(this.board.id, target, how))
  }

  /** Every column in board order, for a list to pick from: each with its groups before its name. */
  private columnChoices(): { id: string; label: string }[] {
    const data = this.data!
    const unitOf = new Map(data.timeline.map((u) => [u.id, u]))
    const groupOf = new Map(data.colGroups.map((g) => [g.id, g]))
    // A column's label with its groups before it: "Part One › 3 — The Castle Closes".
    const path = (id: string): string => {
      const unit = unitOf.get(id)!
      const labels = [unit.label]
      for (let g = unit.parent ? groupOf.get(unit.parent) : undefined; g; g = g.parent ? groupOf.get(g.parent) : undefined) labels.unshift(g.label)
      return labels.join(' › ')
    }
    return orderedColumnIds(data.timeline, data.colGroups).map((id) => ({ id, label: path(id) }))
  }

  /** Set a card's first and last column from lists (#204), without dragging its edges. */
  private async spanCardByMenu(card: Card): Promise<void> {
    const cols = this.columnChoices()
    const span = await this.host.chooseCardSpan({ cols, first: card.colStart, last: card.colEnd })
    if (!span) return
    const next = spannedCard(card, span.first, span.last, cols.map((c) => c.id))
    if (next.colStart === card.colStart && next.colEnd === card.colEnd) return
    this.host.updateCard(this.board.id, next)
  }

  /** Move a card to a row and column picked from lists (#48). */
  private async moveCardByMenu(card: Card): Promise<void> {
    const data = this.data!
    const cols = this.columnChoices()
    const rows = boardMembers(data.board, data.characters).map((c) => ({ id: c.id, label: c.name }))
    const place = await this.host.chooseCardPlace({ rows, cols, row: card.rowId, col: card.colStart })
    if (!place || (place.row === card.rowId && place.col === card.colStart)) return
    this.host.updateCard(this.board.id, movedCard(card, place.row, place.col, cols.map((c) => c.id)))
  }

  private openColGroupMenu(e: MouseEvent, groupId: string): void {
    const menu = new Menu()
    menu.addItem((i) => i.setTitle('Open note').setIcon('file-text').onClick(() => this.host.openEntityNote(this.board.id, 'colgroup', groupId)))
    this.addDateItem(menu, 'colgroup', groupId)
    this.addLinkItems(menu, { kind: 'colgroup', id: groupId })
    menu.showAtMouseEvent(e)
  }

  private openRowMenu(e: MouseEvent, char: Character): void {
    const menu = new Menu()
    menu.addItem((i) => i.setTitle('Open note').setIcon('file-text').onClick(() => this.host.openEntityNote(this.board.id, 'character', char.id)))
    this.addLinkItems(menu, { kind: 'character', id: char.id })
    if (this.host.readOnly) {
      menu.showAtMouseEvent(e)
      return
    }
    menu.addSeparator()
    // Reorder without dragging (#48), as dragging the header does.
    const up = movedRow(this.board, this.data!.characters, char.id, -1)
    const down = movedRow(this.board, this.data!.characters, char.id, 1)
    menu.addItem((i) => i.setTitle('Move up').setIcon('arrow-up').setDisabled(!up).onClick(() => up && this.save(up)))
    menu.addItem((i) => i.setTitle('Move down').setIcon('arrow-down').setDisabled(!down).onClick(() => down && this.save(down)))
    menu.addSeparator()
    menu.addItem((i) => i.setTitle('Hide row').setIcon('eye-off').onClick(() => this.save({ ...this.board, hiddenRows: [...this.board.hiddenRows, char.id] })))
    menu.addItem((i) =>
      i
        .setTitle('Remove from this board')
        .setIcon('user-minus')
        .setWarning(true)
        .onClick(() => {
          // #84: a row with cards is not taken off; the author moves or deletes them
          // first, so no scene goes by accident. The character stays in the project.
          const blocked = removeBlocked(this.board, char)
          if (blocked) new Notice(blocked, 8000)
          else this.save(removeBoardMember(this.board, this.data!.characters, char.id))
        })
    )
    menu.showAtMouseEvent(e)
  }

  private openColumnMenu(e: MouseEvent, unitId: string, label: string): void {
    const menu = new Menu()
    if (!this.host.readOnly) {
      menu.addItem((i) =>
        i
          .setTitle(`Hide ${label}`)
          .setIcon('eye-off')
          .onClick(() => this.save({ ...this.board, hiddenCols: [...this.board.hiddenCols, unitId] }))
      )
    }
    menu.addItem((i) => i.setTitle('Open note').setIcon('file-text').onClick(() => this.host.openEntityNote(this.board.id, 'timeline', unitId)))
    this.addDateItem(menu, 'timeline', unitId)
    this.addLinkItems(menu, { kind: 'column', id: unitId })
    menu.showAtMouseEvent(e)
  }

  /** Set date… / Date… for a column or group (#73), as a card has. */
  private addDateItem(menu: Menu, kind: 'timeline' | 'colgroup', id: string): void {
    if (this.host.readOnly) return
    const d = this.data!
    const unit = kind === 'timeline' ? d.timeline.find((u) => u.id === id) : undefined
    const group = kind === 'colgroup' ? d.colGroups.find((g) => g.id === id) : undefined
    const dated = !!(unit ? unitDates(unit) : group ? groupDates(group) : {}).date
    menu.addItem((i) => i.setTitle(dated ? 'Date…' : 'Set date…').setIcon('calendar').onClick(() => this.host.editColumnDate(this.board.id, kind, id)))
  }
}

/** Transpose a grid element's placement in place, for a swapped board (#42). */
function transpose(node: HTMLElement): void {
  const style = node.style as unknown as Record<string, string>
  const axis: Record<string, string | undefined> = {}
  for (const k of AXIS_PROPS) {
    if (style[k]) axis[k] = style[k]
    style[k] = ''
  }
  for (const [k, v] of Object.entries(swapStyle(axis))) if (v) style[k] = v
}

/** A slot's id, to keep its measured height across redraws: a column's or a folded group's. */
function slotKey(slot: { kind: 'col'; unit: { id: string } } | { kind: 'colGroup'; node: { id: string } }): string {
  return slot.kind === 'col' ? slot.unit.id : `group:${slot.node.id}`
}
