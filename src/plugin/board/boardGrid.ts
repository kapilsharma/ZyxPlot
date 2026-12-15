import { Menu } from 'obsidian'
import type { Board, Card, Character } from '@shared/types'
import { ROW_HEADER_W_DEFAULT, ROW_HEADER_W_MAX_FRACTION, ROW_HEADER_W_MIN } from '@shared/types'
import type { BoardData, NewCardInput } from '@shared/ipc'
import type { AppSettings } from '@shared/config'
import type { CardStatus } from '@shared/types'
import { findCardStatus } from '@shared/cardStatus'
import { cardImageActions, cardMenuGroups, type CardMenuGroup, type CardMenuPatch } from '@shared/cardMenu'
import { MANUSCRIPT_ROW_ID, cellKey, isManuscriptCard } from '@shared/manuscript'
import {
  buildBoardLayout,
  columnWindow,
  imageCardHeight,
  markerKey,
  noteForCard,
  orderedColumnIds,
  removeBoardMember,
  reorderRowBlocks,
  reorderRowMember,
  rowWindow,
  withCardFilters,
  withFilters,
  type BoardLayout,
  type PlacedCard,
  type PlacedManuscriptCell,
  type RowLine
} from '@renderer/components/board/grid-utils'
import { el, rafThrottle } from '../ui/dom'
import { hideCardHoverTip, showCardHoverTip } from '../ui/hoverTip'
import type { BoardUi } from './boardUi'
import type { LinkTarget } from '../deepLink'
import { addLinkItems, type CopyHow } from '../ui/linkMenu'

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
  manuscriptLevel(): number | null
  saveBoard(board: Board): void
  createCard(input: NewCardInput): Promise<void>
  updateCard(boardId: string, card: Card): void
  deleteCard(boardId: string, cardId: string): void
  openNote(boardId: string, noteId: string): void
  /** Save a change to a card's note, from the card menu (StoryLine #234). */
  saveNote(boardId: string, noteId: string, patch: CardMenuPatch): Promise<void>
  /** Open the image chooser for a card's note, from the card menu (StoryLine #235). */
  chooseImage(boardId: string, noteId: string, current: string | undefined): void
  /** Ask for and save a card's hover text, from the card menu (#13). */
  editHoverText(boardId: string, noteId: string, current: string | undefined): void
  /** Open a character / column / column-group note. */
  openEntityNote(boardId: string, kind: 'character' | 'timeline' | 'colgroup', id: string): void
  /** Copy a link to a card, column, column group or character (#37). */
  copyLink(boardId: string, target: LinkTarget, how: CopyHow): void
  /** A URL for a board asset (`assets/<file>`). */
  resolveAsset(boardId: string, src: string): string
  askText(opts: { title: string; placeholder?: string; value?: string; cta?: string }): Promise<string | null>
  confirm(opts: { title: string; message: string; cta?: string; danger?: boolean }): Promise<boolean>
}

type Win = { first: number; last: number }

/** Something on the board a link points at (#36). */
export type GridTarget = { kind: 'card'; id: string } | { kind: 'column'; id: string } | { kind: 'colgroup'; id: string }

/** How long a card or column a link went to stays outlined. */
const TARGET_MS = 3000

interface Preview {
  cardId: string
  colStart: string
  colEnd: string
}

const lineRowId = (line: RowLine): string | null =>
  line.kind === 'row' ? line.char.id : line.kind === 'manuscript' ? MANUSCRIPT_ROW_ID : null

export class BoardGrid {
  readonly scrollEl: HTMLElement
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
  private scrollRaf: number | null = null
  private rowHeights = new Map<string, number>()
  private resizeObserver: ResizeObserver
  private pendingManuscript: string | null = null
  /** A link's target, outlined until the timer clears it (#36). */
  private target: GridTarget | null = null
  private targetTimer: number | null = null
  /** A target still to be scrolled to, once the grid has a size. */
  private pendingScroll: GridTarget | null = null

  constructor(
    parent: HTMLElement,
    private readonly host: GridHost,
    private readonly ui: BoardUi
  ) {
    this.scrollEl = parent.createDiv({ cls: 'board-scroll' })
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
    return this.headerDrag ?? this.board.rowHeaderWidth ?? ROW_HEADER_W_DEFAULT
  }
  private get colW(): number {
    return BASE_COL_W * this.zoom
  }
  private get rowH(): number {
    return COMPACT_ROW_H * this.zoom
  }
  private get cardH(): number {
    return Math.round(this.rowH - 16)
  }
  private get cardFont(): number {
    return (this.host.settings().cardFontSize ?? 13) * this.zoom
  }
  private get imageCardH(): number {
    const s = this.host.settings()
    return Math.max(this.cardH, imageCardHeight(s.cardImageMaxHeight, this.zoom, s.cardImageTitle, this.cardFont))
  }
  private slotHOf(lineIndex: number): number {
    return this.layout!.imageLines.has(lineIndex) ? this.imageCardH : this.cardH
  }
  private rowHOf(lineIndex: number): number {
    return this.layout!.imageLines.has(lineIndex) ? this.imageCardH + 16 : this.rowH
  }

  // ── Layout ───────────────────────────────────────────────────────────────

  private effectiveBoard(): Board {
    const { board, notes } = this.data!
    const statusIds = new Set(this.host.statuses().map((s) => s.id))
    const filtered = withCardFilters(
      withFilters(board, this.ui.rowFilter, this.ui.colFilter),
      notes,
      statusIds,
      this.ui.statusFilter,
      this.ui.progressFilter
    )
    const p = this.preview
    if (!p) return filtered
    return {
      ...filtered,
      cards: filtered.cards.map((c) => (c.id === p.cardId ? { ...c, colStart: p.colStart, colEnd: p.colEnd } : c))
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
      this.host.manuscriptLevel(),
      this.preview,
      this.ui.rowFilter,
      this.ui.colFilter,
      this.ui.statusFilter,
      this.ui.progressFilter,
      this.host.statuses().map((s) => s.id).join('\n')
    ]
    if (this.layout && key.every((k, i) => k === this.layoutKey[i])) return this.layout
    this.layoutKey = key
    this.layout = buildBoardLayout(
      this.effectiveBoard(),
      d.characters,
      d.timeline,
      d.notes,
      d.colGroups ?? [],
      this.host.manuscriptLevel()
    )
    return this.layout
  }

  /** Lines that grow: an expanded card, or an expanded name. */
  private expandedLines(): Set<number> {
    const s = new Set<number>()
    for (const pc of this.layout!.fullCards) if (this.ui.isExpanded(pc.card.id)) s.add(pc.lineIndex)
    return s
  }

  private computeLineTops(expandedLines: Set<number>): number[] {
    const { rows, cols, stackDepth } = this.layout!
    const tops = new Array<number>(rows.lines.length + 1)
    tops[0] = cols.depth * GROUP_H + COLHEAD_H
    for (let i = 0; i < rows.lines.length; i++) {
      const line = rows.lines[i]
      const id = lineRowId(line)
      let h: number
      if (line.kind === 'groupHeader') h = GROUPHEAD_LINE_H * this.zoom
      else if (id && (expandedLines.has(line.index) || this.ui.isRowExpanded(id)))
        h = this.rowHeights.get(id) ?? this.rowHOf(line.index)
      else {
        const depth = id ? (stackDepth.get(line.index) ?? 1) : 1
        h = depth > 1 ? depth * this.slotHOf(line.index) + (depth + 1) * STACK_GAP : this.rowHOf(line.index)
      }
      tops[i + 1] = tops[i] + h
    }
    return tops
  }

  private computeWindows(): { col: Win | null; row: Win | null } {
    const el = this.scrollEl
    if (!this.layout || !el.clientWidth) return { col: null, row: null }
    const col = columnWindow(el.scrollLeft, el.clientWidth, this.headerW, this.colW, this.layout.cols.slots.length, OVERSCAN_COLS)
    const row = rowWindow(el.scrollTop, el.clientHeight, this.lineTops, OVERSCAN_ROWS)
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

    if (cols.slots.length === 0 || rows.lines.length === 0) {
      scroll.empty()
      this.gridEl = null
      scroll.createEl('p', {
        cls: 'muted placeholder',
        text: 'Add at least one column (timeline unit) and one row (character) to start plotting.'
      })
      return
    }

    const expandedLines = this.expandedLines()
    this.lineTops = this.computeLineTops(expandedLines)
    const win = this.computeWindows()
    this.colWin = win.col
    this.rowWin = win.row
    const colWin = this.colWin
    const inWindow = (a: number, b: number): boolean => !colWin || (a <= colWin.last && b >= colWin.first)
    const visibleSlots = colWin ? cols.slots.slice(colWin.first, colWin.last + 1) : cols.slots
    const visibleLines = this.rowWin ? rows.lines.slice(this.rowWin.first, this.rowWin.last + 1) : rows.lines

    const zoom = this.zoom
    const headerRows = cols.depth + 1
    const colHeadRow = headerRows
    const dataRowBase = colHeadRow + 1
    const settings = this.host.settings()
    const revising = this.ui.revising

    const rowTracks = rows.lines
      .map((line) => {
        if (line.kind === 'groupHeader') return `${GROUPHEAD_LINE_H * zoom}px`
        const id = lineRowId(line)
        if (id && (expandedLines.has(line.index) || this.ui.isRowExpanded(id)))
          return `minmax(${this.rowHOf(line.index)}px, auto)`
        const depth = id ? (stackDepth.get(line.index) ?? 1) : 1
        if (depth > 1) return `${depth * this.slotHOf(line.index) + (depth + 1) * STACK_GAP}px`
        return `${this.rowHOf(line.index)}px`
      })
      .join(' ')

    const grid = el('div', {
      cls: 'board-grid',
      style: {
        gridTemplateColumns: `${this.headerW}px repeat(${cols.slots.length}, ${this.colW}px)`,
        gridTemplateRows: `${`${GROUP_H}px `.repeat(cols.depth)}${COLHEAD_H}px ${rowTracks}`,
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
    const rail = el('div', {
      cls: 'header-resize-rail',
      style: { gridColumn: '1', gridRow: `1 / ${dataRowBase + rows.lines.length}` }
    })
    rail.append(
      el('span', {
        cls: 'header-resize',
        title: 'Drag to resize the row headers · double-click to reset',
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
          cls: [`col-group-head depth-${Math.min(depth, 2)}`, this.isTarget('colgroup', h.node.id) && 'zyx-link-target'],
          style: {
            gridColumn: `${h.startIndex + 2} / ${h.startIndex + 2 + h.span}`,
            gridRow: String(depth + 1),
            top: `${depth * GROUP_H}px`
          },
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
          cls: ['col-head', this.isTarget('column', unit.id) && 'zyx-link-target'],
          style: { gridColumn: String(slot.index + 2), gridRow: String(colHeadRow), top: `${cols.depth * GROUP_H}px` },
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
            cls: ['col-head collapsed', this.isTarget('colgroup', slot.node.id) && 'zyx-link-target'],
            style: { gridColumn: String(slot.index + 2), gridRow: String(colHeadRow), top: `${cols.depth * GROUP_H}px` },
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
              cls: 'row-head collapsed draggable',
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

      if (line.kind === 'manuscript') {
        if (!manuscript) continue
        grid.append(
          el(
            'div',
            {
              cls: 'row-head manuscript-head',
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
              title: writable ? `Start writing ${c.label}` : undefined
            })
          )
        }
        grid.append(...lineCards(line.index, gridRow), ...lineLoneCards(line.index, gridRow))
        continue
      }

      // character row
      const char = line.char
      grid.append(this.renderRowHead(char, line, gridRow))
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

    if (this.gridEl) this.gridEl.replaceWith(grid)
    else {
      scroll.empty()
      scroll.append(grid)
    }
    this.gridEl = grid
    this.measureExpandedRows(expandedLines)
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

  /** Where a target sits in the grid's own coordinates (rows: line indexes). */
  private box(target: GridTarget): { x: number; w: number; line: number | null; lines: number } | null {
    const layout = this.layout
    if (!layout) return null
    const { cols } = layout
    const span = (start: number, end: number): { x: number; w: number } => ({ x: this.headerW + start * this.colW, w: (end - start + 1) * this.colW })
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
    const seenW = el.clientWidth - this.headerW
    el.scrollLeft = Math.max(0, b.x - this.headerW - Math.max(0, (seenW - b.w) / 2))
    if (b.line !== null) {
      const top = this.lineTops[b.line]
      const h = this.lineTops[b.line + b.lines] - top
      const headH = this.lineTops[0]
      const seenH = el.clientHeight - headH
      el.scrollTop = Math.max(0, top - headH - Math.max(0, (seenH - h) / 2))
    }
  }

  /** Measure the auto-height rows on screen and feed their heights back (#157). */
  private measureExpandedRows(expandedLines: Set<number>): void {
    if (!this.gridEl || !this.layout) return
    let changed = false
    this.gridEl.querySelectorAll<HTMLElement>('.row-head[data-rowid]').forEach((head) => {
      const id = head.dataset.rowid
      if (!id) return
      const line = this.layout!.rows.lines.find((l) => lineRowId(l) === id)
      if (!line || !(expandedLines.has(line.index) || this.ui.isRowExpanded(id))) return
      const h = head.getBoundingClientRect().height
      if (h > 0 && Math.abs((this.rowHeights.get(id) ?? -1) - h) > 0.5) {
        this.rowHeights.set(id, h)
        changed = true
      }
    })
    if (changed) window.requestAnimationFrame(() => this.render())
  }

  private renderRowHead(char: Character, line: Extract<RowLine, { kind: 'row' }>, gridRow: number): HTMLElement {
    const expanded = this.ui.isRowExpanded(char.id)
    const revising = this.ui.revising
    const head = el('div', {
      cls: ['row-head draggable', expanded && 'expanded'],
      attr: { 'data-rowid': char.id, draggable: !this.host.readOnly ? 'true' : undefined },
      style: { gridColumn: '1', gridRow: String(gridRow) },
      title: 'Drag to reorder · right-click for row options',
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
    if (!expanded) expand.setCssStyles({ display: 'none' })
    head.append(expand)
    // Offer expanding only when the name is actually clipped (measured after layout).
    if (!expanded) {
      window.requestAnimationFrame(() => {
        if (nameText.isConnected && nameText.scrollHeight > nameText.clientHeight + 1) expand.setCssStyles({ display: '' })
      })
    }
    return head
  }

  private renderCard(pc: PlacedCard, gridRow: number, lineDepth: number, readOnly: boolean): HTMLElement {
    const card = pc.card
    const note = pc.note
    const masked = this.ui.revising && !this.ui.isRevealed(card.id)
    const status = findCardStatus(this.host.statuses(), note?.status)
    const image = note?.image ? this.host.resolveAsset(this.board.id, note.image) : undefined
    const imageTitle = this.host.settings().cardImageTitle
    const fixed = isManuscriptCard(card)
    const movable = !readOnly && !fixed && !this.host.readOnly
    const pictured = !!image && !masked
    const isExp = !readOnly && this.ui.isExpanded(card.id)
    const hoverText = masked ? undefined : note?.hover
    const progress = masked ? undefined : note?.progress
    const title = note?.title ?? '(missing note)'
    const hasBody = !!note?.hasBody
    const hasLinks = !!note?.related && note.related.length > 0
    const cardH = image ? this.imageCardH : this.cardH
    const slotH = this.slotHOf(pc.lineIndex)

    const titleContent = (): (Node | string)[] => {
      if (masked) return [el('span', { cls: 'card-masked', text: '• • •', attr: { 'aria-label': 'Hidden — click to reveal' } })]
      const parts: (Node | string)[] = []
      if (status?.icon) parts.push(el('span', { cls: 'card-status-icon', text: `${status.icon} `, title: status.label }))
      if (hasBody) parts.push(el('span', { cls: 'card-note-icon', text: '📝 ', title: 'Has note details' }))
      if (!(pictured && imageTitle === 'none')) parts.push(title)
      if (hasLinks) parts.push(el('span', { cls: 'link-icon', text: ' 🔗' }))
      return parts
    }

    const style: Record<string, string | undefined> = {
      gridColumn: `${pc.startSlot + 2} / ${pc.endSlot + 3}`,
      gridRow: String(gridRow),
      height: isExp ? 'auto' : `${cardH}px`,
      '--card-border': pc.colour
    }
    if (progress !== undefined) style['--pct'] = `${progress}%`
    // Whole title lines that fit the fixed card height (border 2+2, padding 6.4+6.4),
    // so the title ends with an ellipsis instead of a half-cut line.
    if (!isExp && !pictured) style['--card-lines'] = String(cardTitleLines(cardH, this.cardFont))
    if (lineDepth > 1) {
      style.alignSelf = 'start'
      style.marginTop = `${STACK_GAP + pc.stackIndex * (slotH + STACK_GAP)}px`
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
        this.isTarget('card', card.id) && 'zyx-link-target'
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

    if (movable) node.append(el('span', { cls: 'resize-handle left', on: { pointerdown: (e) => this.beginResize(e, card, 'start') } }))
    if (pictured) {
      const body = el('div', { cls: `card-image-body title-${imageTitle}` })
      body.append(el('img', { cls: 'card-image', attr: { src: image, alt: '', loading: 'lazy', draggable: 'false' } }))
      if (imageTitle !== 'none') body.append(el('div', { cls: 'card-title' }, titleContent()))
      if (imageTitle === 'none' && (!!status?.icon || hasBody || hasLinks)) body.append(el('div', { cls: 'card-image-badges' }, titleContent()))
      node.append(body)
    } else {
      node.append(el('div', { cls: 'card-content' }, [el('div', { cls: 'card-title' }, titleContent())]))
    }
    if (hoverText) node.append(el('span', { cls: 'card-hover-icon', text: 'ℹ️', attr: { 'aria-label': 'Has hover text' } }))
    const expandable = (note?.title?.length ?? 0) > 36
    if (expandable && !readOnly && !(pictured && imageTitle === 'none')) {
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
    if (movable) node.append(el('span', { cls: 'resize-handle right', on: { pointerdown: (e) => this.beginResize(e, card, 'end') } }))
    return node
  }

  // ── Actions ──────────────────────────────────────────────────────────────

  private save(next: Board): void {
    if (this.host.readOnly) return
    this.host.saveBoard(next)
  }

  private toggleColGroup(id: string): void {
    const b = this.board
    const set = b.collapsedColGroups.includes(id) ? b.collapsedColGroups.filter((g) => g !== id) : [...b.collapsedColGroups, id]
    this.save({ ...b, collapsedColGroups: set })
  }
  private toggleRowGroup(group: string): void {
    const b = this.board
    const set = b.collapsedRowGroups.includes(group)
      ? b.collapsedRowGroups.filter((g) => g !== group)
      : [...b.collapsedRowGroups, group]
    this.save({ ...b, collapsedRowGroups: set })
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
      if (this.host.readOnly) return
      this.host.saveBoard({ ...this.board, zoom: next })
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
    const a = fullOrder.indexOf(card.colStart)
    const b = fullOrder.indexOf(card.colEnd)
    const width = Math.abs(b - a)
    const startPos = fullOrder.indexOf(hit.col)
    const endPos = Math.min(fullOrder.length - 1, startPos + width)
    this.host.updateCard(this.board.id, { ...card, rowId: hit.row, colStart: hit.col, colEnd: fullOrder[endPos] })
  }

  private beginResize(e: PointerEvent, card: Card, edge: 'start' | 'end'): void {
    e.preventDefault()
    e.stopPropagation()
    const grid = this.scrollEl
    const layout = this.layout!
    const unitIdBySlot = layout.cols.slots.map((s) => (s.kind === 'col' ? s.unit.id : null))
    const fullOrder = orderedColumnIds(this.data!.timeline, this.data!.colGroups)
    const slotAtX = (clientX: number): number => {
      const rect = grid.getBoundingClientRect()
      const x = clientX - rect.left + grid.scrollLeft - this.headerW
      return Math.min(layout.cols.slots.length - 1, Math.max(0, Math.floor(x / this.colW)))
    }
    const move = rafThrottle((ev: PointerEvent) => {
      const unitId = unitIdBySlot[slotAtX(ev.clientX)]
      if (!unitId) return
      this.preview =
        edge === 'end'
          ? { cardId: card.id, colStart: card.colStart, colEnd: unitId }
          : { cardId: card.id, colStart: unitId, colEnd: card.colEnd }
      this.render()
    })
    const onUp = (): void => {
      move.flush()
      window.removeEventListener('pointermove', move.run)
      window.removeEventListener('pointerup', onUp)
      const p = this.preview
      this.preview = null
      if (p && p.cardId === card.id) {
        const a = fullOrder.indexOf(p.colStart)
        const b = fullOrder.indexOf(p.colEnd)
        this.host.updateCard(this.board.id, { ...card, colStart: fullOrder[Math.min(a, b)], colEnd: fullOrder[Math.max(a, b)] })
      } else {
        this.render()
      }
    }
    window.addEventListener('pointermove', move.run)
    window.addEventListener('pointerup', onUp)
  }

  private beginHeaderResize(e: PointerEvent): void {
    e.preventDefault()
    e.stopPropagation()
    if (this.host.readOnly) return
    const startX = e.clientX
    const startW = this.board.rowHeaderWidth ?? ROW_HEADER_W_DEFAULT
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
      if (w != null && w !== startW) this.save({ ...this.board, rowHeaderWidth: w })
      else this.render()
    }
    window.addEventListener('pointermove', move.run)
    window.addEventListener('pointerup', onUp)
  }

  private resetHeaderWidth(): void {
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
          .onClick(async () => {
            const ok = await this.host.confirm({
              title: 'Delete card',
              message: 'Delete this card? The note file is kept.',
              cta: 'Delete',
              danger: true
            })
            if (ok) this.host.deleteCard(this.board.id, card.id)
          })
      )
    }
    menu.showAtMouseEvent(e)
  }

  /** "Copy path" and friends (#37), after a separator. */
  private addLinkItems(menu: Menu, target: LinkTarget): void {
    menu.addSeparator()
    addLinkItems(menu, (how) => this.host.copyLink(this.board.id, target, how))
  }

  private openColGroupMenu(e: MouseEvent, groupId: string): void {
    const menu = new Menu()
    menu.addItem((i) => i.setTitle('Open note').setIcon('file-text').onClick(() => this.host.openEntityNote(this.board.id, 'colgroup', groupId)))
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
    menu.addItem((i) => i.setTitle('Hide row').setIcon('eye-off').onClick(() => this.save({ ...this.board, hiddenRows: [...this.board.hiddenRows, char.id] })))
    menu.addItem((i) =>
      i
        .setTitle('Remove from this board')
        .setIcon('user-minus')
        .setWarning(true)
        .onClick(async () => {
          const hasCards = this.board.cards.some((c) => c.rowId === char.id)
          const ok =
            !hasCards ||
            (await this.host.confirm({
              title: 'Remove from this board',
              message: `Take ${char.name} off this board? They stay in the project and on the family tree, but their cards on this board are removed.`,
              cta: 'Remove',
              danger: true
            }))
          if (ok) this.save(removeBoardMember(this.board, this.data!.characters, char.id))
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
    this.addLinkItems(menu, { kind: 'column', id: unitId })
    menu.showAtMouseEvent(e)
  }
}
