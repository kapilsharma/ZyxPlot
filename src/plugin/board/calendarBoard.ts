import { Menu } from 'obsidian'
import type { BoardData } from '@shared/ipc'
import type { Board, CardStatus } from '@shared/types'
import { withCardFilters, withFilters } from '@renderer/components/board/grid-utils'
import type { Calendar } from '../../core/calendars'
import { lifeOf, spanLines } from '../../core/dates'
import { ageAt, calendarLayout, lineCharacter, withCalendarRowsHidden, type CalItem, type CalLine, type CalendarLayout } from '../../core/calendarLayout'
import { DEFAULT_BREAKS, foldLabel, rulerTicks } from '../../core/timeScale'
import { GREGORIAN } from '../../core/dates'
import { parseCardColor } from '../cardColor'
import type { CalendarViewPrefs } from '../settings'
import { el } from '../ui/dom'
import { hideCardHoverTip, showCardHoverTip } from '../ui/hoverTip'
import { distance, midpoint, type Point } from '../views/pinch'
import type { BoardUi } from './boardUi'

/** What the calendar view needs from the board view that hosts it. */
export interface CalendarHost {
  readonly readOnly: boolean
  calendars(): Calendar[]
  statuses(): CardStatus[]
  prefs(boardId: string): CalendarViewPrefs
  savePrefs(boardId: string, prefs: CalendarViewPrefs): void
  saveBoard(board: Board): void
  openNote(boardId: string, noteId: string): void
  editCardDate(boardId: string, noteId: string): void
}

/** Sizes, px. Across the time axis: a row's name, one ruler, one lane. */
const HEAD = { normal: 170, swapped: 44 }
const RULER = { normal: 24, swapped: 84 }
const LANE = { normal: 28, swapped: 150 }
const PAD = 4
/** A row group's header column on a swapped board (its name runs down it). */
const GROUP_SWAPPED = 30
const PPY_MIN = 1e-5
const PPY_MAX = 400

/**
 * A board drawn as a calendar (#60): the same rows and cards as the grid, with
 * time to scale like a Gantt chart. Read-only here; editing is #61.
 *
 * Laid out in "time" and "across" coordinates and placed by `place`: time runs
 * left to right, or top to bottom on a swapped board (#42).
 */
export class CalendarBoard {
  readonly rootEl: HTMLElement
  private scrollEl: HTMLElement
  private trayEl: HTMLElement
  private data: BoardData | null = null
  private swapped = false
  private layout: CalendarLayout | null = null
  private saveTimer: number | null = null
  /** The zoom being used before it is saved (null = fit). */
  private ppy: number | null = null
  private pinch: { dist: number; ppy: number; year: number; at: Point } | null = null
  /** The "Not dated" list shown whole, or folded to one line. */
  private trayOpen = false

  constructor(
    parent: HTMLElement,
    private readonly host: CalendarHost,
    private readonly ui: BoardUi
  ) {
    this.rootEl = parent.createDiv({ cls: 'zyx-cal' })
    this.scrollEl = this.rootEl.createDiv({ cls: 'zyx-cal-scroll' })
    this.trayEl = this.rootEl.createDiv({ cls: 'zyx-cal-tray' })
    this.scrollEl.addEventListener('wheel', (e) => this.onWheel(e), { passive: false })
    this.scrollEl.addEventListener('touchstart', (e) => this.onTouch(e), { passive: true })
    this.scrollEl.addEventListener('touchmove', (e) => this.onTouch(e), { passive: false })
    this.scrollEl.addEventListener('touchend', () => this.endPinch())
  }

  destroy(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer)
    hideCardHoverTip()
  }

  setData(data: BoardData | null, swapped: boolean): void {
    this.data = data
    this.swapped = swapped
    this.ppy = data ? (this.host.prefs(data.board.id).ppy ?? null) : null
    this.render()
  }

  /** Zoom by `factor` around the middle of the window (toolbar), or to fit (null). */
  zoom(factor: number | null): void {
    if (!this.layout?.scale) return
    if (factor === null) {
      this.ppy = null
      this.render()
      this.savePpy()
      return
    }
    const box = this.scrollEl.getBoundingClientRect()
    this.zoomAround(this.layout.scale.ppy * factor, this.swapped ? box.height / 2 : box.width / 2)
  }

  // ── Layout and drawing ───────────────────────────────────────────────────

  private effectiveBoard(): Board {
    const { board, notes, characters } = this.data!
    const statusIds = new Set(this.host.statuses().map((s) => s.id))
    const filtered = withCardFilters(withFilters(board, this.ui.rowFilter, this.ui.colFilter), notes, statusIds, this.ui.statusFilter, this.ui.progressFilter)
    return this.host.prefs(board.id).hideCalendarRows ? withCalendarRowsHidden(filtered, characters) : filtered
  }

  private render(): void {
    this.scrollEl.empty()
    this.trayEl.empty()
    hideCardHoverTip()
    this.rootEl.toggleClass('swapped', this.swapped)
    const data = this.data
    if (!data) return
    const prefs = this.host.prefs(data.board.id)
    const calendars = this.host.calendars()
    const o = this.swapped ? 'swapped' : 'normal'
    const viewLen = (this.swapped ? this.scrollEl.clientHeight : this.scrollEl.clientWidth) || 1000
    this.layout = calendarLayout(data, this.effectiveBoard(), calendars, {
      ppy: this.ppy,
      breaks: prefs.breaks ?? DEFAULT_BREAKS,
      fitWidth: viewLen - HEAD[o] - 24,
      swapped: this.swapped
    })
    const { scale, lines, undated } = this.layout
    this.drawTray(data, undated)
    if (!scale) {
      this.scrollEl.createDiv({ cls: 'zyx-cal-empty muted', text: 'No dated cards on this board yet. Right-click a card → Set date…, then come back here.' })
      return
    }

    const rulers = this.rulerCalendars(prefs, calendars)
    const canvas = this.scrollEl.createDiv({ cls: 'zyx-cal-canvas' })
    const timeLen = scale.width + 24

    // Rulers, stuck to the top (or left) as the board scrolls.
    const band = canvas.createDiv({ cls: 'zyx-cal-rulers' })
    this.size(band, timeLen + HEAD[o], rulers.length * RULER[o])
    const corner = band.createDiv({ cls: 'zyx-cal-head zyx-cal-corner' })
    this.size(corner, HEAD[o], rulers.length * RULER[o])
    rulers.forEach((cal) => corner.createDiv({ cls: 'zyx-cal-ruler-name', text: cal ? cal.short : 'Gregorian', title: cal ? cal.name : 'Gregorian' }))
    const ticksEl = band.createDiv({ cls: 'zyx-cal-track' })
    this.size(ticksEl, timeLen, rulers.length * RULER[o])
    rulers.forEach((cal, i) => {
      for (const tick of rulerTicks(scale, cal, this.swapped ? 40 : 90)) {
        ticksEl.append(this.place(el('div', { cls: 'zyx-cal-tick', text: tick.label }), tick.x, 0, i * RULER[o], RULER[o]))
      }
    })
    for (const p of scale.pieces) {
      if (!p.folded) continue
      ticksEl.append(this.place(el('div', { cls: 'zyx-cal-fold-label', text: foldLabel(p), title: `Empty stretch folded: ${foldLabel(p)}` }), p.x, scale.x(p.to) - p.x, 0, rulers.length * RULER[o]))
    }

    // Calendar rows (periods) pinned under the rulers, then every other row.
    const pinned = lines.filter((l) => l.pinned)
    if (pinned.length) {
      const pinBand = canvas.createDiv({ cls: 'zyx-cal-pinned' })
      pinBand.setCssProps({ '--zyx-cal-pin-offset': `${rulers.length * RULER[o]}px` })
      for (const line of pinned) this.drawLine(pinBand, data, line, timeLen)
    }
    for (const line of lines.filter((l) => !l.pinned)) this.drawLine(canvas, data, line, timeLen)
  }

  /** The rulers to draw: Gregorian (null) and calendars, as picked for the board; all by default. */
  private rulerCalendars(prefs: CalendarViewPrefs, calendars: readonly Calendar[]): (Calendar | null)[] {
    const all: (Calendar | null)[] = [null, ...calendars]
    if (!prefs.rulers) return all
    const picked = all.filter((c) => prefs.rulers!.includes(c ? c.name : GREGORIAN))
    return picked.length ? picked : [null]
  }

  private drawLine(parent: HTMLElement, data: BoardData, line: CalLine, timeLen: number): void {
    const o = this.swapped ? 'swapped' : 'normal'
    const across = line.lanes * LANE[o] + PAD * 2
    const row = parent.createDiv({ cls: ['zyx-cal-line', line.pinned ? 'is-calendar-row' : '', line.line.kind === 'groupHeader' ? 'is-group' : ''].filter(Boolean).join(' ') })
    // A group's header is a thin band; on a swapped board its name runs down it.
    const headerSize = this.swapped ? GROUP_SWAPPED : LANE.normal
    const head = row.createDiv({ cls: 'zyx-cal-head' })
    this.size(head, HEAD[o], line.line.kind === 'groupHeader' ? headerSize : across)
    const track = row.createDiv({ cls: 'zyx-cal-track' })
    this.size(track, timeLen, line.line.kind === 'groupHeader' ? headerSize : across)

    const l = line.line
    if (l.kind === 'row') {
      head.append(el('span', { cls: 'zyx-cal-swatch', style: { '--swatch': l.char.colour } }), el('span', { cls: 'zyx-cal-name', text: l.char.name, title: l.char.name }))
    } else if (l.kind === 'groupHeader' || l.kind === 'groupRow') {
      const collapsed = l.kind === 'groupRow'
      const name = `${l.group}${collapsed ? ` (${l.members.length})` : ''}`
      const narrow = this.swapped && !collapsed
      const toggle = el('button', { cls: 'zyx-cal-group clickable-icon', text: narrow ? '▾' : `${collapsed ? '▸' : '▾'} ${name}`, title: `${collapsed ? 'Expand' : 'Collapse'} ${l.group}` })
      toggle.addEventListener('click', () => this.toggleGroup(l.group))
      head.append(toggle)
      if (narrow) track.createDiv({ cls: 'zyx-cal-group-label', text: name })
    }
    if (l.kind === 'groupHeader') return

    // Folded stretches cross every row; a person's life sits behind their cards.
    const scale = this.layout!.scale!
    for (const p of scale.pieces) if (p.folded) track.append(this.place(el('div', { cls: 'zyx-cal-fold' }), p.x, scale.x(p.to) - p.x, 0, across))
    if (line.life) track.append(this.place(el('div', { cls: 'zyx-cal-life', title: 'Lifespan' }), line.life.t, line.life.len, PAD, across - PAD * 2))
    const person = lineCharacter(l)
    const born = person ? lifeOf(person, this.host.calendars()).born : null
    for (const item of line.items) track.append(this.drawItem(data, item, born))
  }

  private drawItem(data: BoardData, item: CalItem, born: number | null): HTMLElement {
    const o = this.swapped ? 'swapped' : 'normal'
    const color = parseCardColor(item.noteColor)
    const node = el('div', {
      cls: [
        'zyx-cal-item',
        item.point ? 'is-point' : 'is-bar',
        item.span.approx && 'is-approx',
        color?.kind === 'named' && `zyx-tint zyx-color-${color.name}`
      ],
      style: { '--cal-colour': item.colour, ...(color?.kind === 'hex' ? { '--card-bg': color.hex } : {}) },
      attr: { 'data-card': item.cardId }
    })
    const len = item.point ? 14 : Math.max(4, item.len)
    this.place(node, item.point ? item.t - 7 : item.t, len, PAD + item.lane * LANE[o], LANE[o] - 4)
    node.createSpan({ cls: 'zyx-cal-title', text: item.title })
    const lines = spanLines(item.span, this.host.calendars()).map((s) => `${s.name}: ${s.text}`)
    const age = ageAt(born, item.span.start)
    const tip = [item.title, ...lines, ...(age !== null && age >= 0 ? [`Age then: ${age}`] : [])].join('\n')
    node.addEventListener('mouseenter', () => showCardHoverTip(node, tip))
    node.addEventListener('mouseleave', hideCardHoverTip)
    node.addEventListener('pointerdown', hideCardHoverTip)
    node.addEventListener('click', (e) => {
      e.stopPropagation()
      this.host.openNote(data.board.id, item.noteId)
    })
    node.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.openMenu(e, data.board.id, item.noteId)
    })
    return node
  }

  private openMenu(e: MouseEvent, boardId: string, noteId: string): void {
    hideCardHoverTip()
    const m = new Menu()
    m.addItem((i) => i.setTitle('Open note').setIcon('file-text').onClick(() => this.host.openNote(boardId, noteId)))
    if (!this.host.readOnly) m.addItem((i) => i.setTitle('Date…').setIcon('calendar').onClick(() => this.host.editCardDate(boardId, noteId)))
    m.showAtMouseEvent(e)
  }

  /** Cards with no readable date: listed under the calendar, so nothing goes missing. */
  private drawTray(data: BoardData, undated: CalendarLayout['undated']): void {
    this.trayEl.toggleClass('zyx-hidden', undated.length === 0)
    if (!undated.length) return
    // One line until opened: a board can hold many cards without dates.
    this.trayEl.toggleClass('is-open', this.trayOpen)
    const toggle = this.trayEl.createEl('button', { cls: 'zyx-cal-tray-toggle clickable-icon', text: this.trayOpen ? '▾' : '▸', attr: { 'aria-label': this.trayOpen ? 'Fold the list' : 'Show them all' } })
    toggle.addEventListener('click', () => {
      this.trayOpen = !this.trayOpen
      this.render()
    })
    this.trayEl.createSpan({ cls: 'zyx-cal-tray-label', text: `Not dated (${undated.length})` })
    for (const u of undated) {
      const chip = this.trayEl.createEl('button', { cls: 'zyx-cal-chip', text: u.title, attr: { 'data-card': u.cardId } })
      chip.addEventListener('click', () => this.host.openNote(data.board.id, u.noteId))
      chip.addEventListener('contextmenu', (e) => {
        e.preventDefault()
        this.openMenu(e, data.board.id, u.noteId)
      })
    }
  }

  private toggleGroup(group: string): void {
    if (!this.data || this.host.readOnly) return
    const b = this.data.board
    const collapsed = b.collapsedRowGroups.includes(group)
    this.host.saveBoard({ ...b, collapsedRowGroups: collapsed ? b.collapsedRowGroups.filter((g) => g !== group) : [...b.collapsedRowGroups, group] })
  }

  /** Put `node` at `t` (length `len`) along time and `a` (size `size`) across. */
  private place(node: HTMLElement, t: number, len: number, a: number, size: number): HTMLElement {
    node.setCssStyles(
      this.swapped
        ? { top: `${t}px`, height: `${len}px`, left: `${a}px`, width: `${size}px` }
        : { left: `${t}px`, width: `${len}px`, top: `${a}px`, height: `${size}px` }
    )
    return node
  }

  /** Size a block: `time` along the time axis, `across` across it. */
  private size(node: HTMLElement, time: number, across: number): void {
    node.setCssStyles(this.swapped ? { height: `${time}px`, width: `${across}px` } : { width: `${time}px`, height: `${across}px` })
  }

  // ── Zoom ─────────────────────────────────────────────────────────────────

  /** Ctrl/Cmd + scroll zooms around the pointer, as on the grid. */
  private onWheel(e: WheelEvent): void {
    if (!(e.ctrlKey || e.metaKey) || !this.layout?.scale) return
    e.preventDefault()
    const box = this.scrollEl.getBoundingClientRect()
    const at = this.swapped ? e.clientY - box.top : e.clientX - box.left
    this.zoomAround(this.layout.scale.ppy * (e.deltaY < 0 ? 1.25 : 0.8), at)
  }

  /** Two fingers zoom on a touch screen (#47), around the point between them. */
  private onTouch(e: TouchEvent): void {
    if (e.touches.length !== 2 || !this.layout?.scale) return
    const a = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    const b = { x: e.touches[1].clientX, y: e.touches[1].clientY }
    const box = this.scrollEl.getBoundingClientRect()
    const mid = midpoint(a, b)
    const at = { x: mid.x - box.left, y: mid.y - box.top }
    const offset = this.swapped ? at.y : at.x
    if (!this.pinch) {
      this.pinch = { dist: distance(a, b), ppy: this.layout.scale.ppy, year: this.yearAtView(offset), at }
      return
    }
    e.preventDefault()
    const ratio = this.pinch.dist > 0 ? distance(a, b) / this.pinch.dist : 1
    this.zoomTo(this.pinch.ppy * ratio, this.pinch.year, offset)
  }

  private endPinch(): void {
    if (!this.pinch) return
    this.pinch = null
    this.savePpy()
  }

  /** The year under a point `offset` px into the window, along time. */
  private yearAtView(offset: number): number {
    const o = this.swapped ? 'swapped' : 'normal'
    const scroll = this.swapped ? this.scrollEl.scrollTop : this.scrollEl.scrollLeft
    return this.layout!.scale!.yearAt(scroll + offset - HEAD[o])
  }

  private zoomAround(ppy: number, offset: number): void {
    this.zoomTo(ppy, this.yearAtView(offset), offset)
    this.savePpy()
  }

  /** Redraw at `ppy`, scrolled so `year` stays `offset` px into the window. */
  private zoomTo(ppy: number, year: number, offset: number): void {
    const o = this.swapped ? 'swapped' : 'normal'
    this.ppy = Math.max(PPY_MIN, Math.min(PPY_MAX, ppy))
    this.render()
    const x = this.layout?.scale ? this.layout.scale.x(year) + HEAD[o] - offset : 0
    if (this.swapped) this.scrollEl.scrollTop = Math.max(0, x)
    else this.scrollEl.scrollLeft = Math.max(0, x)
  }

  /** Remember the zoom for the board, once it settles. */
  private savePpy(): void {
    if (!this.data) return
    const boardId = this.data.board.id
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null
      const prefs = { ...this.host.prefs(boardId) }
      if (this.ppy === null) delete prefs.ppy
      else prefs.ppy = this.ppy
      this.host.savePrefs(boardId, prefs)
    }, 300)
  }
}
