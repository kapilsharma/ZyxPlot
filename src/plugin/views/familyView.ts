import { App, Menu, Modal, Setting } from 'obsidian'
import type { BoardData } from '@shared/ipc'
import type { View, ViewMode } from '@shared/types'
import { colourFor, displayName, familiesIn, familyOf, UNKNOWN_FAMILY_COLOUR } from '@shared/families'
import { buildGraph, type FamilyGraph } from '@shared/graph'
import { hasFamilyFeatures } from '@shared/project'
import {
  DEFAULT_LAYOUT_OPTIONS,
  DEFAULT_YEARS_PER_ROW,
  filterSelection,
  freeze,
  layoutTree,
  nonMembers,
  suggestPosition,
  viewMembers,
  virtualBends,
  visibleNodes,
  type LayoutOptions,
  type Point,
  type TreeLayout
} from '@renderer/components/tree/layout'
import { api } from '../../storyline/preload'
import type { Calendar } from '../../core/calendars'
import { GREGORIAN } from '../../core/dates'
import { rulerTicks } from '../../core/timeScale'
import { lifeLabel, treeAxis, treeRulers, treeYear, type TreeAxis } from '../../core/treeTimeline'
import type { ProjectStore } from '../store'
import { askText, confirmAction } from '../ui/prompt'
import { el } from '../ui/dom'
import { swapKey } from '../board/swap'
import { ProjectView } from './projectView'
import { distance, midpoint, pinchCamera, type PinchStart } from './pinch'
import { addLinkItems } from '../ui/linkMenu'

export const FAMILY_VIEW = 'zyx-plot-family'

const MIN_ZOOM = 0.1
const MAX_ZOOM = 4
const CULL_MARGIN = 400
const DRAG_THRESHOLD = 3
const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * StoryLine's Family tab: tree tabs, toolbar, legend and the infinite canvas.
 * Port of FamilyView.tsx, ViewTabs, ViewSettings, AddToTree, NewTreeModal and
 * TreeCanvas.tsx onto the same pure layout engine (`tree/layout`).
 */
export class FamilyView extends ProjectView {
  protected readonly title = 'family tree'
  protected readonly navTab = 'family' as const
  private activeViewId: string | null = null
  private canvas: TreeCanvas | null = null
  private showSettings = false
  private showProblems = false

  getViewType(): string {
    return FAMILY_VIEW
  }
  override getIcon(): string {
    return 'git-fork'
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), viewId: this.activeViewId }
  }
  override async setState(state: { root?: string; boardId?: string | null; viewId?: string | null }, result: Parameters<ProjectView['setState']>[1]): Promise<void> {
    if (typeof state.viewId === 'string') this.activeViewId = state.viewId
    await super.setState(state, result)
  }

  override async onClose(): Promise<void> {
    this.canvas?.destroy()
    this.canvas = null
    await super.onClose()
  }

  /** #181: `calendars` let a timeline tree place BC and calendar years, and fold long gaps. */
  private opts(calendars: readonly Calendar[]): LayoutOptions {
    const s = this.plugin.prefs
    return {
      timeline: { yearOf: (c) => treeYear(c.birthday, calendars), axis: treeAxis },
      ...DEFAULT_LAYOUT_OPTIONS,
      nodeWidth: s.nodeWidth ?? DEFAULT_LAYOUT_OPTIONS.nodeWidth,
      nodeHeight: s.nodeHeight ?? DEFAULT_LAYOUT_OPTIONS.nodeHeight,
      generationGap: s.generationGap ?? DEFAULT_LAYOUT_OPTIONS.generationGap,
      siblingGap: s.siblingGap ?? DEFAULT_LAYOUT_OPTIONS.siblingGap,
      partnerGap: s.partnerGap ?? DEFAULT_LAYOUT_OPTIONS.partnerGap
    }
  }

  protected draw(container: HTMLElement, store: ProjectStore, data: BoardData): void {
    const root = container.createDiv({ cls: 'family-view' })
    if (!hasFamilyFeatures(store.snapshot!.project)) {
      root.createDiv({ cls: 'tree-empty' }).createEl('p', { text: 'This is a general project, so it has no family tree. Change the project kind in Settings to use one.' })
      return
    }
    const ro = store.readOnly
    const boardId = data.board.id
    const views = data.views
    const graph = buildGraph(data.characters.filter((c) => c.rowKind !== 'plot'))
    const saveView = (v: View): void => void store.mutate((r) => api.saveView(r, boardId, v))
    const project = store.snapshot!.project

    if (!views.length) {
      this.canvas?.destroy()
      this.canvas = null
      const empty = root.createDiv({ cls: 'tree-empty' })
      empty.createEl('p', { text: 'No family tree in this project yet.' })
      empty.createEl('p', {
        cls: 'hint',
        text: 'A tree is a saved set of filters over the project’s characters: who it is centred on, and how many generations up and down to follow. Trees belong to the project, so every board shows the same ones.'
      })
      if (!ro) {
        empty.append(el('button', { cls: 'mod-cta', text: 'Create the first tree', on: { click: () => new NewTreeModal(this.app, store, boardId, 'Everyone', (id) => this.selectView(id)).open() } }))
      }
      return
    }
    if (!views.some((v) => v.id === this.activeViewId)) this.activeViewId = views[0].id
    const view = views.find((v) => v.id === this.activeViewId)!

    // ── Tabs ──
    const tabsBar = root.createDiv({ cls: 'tree-toolbar view-tabs' })
    const tabs = tabsBar.createDiv({ cls: 'tabs' })
    for (const v of views) {
      tabs.append(
        el('button', {
          cls: 'tab',
          text: v.name,
          attr: { 'aria-selected': v.id === view.id ? 'true' : 'false' },
          title: ro ? v.name : 'Right-click to rename, duplicate or delete',
          on: {
            click: () => this.selectView(v.id),
            contextmenu: (e) => {
              if (ro) return
              e.preventDefault()
              const m = new Menu()
              m.addItem((i) =>
                i.setTitle('Rename…').onClick(async () => {
                  const name = await askText(this.app, { title: 'Rename tree', value: v.name, cta: 'Rename' })
                  if (name) await store.mutate((r) => api.renameView(r, boardId, v.id, name))
                })
              )
              m.addItem((i) =>
                i.setTitle('Duplicate…').onClick(async () => {
                  const name = await askText(this.app, { title: 'Duplicate tree', value: `${v.name} copy`, cta: 'Duplicate' })
                  if (name) await store.mutate((r) => api.duplicateView(r, boardId, v.id, name))
                })
              )
              m.addItem((i) =>
                i
                  .setTitle('Delete')
                  .setWarning(true)
                  .onClick(async () => {
                    const ok = await confirmAction(this.app, {
                      title: 'Delete tree',
                      message: `Delete the "${v.name}" tree? The characters in it are not affected.`,
                      cta: 'Delete',
                      danger: true
                    })
                    if (ok) await store.mutate((r) => api.deleteView(r, boardId, v.id))
                  })
              )
              m.showAtMouseEvent(e)
            }
          }
        })
      )
    }
    if (!ro) tabs.append(el('button', { cls: 'tab', text: '+', title: 'New tree', on: { click: () => new NewTreeModal(this.app, store, boardId, '', (id) => this.selectView(id)).open() } }))

    // ── Toolbar ──
    const bar = root.createDiv({ cls: 'tree-toolbar' })
    bar.append(el('button', { text: 'Tree settings', on: { click: () => ((this.showSettings = !this.showSettings), this.refresh()) } }))
    const ghosts = el('input', { attr: { type: 'checkbox' } })
    ghosts.checked = view.showGhosts
    ghosts.disabled = ro
    ghosts.addEventListener('change', () => saveView({ ...view, showGhosts: ghosts.checked }))
    bar.append(el('label', { cls: 'check' }, [ghosts, ' Show missing people']))

    if (!ro) {
      const missing = nonMembers(graph, view)
        .map((id) => graph.byId.get(id)!)
        .sort((a, b) => displayName(a).localeCompare(displayName(b)))
      const addBtn = el('button', {
        text: `+ Add person${missing.length ? ` (${missing.length})` : ''}`,
        title: missing.length ? `${missing.length} not on this tree yet` : 'Everyone is already on this tree',
        on: {
          click: (e) => {
            const m = new Menu()
            for (const c of missing) {
              m.addItem((i) =>
                i.setTitle(displayName(c)).onClick(() => {
                  const members = [...viewMembers(graph, view), c.id]
                  if (!view.arranged) return saveView({ ...view, members })
                  const automatic = layoutTree(graph, { ...view, members, arranged: false, overrides: {} }, this.opts(store.calendars))
                  const at = suggestPosition(graph, view, automatic, c.id)
                  saveView({ ...view, members, overrides: { ...view.overrides, [c.id]: at } })
                })
              )
            }
            m.showAtMouseEvent(e)
          }
        }
      })
      addBtn.disabled = missing.length === 0
      bar.append(addBtn)
    }
    if (!ro && view.mode === 'freeflow') {
      bar.append(
        el('button', {
          text: 'Convert to timeline',
          title: 'Switch to a birth-year axis. One-way: a timeline tree cannot go back to free-flowing.',
          on: {
            click: () => {
              void confirmAction(this.app, {
                title: 'Convert to timeline',
                message: 'Convert this tree to a timeline (vertical axis becomes birth year)? This cannot be undone.',
                cta: 'Convert'
              }).then((ok) => {
                if (ok) saveView({ ...view, mode: 'timeline' })
              })
            }
          }
        })
      )
    }
    if (!ro && view.mode === 'timeline') {
      const sel = el('select', { cls: 'dropdown' })
      for (const n of [5, 10, 20, 50, 100]) sel.append(el('option', { text: String(n), attr: { value: String(n) } }))
      sel.value = String(view.yearsPerRow ?? DEFAULT_YEARS_PER_ROW)
      sel.addEventListener('change', () => saveView({ ...view, yearsPerRow: Number(sel.value) }))
      bar.append(el('label', { cls: 'check', title: 'How many years fit in one row height' }, ['Years per row ', sel]))
    }
    const movedCount = Object.keys(view.overrides ?? {}).length
    const routedCount = Object.keys(view.edgeRoutes ?? {}).length
    if (!ro && view.arranged) bar.append(el('button', { text: 'Back to auto layout', on: { click: () => saveView({ ...view, arranged: false, overrides: {}, edgeRoutes: {} }) } }))
    if (!ro && !view.arranged && movedCount > 0) bar.append(el('button', { text: `Reset ${movedCount} moved ${movedCount === 1 ? 'person' : 'people'}`, on: { click: () => saveView({ ...view, overrides: {} }) } }))
    if (!ro && routedCount > 0) bar.append(el('button', { text: `Reset ${routedCount} ${routedCount === 1 ? 'line' : 'lines'}`, on: { click: () => saveView({ ...view, edgeRoutes: {} }) } }))
    bar.append(el('span', { style: { flex: '1' } }))
    if (data.problems.length > 0) bar.append(el('button', { text: `${data.problems.length} ${data.problems.length === 1 ? 'problem' : 'problems'}`, on: { click: () => ((this.showProblems = !this.showProblems), this.refresh()) } }))
    bar.append(el('span', { cls: 'hint', text: view.arranged ? 'Arranged: positions are kept; add people from the button above' : 'Click a person to trace · click a line to bend it · drag to move · double-click empty space to fit' }))

    // ── Legend ──
    const present = new Set(graph.characters.filter((c) => !c.ghost).map((c) => familyOf(c)))
    const shown = familiesIn(graph.characters).filter((f) => present.has(f))
    if (shown.length > 1) {
      const legend = root.createDiv({ cls: 'tree-toolbar legend' })
      for (const f of shown) legend.append(el('span', { cls: 'entry' }, [el('span', { cls: 'swatch', style: { background: project.families[f] ?? UNKNOWN_FAMILY_COLOUR } }), f]))
    }

    // ── Canvas and panels ──
    const body = root.createDiv({ cls: 'tree-body' })
    if (!this.canvas) this.canvas = new TreeCanvas(this.app)
    this.canvas.mount(body, {
      graph,
      view,
      families: project.families,
      opts: this.opts(store.calendars),
      calendars: store.calendars,
      rulers: treeRulers(this.plugin.prefs.treeRulers[swapKey(store.root, view.id)], store.calendars),
      pickRuler: (side, name) => {
        const key = swapKey(store.root, view.id)
        this.plugin.prefs.treeRulers = { ...this.plugin.prefs.treeRulers, [key]: { ...this.plugin.prefs.treeRulers[key], [side]: name } }
        void this.plugin.saveSettings()
        this.refresh()
      },
      fontSize: this.plugin.prefs.nodeFontSize ?? 13,
      readOnly: ro,
      saveView,
      nodeMenu: (e, id) => {
        const m = new Menu()
        m.addItem((i) => i.setTitle('Open note').setIcon('file-text').onClick(() => this.plugin.notes.openEntity(store, boardId, 'character', id)))
        m.addSeparator()
        addLinkItems(m, (how) => void this.plugin.links.copyLink(store.root, boardId, { kind: 'character', id }, how))
        m.showAtMouseEvent(e)
      }
    })
    if (this.showSettings) this.drawSettings(body, store, boardId, graph, view, data)
    if (this.showProblems) {
      const panel = body.createDiv({ cls: 'tree-panel' })
      panel.createEl('h3', { text: 'Problems' })
      panel.createEl('p', { cls: 'hint', text: 'Listed whatever “Show missing people” says: hiding them from the canvas is not the same as fixing them.' })
      data.problems.forEach((p) => panel.createDiv({ cls: 'item', text: p.message }))
      panel.append(el('button', { text: 'Close', on: { click: () => ((this.showProblems = false), this.refresh()) } }))
    }
  }

  private selectView(id: string): void {
    this.activeViewId = id
    this.app.workspace.requestSaveLayout()
    this.refresh()
  }

  /** Tree settings panel (StoryLine's ViewSettings). */
  private drawSettings(body: HTMLElement, store: ProjectStore, boardId: string, graph: FamilyGraph, view: View, data: BoardData): void {
    const panel = body.createDiv({ cls: 'tree-panel' })
    const ro = store.readOnly
    const update = (patch: Partial<View>): void => void store.mutate((r) => api.saveView(r, boardId, { ...view, ...patch }))
    panel.createEl('h3', { text: view.name })
    const characters = [...data.characters].sort((a, b) => a.name.localeCompare(b.name))
    const danglingRoot = view.root && !graph.byId.has(view.root) ? view.root : null

    const rootField = panel.createDiv({ cls: 'field' })
    rootField.createEl('label', { text: 'Centred on' })
    const sel = rootField.createEl('select', { cls: 'dropdown' })
    sel.createEl('option', { text: 'Everyone in the project', value: '' })
    for (const c of characters) sel.createEl('option', { text: displayName(c), value: c.id })
    sel.value = danglingRoot ? '' : (view.root ?? '')
    sel.disabled = ro
    sel.addEventListener('change', () => update({ root: sel.value || null }))
    if (danglingRoot) rootField.createDiv({ cls: 'warn', text: `This tree was centred on ${danglingRoot}, who no longer exists in this project, so it is showing everyone.` })

    const depthRow = panel.createDiv({ cls: 'field-row' })
    const depthField = (label: string, value: number | null, key: 'parentDepth' | 'childDepth'): void => {
      const f = depthRow.createDiv({ cls: 'field' })
      f.createEl('label', { text: label })
      const input = f.createEl('input', { attr: { placeholder: 'all' } })
      input.value = value === null ? '' : String(value)
      input.disabled = ro
      input.addEventListener('change', () => {
        const t = input.value.trim()
        const n = Number(t)
        update({ [key]: !t ? null : Number.isInteger(n) && n >= 0 ? n : null })
      })
    }
    depthField('Parent depth', view.parentDepth, 'parentDepth')
    depthField('Child depth', view.childDepth, 'childDepth')
    panel.createEl('p', { cls: 'hint', text: 'Blank means no limit. 0 means don’t go that way at all: ancestors only is child depth 0, descendants only is parent depth 0.' })

    const spouseField = panel.createDiv({ cls: 'field' })
    const cb = el('input', { attr: { type: 'checkbox' } })
    cb.checked = view.includeSpouseFamilies
    cb.disabled = ro
    cb.addEventListener('change', () => update({ includeSpouseFamilies: cb.checked }))
    spouseField.append(el('label', { cls: 'check' }, [cb, ' Include spouses’ families']))
    spouseField.createEl('p', { cls: 'hint', text: 'Spouses always appear. This decides whether their parents and siblings come too.' })

    if (!ro) {
      const wanted = filterSelection(graph, view)
      const current = viewMembers(graph, view)
      const added = wanted.filter((id) => !current.has(id))
      const removed = [...current].filter((id) => !wanted.includes(id))
      const f = panel.createDiv({ cls: 'field' })
      f.createEl('label', { text: 'Apply these filters' })
      const delta = [added.length ? `+${added.length}` : '', removed.length ? `−${removed.length}` : ''].filter(Boolean).join(', ')
      const b = f.createEl('button', {
        text: added.length || removed.length ? `Select these ${wanted.length} — ${delta}` : `Already showing these ${wanted.length}`,
        attr: { title: "Replace this tree's people with whoever the filters above describe" }
      })
      b.disabled = !added.length && !removed.length
      b.addEventListener('click', () => update({ members: wanted }))
      f.createEl('p', { cls: 'hint', text: 'The filters describe a set of people; this puts that set on the tree. They are not live.' })
    }
    panel.createDiv({ cls: 'buttons' }).append(el('button', { text: 'Close', on: { click: () => ((this.showSettings = false), this.refresh()) } }))
  }
}

class NewTreeModal extends Modal {
  constructor(
    app: App,
    private readonly store: ProjectStore,
    private readonly boardId: string,
    private readonly defaultName: string,
    private readonly onCreated: (id: string) => void
  ) {
    super(app)
  }
  override onOpen(): void {
    this.modalEl.addClass('zyx-plot', 'zyx-form')
    this.setTitle('New family tree')
    let name = this.defaultName
    let mode: ViewMode = 'freeflow'
    new Setting(this.contentEl).setName('Name').addText((t) => {
      t.setPlaceholder('Ashvale side').setValue(name).onChange((v) => (name = v))
      window.setTimeout(() => t.inputEl.focus(), 0)
    })
    new Setting(this.contentEl)
      .setName('Layout')
      .setDesc('Free-flowing: arranged by generation. Timeline: the vertical axis is birth year, and it can’t be changed back.')
      .addDropdown((d) =>
        d
          .addOption('freeflow', 'Free-flowing')
          .addOption('timeline', 'Timeline')
          .setValue(mode)
          .onChange((v) => (mode = v as ViewMode))
      )
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText('Create')
          .setCta()
          .onClick(async () => {
            if (!name.trim()) return
            const before = new Set(this.store.board(this.boardId)?.views.map((v) => v.id))
            this.close()
            await this.store.mutate((r) => api.createView(r, this.boardId, name.trim(), null, mode))
            const created = this.store.board(this.boardId)?.views.find((v) => !before.has(v.id))
            if (created) this.onCreated(created.id)
          })
      )
  }
  override onClose(): void {
    this.contentEl.empty()
  }
}

interface CanvasProps {
  graph: FamilyGraph
  view: View
  families: Record<string, string>
  opts: LayoutOptions
  /** #181: the project's calendars, for life dates on the nodes. */
  calendars: readonly Calendar[]
  /** #183: the calendar each year ruler counts in; null = Gregorian. */
  rulers: { left: Calendar | null; right: Calendar | null }
  /** #183: another calendar was chosen for a ruler, by name. */
  pickRuler: (side: 'left' | 'right', name: string) => void
  fontSize: number
  readOnly: boolean
  saveView: (v: View) => void
  /** Right-click on a person (#37). */
  nodeMenu: (e: MouseEvent, id: string) => void
}

interface NodeDrag {
  id: string
  startX: number
  startY: number
  originX: number
  originY: number
  moved: boolean
  lockY: boolean
}
interface EdgeDrag {
  edgeId: string
  index: number
  insert: boolean
  baseline: Point[]
  startX: number
  startY: number
  originX: number
  originY: number
  moved: boolean
}

/** The infinite tree canvas: a port of TreeCanvas.tsx. */
class TreeCanvas {
  private props!: CanvasProps
  private viewport: HTMLElement | null = null
  private camera = { x: 0, y: 0, k: 1 }
  /** Fingers on the canvas, for pinch to zoom (#48). */
  private touches = new Map<number, Point>()
  private pinch: PinchStart | null = null
  /** After a pinch, the finger still down does nothing until it lifts. */
  private pinchDone = false
  private cameraViewId: string | null = null
  private selected: string | null = null
  private selectedEdge: string | null = null
  private drag: NodeDrag | null = null
  private edgeDrag: EdgeDrag | null = null
  private preview: { id: string; x: number; y: number } | null = null
  private edgePreview: { edgeId: string; points: Point[] } | null = null
  private pan: { x: number; y: number; camX: number; camY: number } | null = null
  private layout: TreeLayout | null = null
  private fitted: string | null = null
  private raf: number | null = null
  private saveTimer: number | null = null
  private observer: ResizeObserver | null = null

  constructor(private readonly app: App) {}

  destroy(): void {
    this.observer?.disconnect()
    if (this.raf !== null) window.cancelAnimationFrame(this.raf)
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer)
  }

  mount(parent: HTMLElement, props: CanvasProps): void {
    const prev = this.props
    this.props = props
    const v = props.view
    // A new view, or the saved camera changed under us: adopt it.
    if (this.cameraViewId !== v.id || (prev && (prev.view.panX !== v.panX || prev.view.panY !== v.panY || prev.view.zoom !== v.zoom) && !this.pan)) {
      if (this.cameraViewId !== v.id) {
        this.selected = null
        this.selectedEdge = null
      }
      this.camera = { x: v.panX, y: v.panY, k: v.zoom }
      this.cameraViewId = v.id
    }
    // Retire previews once the saved view has caught up.
    if (this.preview && !this.drag) {
      const saved = v.overrides?.[this.preview.id]
      if (!saved || (Math.abs(saved.x - this.preview.x) < 0.5 && Math.abs(saved.y - this.preview.y) < 0.5)) this.preview = null
    }
    if (this.edgePreview && !this.edgeDrag) {
      const saved = v.edgeRoutes?.[this.edgePreview.edgeId]
      const pts = this.edgePreview.points
      if (!saved || (saved.length === pts.length && saved.every((p, i) => Math.abs(p.x - pts[i].x) < 0.5 && Math.abs(p.y - pts[i].y) < 0.5))) this.edgePreview = null
    }

    this.observer?.disconnect()
    // The tree moves without scrolling, so Obsidian is told not to open a sidebar on a sideways drag (#208).
    const vp = parent.createDiv({ cls: 'viewport', attr: { 'data-ignore-swipe': 'true' } })
    this.viewport = vp
    vp.addEventListener('pointerdown', (e) => this.onPointerDown(e))
    vp.addEventListener('pointermove', (e) => this.onPointerMove(e))
    vp.addEventListener('pointerup', (e) => this.endPointer(e))
    vp.addEventListener('pointercancel', (e) => this.endPointer(e))
    vp.addEventListener('dblclick', (e) => {
      const t = e.target as HTMLElement
      if (t.closest?.('.node, .year-ruler-calendar') || (t as unknown as SVGElement).classList?.contains('handle')) return
      this.fit()
    })
    vp.addEventListener('wheel', (e) => this.onWheel(e), { passive: false })
    this.observer = new ResizeObserver(() => this.schedule())
    this.observer.observe(vp)
    this.render()
  }

  private effectiveView(): View {
    let next = this.props.view
    if (this.preview) next = { ...next, overrides: { ...next.overrides, [this.preview.id]: { x: this.preview.x, y: this.preview.y } } }
    if (this.edgePreview) next = { ...next, edgeRoutes: { ...next.edgeRoutes, [this.edgePreview.edgeId]: this.edgePreview.points } }
    return next
  }

  private schedule(): void {
    if (this.raf !== null) return
    this.raf = window.requestAnimationFrame(() => {
      this.raf = null
      this.render()
    })
  }

  private persistCamera(): void {
    if (this.props.readOnly) return
    const { view } = this.props
    const c = this.camera
    if (c.x === view.panX && c.y === view.panY && c.k === view.zoom) return
    this.props.saveView({ ...view, panX: c.x, panY: c.y, zoom: c.k })
  }

  private persistCameraSoon(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null
      if (!this.drag && !this.pan) this.persistCamera()
    }, 800)
  }

  private fit(): void {
    const vp = this.viewport
    const layout = this.layout
    if (!vp || !layout?.nodes.length || !vp.clientWidth || !vp.clientHeight) return
    const { minX, minY, maxX, maxY } = layout.bounds
    const pad = 60
    const k = Math.min(Math.min(vp.clientWidth / (maxX - minX + pad * 2), vp.clientHeight / (maxY - minY + pad * 2)), 1.5)
    const kk = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, k))
    this.camera = { k: kk, x: vp.clientWidth / 2 - ((minX + maxX) / 2) * kk, y: vp.clientHeight / 2 - ((minY + maxY) / 2) * kk }
    this.persistCamera()
    this.render()
  }

  private render(): void {
    const vp = this.viewport
    if (!vp || !vp.isConnected) return
    const { graph, families, opts, fontSize, readOnly } = this.props
    const layout = layoutTree(graph, this.effectiveView(), opts)
    this.layout = layout
    vp.empty()

    if (!layout.nodes.length) {
      const empty = vp.createDiv({ cls: 'tree-empty' })
      empty.createEl('p', { text: 'Nobody on this tree yet.' })
      empty.createEl('p', {
        cls: 'hint',
        text: 'Put people on it with “+ Add person” above, or set the filters in Tree settings and press “Select these”. Parents, spouses and children come from the character form.'
      })
      return
    }
    const view = this.props.view
    if (this.fitted !== view.id && vp.clientWidth) {
      this.fitted = view.id
      if (view.panX === 0 && view.panY === 0 && view.zoom === 1) {
        this.fit()
        return
      }
    }

    const cam = this.camera
    vp.toggleClass('panning', !!this.pan)
    vp.toggleClass('dragging', !!this.drag?.moved)

    // Highlight: the selected person's immediate family.
    let focus: { nodeIds: Set<string>; edgeIds: Set<string> } | null = null
    if (this.selected && graph.byId.get(this.selected)) {
      const sel = this.selected
      const nodeIds = new Set<string>([sel])
      const edgeIds = new Set<string>()
      for (const edge of layout.edges) {
        if (!edge.members.includes(sel)) continue
        edgeIds.add(edge.id)
        for (const m of edge.members) nodeIds.add(m)
      }
      const parentUnion = graph.childUnionOf.get(sel)
      if (parentUnion) {
        for (const edge of layout.edges) {
          if (edge.unionId !== parentUnion) continue
          if (edge.kind === 'partner') edgeIds.add(edge.id)
          if (edge.kind === 'child' && edge.members.includes(sel)) edgeIds.add(edge.id)
        }
      }
      focus = { nodeIds, edgeIds }
    }
    vp.toggleClass('focused', !!focus)

    // Timeline axis ticks (screen space), each side in its own calendar (#183), with long gaps folded (#181).
    let ticks: Record<'left' | 'right', Array<{ label: string; y: number }>> | null = null
    let folds: Array<{ y: number; height: number }> = []
    const axis = layout.timeline as TreeAxis | undefined
    if (axis?.scale && vp.clientHeight && cam.k > 0) {
      const scale = axis.scale
      const toScreen = (worldY: number): number => cam.y + worldY * cam.k
      folds = scale.pieces
        .filter((p) => p.folded)
        .map((p) => ({ y: toScreen(p.x), height: (scale.x(p.to) - p.x) * cam.k }))
      const ticksIn = (calendar: Calendar | null): Array<{ label: string; y: number }> =>
        rulerTicks(scale, calendar, 44 / cam.k)
          .map((t) => ({ label: t.label, y: toScreen(t.x) }))
          .filter((t) => t.y >= -20 && t.y <= vp.clientHeight + 20)
          // A tick right on a fold's ≈ mark would overlap it.
          .filter((t) => folds.every((f) => Math.abs(t.y - (f.y + f.height / 2)) >= 14))
      ticks = { left: ticksIn(this.props.rulers.left), right: ticksIn(this.props.rulers.right) }
    }
    if (ticks) {
      const grid = vp.createDiv({ cls: 'year-gridlines', attr: { 'aria-hidden': 'true' } })
      for (const t of ticks.left) grid.createDiv({ cls: 'year-gridline' }).style.top = `${t.y}px`
      for (const f of folds) {
        const band = grid.createDiv({ cls: 'year-fold' })
        band.style.top = `${f.y}px`
        band.style.height = `${f.height}px`
      }
    }

    const world = vp.createDiv({ cls: 'world' })
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})`

    const svg = activeDocument.createElementNS(SVG_NS, 'svg')
    svg.classList.add('edges')
    svg.setAttribute('width', String(layout.bounds.maxX - layout.bounds.minX + 2))
    svg.setAttribute('height', String(layout.bounds.maxY - layout.bounds.minY + 2))
    const svgEl = (tag: string, attrs: Record<string, string | number>, cls?: string): SVGElement => {
      const n = activeDocument.createElementNS(SVG_NS, tag)
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v))
      if (cls) n.setAttribute('class', cls)
      return n
    }
    for (const e of layout.edges) {
      const g = svgEl('g', {})
      const cls = ['edge', e.ghost && 'ghost', focus ? (focus.edgeIds.has(e.id) ? 'lit' : 'dim') : '', this.selectedEdge === e.id && 'selected', e.waypoints.length && 'routed']
        .filter(Boolean)
        .join(' ')
      g.append(svgEl('path', { d: e.d }, cls), svgEl('path', { d: e.d, 'data-edge-id': e.id }, 'edge-hit'))
      svg.append(g)
    }
    const editingEdge = this.selectedEdge ? layout.edges.find((e) => e.id === this.selectedEdge) : undefined
    if (editingEdge && !readOnly) {
      const handles = svgEl('g', {}, 'edge-handles')
      editingEdge.points.slice(1, -1).forEach((p, i) => {
        const r = svgEl('rect', { x: p.x - 6, y: p.y - 6, width: 12, height: 12, 'data-handle': 'waypoint', 'data-edge-id': editingEdge.id, 'data-index': i, 'data-px': p.x, 'data-py': p.y }, 'handle waypoint')
        r.addEventListener('contextmenu', (ev) => {
          ev.preventDefault()
          ev.stopPropagation()
          this.removeCorner(editingEdge, i)
        })
        handles.append(r)
      })
      editingEdge.points.slice(1, -1).forEach((p, i) => {
        const g = svgEl('g', { 'data-handle': 'remove', 'data-edge-id': editingEdge.id, 'data-index': i }, 'handle remove')
        g.append(svgEl('circle', { cx: p.x + 14, cy: p.y - 12, r: 7 }), svgEl('path', { d: `M ${p.x + 11} ${p.y - 15} L ${p.x + 17} ${p.y - 9} M ${p.x + 17} ${p.y - 15} L ${p.x + 11} ${p.y - 9}` }))
        handles.append(g)
      })
      virtualBends(editingEdge.points).forEach((p, i) => {
        handles.append(
          svgEl('rect', { x: p.x - 4, y: p.y - 4, width: 8, height: 8, transform: `rotate(45 ${p.x} ${p.y})`, 'data-handle': 'virtual', 'data-edge-id': editingEdge.id, 'data-index': i, 'data-px': p.x, 'data-py': p.y }, 'handle virtual')
        )
      })
      svg.append(handles)
    }
    world.append(svg)

    // Culled nodes.
    const nodes = vp.clientWidth
      ? visibleNodes(
          layout,
          {
            x: (-cam.x - CULL_MARGIN) / cam.k,
            y: (-cam.y - CULL_MARGIN) / cam.k,
            width: (vp.clientWidth + CULL_MARGIN * 2) / cam.k,
            height: (vp.clientHeight + CULL_MARGIN * 2) / cam.k
          },
          opts
        )
      : layout.nodes
    for (const n of nodes) {
      const colour = colourFor(n.character, families)
      // #183: on a timeline, in the left ruler's calendar.
      const span = lifeLabel(n.character.birthday, n.character.died, this.props.calendars, layout.timeline ? this.props.rulers.left : undefined)
      // #181: on a timeline, someone without a readable birth year is not on the axis: say so.
      const undated = !!layout.timeline && !n.character.ghost && treeYear(n.character.birthday, this.props.calendars) === null
      const btn = el(
        'button',
        {
          cls: ['node', n.character.ghost && 'ghost', undated && 'undated', this.selected === n.id && 'selected', n.pinned && 'pinned', focus ? (focus.nodeIds.has(n.id) ? 'lit' : 'dim') : ''],
          attr: { 'data-id': n.id },
          title: n.character.ghost
            ? 'Referenced but not yet created'
            : `${displayName(n.character)}${undated ? ' (no birth year, so not on the year axis)' : ''} — click to trace their family, drag to move`,
          style: {
            left: `${n.x - opts.nodeWidth / 2}px`,
            top: `${n.y - opts.nodeHeight / 2}px`,
            width: `${opts.nodeWidth}px`,
            height: `${opts.nodeHeight}px`,
            borderColor: colour,
            background: n.character.ghost ? undefined : `color-mix(in srgb, ${colour} 7%, var(--surface))`,
            fontSize: `${fontSize}px`
          }
        },
        [el('span', { cls: 'name', text: displayName(n.character) }), span ? el('span', { cls: 'dates', text: span, style: { fontSize: `${fontSize - 2}px` } }) : null]
      )
      if (!n.character.ghost) {
        btn.addEventListener('contextmenu', (e) => {
          e.preventDefault()
          e.stopPropagation()
          this.props.nodeMenu(e, n.id)
        })
      }
      world.append(btn)
    }

    if (ticks) {
      for (const side of ['left', 'right'] as const) {
        const ruler = vp.createDiv({ cls: `year-ruler ${side}`, attr: { 'aria-hidden': 'true' } })
        for (const t of ticks[side]) {
          const s = ruler.createSpan({ cls: 'year-label', text: t.label })
          s.style.top = `${t.y}px`
        }
        for (const f of folds) {
          const s = ruler.createSpan({ cls: 'year-label year-fold-label', text: '≈' })
          s.style.top = `${f.y + f.height / 2}px`
        }
        if (this.props.calendars.length) this.rulerPicker(vp, side)
      }
    }

    // Selection bars.
    const bars = vp.createDiv({ cls: 'selection-bars' })
    if (editingEdge && !readOnly) {
      const b = bars.createDiv({ cls: 'selection-bar' })
      b.createEl('strong', { text: 'Connector' })
      b.createSpan({ cls: 'hint', text: 'Drag a diamond to add a bend · drag a square to move one · ✕ removes it' })
      if (editingEdge.waypoints.length > 0) b.append(el('button', { text: 'Reset route', on: { click: () => this.resetRoute(editingEdge.id) } }))
      b.append(el('button', { text: 'Done', on: { click: () => ((this.selectedEdge = null), this.render()) } }))
    }
    if (this.selected) {
      const sel = this.selected
      const c = graph.byId.get(sel)
      const b = bars.createDiv({ cls: 'selection-bar' })
      b.createEl('strong', { text: c ? displayName(c) : sel })
      b.createSpan({ cls: 'hint', text: describeParents(graph, sel) })
      if (!readOnly && !c?.ghost) b.append(el('button', { text: 'Remove from this tree', title: 'Take them off this tree only', on: { click: () => this.removeFromTree(sel) } }))
      b.append(el('button', { text: 'Clear', on: { click: () => ((this.selected = null), this.render()) } }))
    }
    void this.app
  }

  /**
   * #183: which calendar a ruler counts in, at its top. Short names, as the ruler
   * is narrow (a calendar's ticks carry no name of their own). Not inside the
   * ruler, which is hidden from screen readers and lets clicks through.
   */
  private rulerPicker(vp: HTMLElement, side: 'left' | 'right'): void {
    const now = this.props.rulers[side]
    const name = now ? now.name : GREGORIAN
    const select = vp.createEl('select', {
      cls: `dropdown year-ruler-calendar ${side}`,
      attr: { 'aria-label': `Calendar of the ${side} ruler: ${name}` }
    })
    for (const c of this.props.calendars) select.createEl('option', { text: c.short, value: c.name })
    select.createEl('option', { text: 'AD/BC', value: GREGORIAN })
    select.value = name
    select.addEventListener('change', () => this.props.pickRuler(side, select.value))
  }

  // ── Pointer handling (pan, node drag, edge bends) ──

  /** A finger's position in the viewport. */
  private touchPoint(e: PointerEvent): Point {
    const rect = this.viewport!.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  private onPointerDown(e: PointerEvent): void {
    // #183: a ruler's calendar list is not the canvas: panning would take the press from it.
    if ((e.target as Element).closest?.('.year-ruler-calendar')) return
    if (e.pointerType === 'touch' && this.viewport) {
      this.touches.set(e.pointerId, this.touchPoint(e))
      // A second finger: pinch to zoom (#48). Whatever the first one started stops.
      if (this.touches.size === 2) {
        const [a, b] = [...this.touches.values()]
        this.pan = null
        this.drag = null
        this.preview = null
        this.edgeDrag = null
        this.edgePreview = null
        this.viewport.removeClass('panning')
        this.pinch = { camera: { ...this.camera }, mid: midpoint(a, b), dist: distance(a, b) }
        // Keep getting this finger's moves if it leaves the canvas; not needed for the pinch itself.
        try {
          this.viewport.setPointerCapture(e.pointerId)
        } catch {
          // A pointer the browser no longer tracks.
        }
        return
      }
      if (this.touches.size > 2 || this.pinchDone) return
    }
    if (e.button !== 0 || !this.layout || !this.viewport) return
    const target = e.target as Element
    if (target.closest?.('.selection-bars')) return
    const owner = (target.closest?.('[data-handle], [data-edge-id]') ?? target) as HTMLElement
    const ds: DOMStringMap = owner.dataset ?? {}
    const readOnly = this.props.readOnly

    if (ds.handle === 'remove' && !readOnly) {
      const edge = this.layout.edges.find((x) => x.id === ds.edgeId)
      if (edge) this.removeCorner(edge, Number(ds.index))
      return
    }
    if (ds.handle && !readOnly) {
      const edge = this.layout.edges.find((x) => x.id === ds.edgeId)
      if (edge) {
        this.edgeDrag = {
          edgeId: edge.id,
          index: Number(ds.index),
          insert: ds.handle === 'virtual',
          baseline: edge.waypoints.length ? edge.waypoints : edge.points.slice(1, -1),
          startX: e.clientX,
          startY: e.clientY,
          originX: Number(ds.px),
          originY: Number(ds.py),
          moved: false
        }
        this.viewport.setPointerCapture(e.pointerId)
        return
      }
    }
    if (ds.edgeId) {
      this.selectedEdge = this.selectedEdge === ds.edgeId ? null : ds.edgeId
      this.selected = null
      this.render()
      return
    }
    const nodeEl = target.closest<HTMLElement>('.node')
    if (nodeEl?.dataset.id) {
      const node = this.layout.nodes.find((n) => n.id === nodeEl.dataset.id)
      if (node) {
        this.drag = {
          id: node.id,
          startX: e.clientX,
          startY: e.clientY,
          originX: node.x,
          originY: node.y,
          moved: false,
          lockY: this.props.view.mode === 'timeline' && treeYear(node.character.birthday, this.props.calendars) != null
        }
        this.viewport.setPointerCapture(e.pointerId)
        return
      }
    }
    this.pan = { x: e.clientX, y: e.clientY, camX: this.camera.x, camY: this.camera.y }
    this.viewport.setPointerCapture(e.pointerId)
    this.viewport.addClass('panning')
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.pinch && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, this.touchPoint(e))
      const [a, b] = [...this.touches.values()]
      this.camera = pinchCamera(this.pinch, midpoint(a, b), distance(a, b), MIN_ZOOM, MAX_ZOOM)
      this.schedule()
      return
    }
    const k = this.camera.k
    if (this.edgeDrag) {
      const d = this.edgeDrag
      const dx = e.clientX - d.startX
      const dy = e.clientY - d.startY
      if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
      d.moved = true
      const moved = { x: d.originX + dx / k, y: d.originY + dy / k }
      const points = d.insert ? [...d.baseline.slice(0, d.index), moved, ...d.baseline.slice(d.index)] : d.baseline.map((p, i) => (i === d.index ? moved : p))
      this.edgePreview = { edgeId: d.edgeId, points }
      this.schedule()
      return
    }
    if (this.drag) {
      const d = this.drag
      const dx = e.clientX - d.startX
      const dy = e.clientY - d.startY
      if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
      if (this.props.readOnly) return
      d.moved = true
      this.preview = { id: d.id, x: d.originX + dx / k, y: d.lockY ? d.originY : d.originY + dy / k }
      this.schedule()
      return
    }
    if (!this.pan) return
    this.camera = { ...this.camera, x: this.pan.camX + (e.clientX - this.pan.x), y: this.pan.camY + (e.clientY - this.pan.y) }
    this.schedule()
  }

  private endPointer(e: PointerEvent): void {
    const vp = this.viewport
    if (vp?.hasPointerCapture(e.pointerId)) vp.releasePointerCapture(e.pointerId)
    if (e.pointerType === 'touch') {
      this.touches.delete(e.pointerId)
      if (this.pinch) {
        if (this.touches.size < 2) {
          this.pinch = null
          this.pinchDone = this.touches.size > 0
          this.persistCamera()
        }
        return
      }
      if (this.pinchDone) {
        this.pinchDone = this.touches.size > 0
        return
      }
    }
    const { view, saveView, graph } = this.props
    if (this.edgeDrag) {
      const d = this.edgeDrag
      this.edgeDrag = null
      if (d.moved && this.edgePreview) saveView({ ...view, edgeRoutes: { ...view.edgeRoutes, [this.edgePreview.edgeId]: this.edgePreview.points } })
      else this.edgePreview = null
      this.render()
      return
    }
    if (this.drag) {
      const d = this.drag
      this.drag = null
      if (d.moved && this.preview && this.layout) {
        // The first drag freezes the tree, so adding someone later can't undo the arrangement.
        const frozen = view.arranged ? view.overrides : freeze(this.layout)
        saveView({
          ...view,
          arranged: true,
          members: [...viewMembers(graph, view)],
          overrides: { ...frozen, [this.preview.id]: { x: this.preview.x, y: this.preview.y } }
        })
      } else {
        this.selected = this.selected === d.id ? null : d.id
        this.preview = null
      }
      this.render()
      return
    }
    if (!this.pan) return
    this.pan = null
    vp?.removeClass('panning')
    this.persistCamera()
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault()
    const vp = this.viewport
    if (!vp) return
    const c = this.camera
    if (!e.ctrlKey && !e.metaKey) {
      this.camera = { ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }
    } else {
      const rect = vp.getBoundingClientRect()
      const px = e.clientX - rect.left
      const py = e.clientY - rect.top
      const k = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, c.k * Math.exp(-e.deltaY * 0.002)))
      this.camera = { k, x: px - ((px - c.x) / c.k) * k, y: py - ((py - c.y) / c.k) * k }
    }
    this.schedule()
    this.persistCameraSoon()
  }

  private removeCorner(edge: { id: string; waypoints: Point[]; points: Point[] }, index: number): void {
    const { view, saveView } = this.props
    const baseline = edge.waypoints.length ? edge.waypoints : edge.points.slice(1, -1)
    const points = baseline.filter((_, i) => i !== index)
    const routes = { ...view.edgeRoutes }
    if (points.length) routes[edge.id] = points
    else delete routes[edge.id]
    this.edgePreview = null
    saveView({ ...view, edgeRoutes: routes })
  }

  private resetRoute(edgeId: string): void {
    const { view, saveView } = this.props
    const routes = { ...view.edgeRoutes }
    delete routes[edgeId]
    saveView({ ...view, edgeRoutes: routes })
  }

  private removeFromTree(id: string): void {
    const { view, saveView, graph } = this.props
    const members = [...viewMembers(graph, view)].filter((m) => m !== id)
    const overrides = { ...view.overrides }
    delete overrides[id]
    this.selected = null
    saveView({ ...view, members, overrides })
  }
}

function describeParents(graph: FamilyGraph, id: string): string {
  const c = graph.byId.get(id)
  if (!c) return ''
  const names = [c.father, c.mother]
    .filter((p): p is string => Boolean(p))
    .map((p) => {
      const parent = graph.byId.get(p)
      return parent ? displayName(parent) : p
    })
  if (!names.length) return 'No parents recorded'
  return `Parents: ${names.join(' & ')}`
}
