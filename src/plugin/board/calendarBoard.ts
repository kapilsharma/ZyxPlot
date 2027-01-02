import { Menu } from 'obsidian'
import { phoneHeadWidth } from './boardGrid'
import { measureTextScale, type TextScale } from '../textScale'
import type { BoardData } from '@shared/ipc'
import type { Board, CardStatus, Place } from '@shared/types'
import { cardPlaceBadge, placesOf } from '@shared/places'
import { withCardFilters, withFilters, withPlaceFilter } from '@renderer/components/board/grid-utils'
import type { Calendar } from '../../core/calendars'
import { GREGORIAN, draggedSpan, fromOf, lifeOf, pointNear, preciseDrag, spanEndExcl, spanLines, spanPatch, toOf, type DatePoint, type DragMode } from '../../core/dates'
import { ageAt, calendarLayout, lineCharacter, withCalendarRowsHidden, type CalItem, type CalLine, type CalendarLayout } from '../../core/calendarLayout'
import { DEFAULT_BREAKS, fineUnit, foldLabel, rulerTicks, snapStep, snapYear } from '../../core/timeScale'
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
  /** The project's places (#115), for the hover tip. */
  places(): Place[]
  prefs(boardId: string): CalendarViewPrefs
  savePrefs(boardId: string, prefs: CalendarViewPrefs): void
  saveBoard(board: Board): void
  openNote(boardId: string, noteId: string): void
  editCardDate(boardId: string, noteId: string): void
  /** Save a card's dates after a drag (#61), with the date warnings of #59. */
  saveDates(boardId: string, noteId: string, patch: { date: string; end: string | undefined }): Promise<void>
  /**
   * Make a card dated `year` in row `rowId` (#61): asks for its title and column.
   * `point` is the month or day clicked, on a board zoomed in that far (#105).
   */
  createDatedCard(boardId: string, rowId: string, year: number, point?: DatePoint): void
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
/** A day about 40 px wide, for boards with month or day dates (#105). */
const PPY_MAX_FINE = 15000

/**
 * A board drawn as a calendar (#60): the same rows and cards as the grid, with
 * time to scale like a Gantt chart. Read-only here; editing is #61.
 *
 * Laid out in "time" and "across" coordinates and placed by `place`: time runs
 * left to right, or top to bottom on a swapped board (#42).
 */
export class CalendarBoard {
  readonly rootEl: HTMLElement
  /** How much the device enlarges text (#194). */
  private readonly text: TextScale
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
  /** True for the click that ends a drag (#61), so it doesn't open a note or make a card. */
  private justDragged = false

  constructor(
    parent: HTMLElement,
    private readonly host: CalendarHost,
    private readonly ui: BoardUi
  ) {
    this.rootEl = parent.createDiv({ cls: 'zyx-cal' })
    this.text = measureTextScale(parent)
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
    const byStatus = withCardFilters(withFilters(board, this.ui.rowFilter, this.ui.colFilter), notes, statusIds, this.ui.statusFilter, this.ui.progressFilter)
    const filtered = withPlaceFilter(byStatus, notes, this.host.places(), this.ui.placeFilter)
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
      fitWidth: viewLen - this.head(o) - 24,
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
    this.size(band, timeLen + this.head(o), rulers.length * this.ruler)
    const corner = band.createDiv({ cls: 'zyx-cal-head zyx-cal-corner' })
    this.size(corner, this.head(o), rulers.length * this.ruler)
    rulers.forEach((cal) => corner.createDiv({ cls: 'zyx-cal-ruler-name', text: cal ? cal.short : 'Gregorian', title: cal ? cal.name : 'Gregorian' }))
    const ticksEl = band.createDiv({ cls: 'zyx-cal-track' })
    this.size(ticksEl, timeLen, rulers.length * this.ruler)
    rulers.forEach((cal, i) => {
      for (const tick of rulerTicks(scale, cal, (this.swapped ? 40 : 90) * this.text.high)) {
        ticksEl.append(this.place(el('div', { cls: 'zyx-cal-tick', text: tick.label }), tick.x, 0, i * this.ruler, this.ruler))
      }
    })
    for (const p of scale.pieces) {
      if (!p.folded) continue
      ticksEl.append(this.place(el('div', { cls: 'zyx-cal-fold-label', text: foldLabel(p), title: `Empty stretch folded: ${foldLabel(p)}` }), p.x, scale.x(p.to) - p.x, 0, rulers.length * this.ruler))
    }

    // Calendar rows (periods) pinned under the rulers, then every other row.
    const pinned = lines.filter((l) => l.pinned)
    if (pinned.length) {
      const pinBand = canvas.createDiv({ cls: 'zyx-cal-pinned' })
      pinBand.setCssProps({ '--zyx-cal-pin-offset': `${rulers.length * this.ruler}px` })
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
    const across = line.lanes * this.lane + PAD * 2
    const row = parent.createDiv({ cls: ['zyx-cal-line', line.pinned ? 'is-calendar-row' : '', line.line.kind === 'groupHeader' ? 'is-group' : ''].filter(Boolean).join(' ') })
    // A group's header is a thin band; on a swapped board its name runs down it.
    const headerSize = this.swapped ? GROUP_SWAPPED * this.text.high : this.lane
    const head = row.createDiv({ cls: 'zyx-cal-head' })
    this.size(head, this.head(o), line.line.kind === 'groupHeader' ? headerSize : across)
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

    // #61: a click on an empty spot of a row makes a card dated there.
    if (l.kind === 'row' && !this.host.readOnly) {
      track.addClass('is-editable')
      track.addEventListener('click', (e) => {
        if (this.justDragged || (e.target as HTMLElement).closest('.zyx-cal-item')) return
        const box = track.getBoundingClientRect()
        const at = this.swapped ? e.clientY - box.top : e.clientX - box.left
        // #105: to the day or month the zoom shows clearly, on a board with such dates.
        const unit = fineUnit(scale)
        const point = unit ? pointNear(scale.yearAt(at), unit) : null
        if (point) this.host.createDatedCard(data.board.id, l.char.id, point.year, point)
        else this.host.createDatedCard(data.board.id, l.char.id, snapYear(scale.yearAt(at), snapStep(scale.ppy)))
      })
    }
  }

  private drawItem(data: BoardData, item: CalItem, born: DatePoint | null): HTMLElement {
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
    this.place(node, item.point ? item.t - 7 : item.t, len, PAD + item.lane * this.lane, this.lane - 4)
    node.createSpan({ cls: 'zyx-cal-title', text: item.title })
    const lines = spanLines(item.span, this.host.calendars()).map((s) => `${s.name}: ${s.text}`)
    const age = ageAt(born, fromOf(item.span))
    const place = cardPlaceBadge(placesOf(data.notes.find((n) => n.id === item.noteId), this.host.places()))
    const tip = [item.title, ...(place ? [place.tip] : []), ...lines, ...(age !== null && age >= 0 ? [`Age then: ${age}`] : [])].join('\n')
    node.addEventListener('mouseenter', () => showCardHoverTip(node, tip))
    node.addEventListener('mouseleave', hideCardHoverTip)
    node.addEventListener('pointerdown', hideCardHoverTip)
    // #61: drag to move; a bar's ends resize it. Not with a finger: there the
    // board scrolls, and the long-press menu's Date… sets the date.
    if (!this.host.readOnly) {
      if (!item.point) {
        for (const edge of ['start', 'end'] as const) {
          const handle = node.createSpan({ cls: `zyx-cal-handle ${edge}`, attr: { 'aria-label': edge === 'start' ? 'Drag to change the date' : 'Drag to change the end' } })
          handle.addEventListener('pointerdown', (e) => this.beginDrag(e, data.board.id, item, node, edge))
        }
      }
      node.addEventListener('pointerdown', (e) => this.beginDrag(e, data.board.id, item, node, 'move'))
    }
    node.addEventListener('click', (e) => {
      e.stopPropagation()
      if (this.justDragged) return
      this.host.openNote(data.board.id, item.noteId)
    })
    node.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.openMenu(e, data.board.id, item.noteId)
    })
    return node
  }

  /**
   * Drag a card along time (#61): the whole card, or one end of a span. Snaps
   * to whole years zoomed in and round numbers zoomed out, shows the new date
   * while dragging, and saves it as Gregorian years when let go, keeping a
   * month or day the note already had (#102).
   */
  private beginDrag(e: PointerEvent, boardId: string, item: CalItem, node: HTMLElement, mode: DragMode): void {
    if (e.button !== 0 || e.pointerType === 'touch' || !this.layout?.scale) return
    e.stopPropagation()
    const scale = this.layout.scale
    const step = snapStep(scale.ppy)
    const from = this.swapped ? e.clientY : e.clientX
    let span = item.span
    let moved = false
    let label: HTMLElement | null = null
    // Where the dragged edge (or, moving, the start) was, along time.
    const edgeAt = mode === 'end' ? item.t + item.len : item.t

    const onMove = (ev: PointerEvent): void => {
      const delta = (this.swapped ? ev.clientY : ev.clientX) - from
      if (!moved && Math.abs(delta) < 4) return
      if (!moved) {
        moved = true
        hideCardHoverTip()
        node.addClass('is-dragging')
        // On the track, not the card: a card on a swapped board clips what overflows it.
        label = (node.parentElement ?? node).createDiv({ cls: 'zyx-cal-drag-label' })
      }
      // Counted in years from the dragged date's own year: the end is drawn where the
      // year (or month, or day) after it starts, and a month or day date starts part-way into its year (#103).
      // #105: months and days snap to months or days, as far as the zoom allows.
      const precise = preciseDrag(item.span, mode, scale.yearAt(edgeAt + delta), fineUnit(scale))
      const base = mode === 'end' ? toOf(item.span).year : fromOf(item.span).year
      const raw = base + scale.yearAt(edgeAt + delta) - scale.yearAt(edgeAt)
      span = precise ?? draggedSpan(item.span, mode, snapYear(raw, step))
      const t = scale.x(span.start)
      const len = item.point && mode === 'move' ? 14 : Math.max(4, scale.x(spanEndExcl(span)) - t)
      this.place(node, item.point && mode === 'move' ? t - 7 : t, len, PAD + item.lane * this.lane, this.lane - 4)
      label?.setText(spanLines(span, this.host.calendars()).map((l) => l.text).join(' · '))
      const lane = PAD + item.lane * this.lane
      label?.setCssStyles(this.swapped ? { top: `${t}px`, left: `${lane + this.lane}px` } : { left: `${t}px`, top: `${Math.max(0, lane - 22 * this.text.high)}px` })
    }
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (!moved) return
      // The click that follows letting go must not open the note or make a card.
      this.justDragged = true
      window.setTimeout(() => (this.justDragged = false), 0)
      node.removeClass('is-dragging')
      label?.remove()
      if (span.start === item.span.start && span.end === item.span.end) return
      // #102: the note's month or day is kept; only the year moves.
      const note = this.data?.notes.find((n) => n.id === item.noteId)
      void this.host.saveDates(boardId, item.noteId, spanPatch(span, { date: note?.date, end: note?.end }))
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  private openMenu(e: MouseEvent, boardId: string, noteId: string, dated = true): void {
    hideCardHoverTip()
    const m = new Menu()
    m.addItem((i) => i.setTitle('Open note').setIcon('file-text').onClick(() => this.host.openNote(boardId, noteId)))
    if (!this.host.readOnly) m.addItem((i) => i.setTitle(dated ? 'Date…' : 'Set date…').setIcon('calendar').onClick(() => this.host.editCardDate(boardId, noteId)))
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
        this.openMenu(e, data.board.id, u.noteId, false)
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

  /** The size of the line headers: narrower on a phone (#197). */
  private head(o: 'normal' | 'swapped'): number {
    return o === 'normal' ? phoneHeadWidth(HEAD.normal, this.scrollEl, this.text) : HEAD.swapped * this.text.high
  }
  /** One ruler, and one lane of cards: a height, or on a swapped board a width (#194). */
  private get ruler(): number {
    return this.swapped ? RULER.swapped * this.text.wide : RULER.normal * this.text.high
  }
  private get lane(): number {
    return this.swapped ? LANE.swapped * this.text.wide : LANE.normal * this.text.high
  }

  /** #195: where the calendar is scrolled to, to come back to. */
  scrollPlace(): { left: number; top: number } {
    return { left: this.scrollEl.scrollLeft, top: this.scrollEl.scrollTop }
  }
  scrollToPlace(p: { left: number; top: number }): void {
    this.scrollEl.scrollLeft = p.left
    this.scrollEl.scrollTop = p.top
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
    return this.layout!.scale!.yearAt(scroll + offset - this.head(o))
  }

  private zoomAround(ppy: number, offset: number): void {
    this.zoomTo(ppy, this.yearAtView(offset), offset)
    this.savePpy()
  }

  /** Redraw at `ppy`, scrolled so `year` stays `offset` px into the window. */
  private zoomTo(ppy: number, year: number, offset: number): void {
    const o = this.swapped ? 'swapped' : 'normal'
    // #105: a board with month or day dates zooms in far enough to see days.
    this.ppy = Math.max(PPY_MIN, Math.min(this.layout?.scale?.fine ? PPY_MAX_FINE : PPY_MAX, ppy))
    this.render()
    const x = this.layout?.scale ? this.layout.scale.x(year) + this.head(o) - offset : 0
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
