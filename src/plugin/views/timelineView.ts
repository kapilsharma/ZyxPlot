import { App, Menu, Modal, Setting } from 'obsidian'
import type { BoardData } from '@shared/ipc'
import type { ColumnGroup, TimelineUnit } from '@shared/types'
import {
  buildColumnTree,
  collectColumnDescendants,
  planDrop,
  refOf,
  sameRef,
  type ColumnItem,
  type ColumnRef,
  type ColumnTree,
  type DropPosition
} from '@shared/columns'
import { levelLabel, timelineLevelLabels } from '@shared/project'
import { pluralize } from '@renderer/lib/text'
import { api } from '../../storyline/preload'
import type { ProjectStore } from '../store'
import { confirmAction } from '../ui/prompt'
import { el } from '../ui/dom'
import { ProjectView } from './projectView'
import type { LinkTarget } from '../deepLink'
import { addLinkItems } from '../ui/linkMenu'
import { renderColumnGroupForm, renderTimelineForm } from '../forms'
import { entityPath } from '../notes'
import { dragByMouseOnly } from '../touchDrag'
import { parentForLevel } from '../../core/levelParent'

export const TIMELINE_VIEW = 'zyx-plot-timeline'

interface TreeRow {
  item: ColumnItem
  depth: number
  position: number
  siblings: number
}

function flatten(tree: ColumnTree): TreeRow[] {
  const rows: TreeRow[] = []
  const walk = (parentId: string | null, depth: number): void => {
    const kids = tree.childrenOf(parentId)
    kids.forEach((item, i) => {
      rows.push({ item, depth, position: i + 1, siblings: kids.length })
      if (item.kind === 'node') walk(item.node.id, depth + 1)
    })
  }
  walk(null, 0)
  return rows
}

function zoneOf(e: DragEvent, target: HTMLElement, isGroup: boolean): DropPosition {
  const rect = target.getBoundingClientRect()
  const y = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5
  if (isGroup) return y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside'
  return y < 0.5 ? 'before' : 'after'
}

/**
 * StoryLine's Timeline (Scenes) tab: the column tree — groups (Novel, Part,
 * Chapter…) and columns — with drag to reorder or move inside a group, ↑/↓,
 * add, edit, break a column into smaller parts, and delete (listing what goes).
 */
export class TimelineView extends ProjectView {
  protected readonly title = 'timeline'
  protected readonly navTab = 'timeline' as const
  private dragged: ColumnRef | null = null
  private selected: ColumnRef | null = null
  private creating: { kind: 'unit' | 'node'; parent: string | null } | null = null
  /** The form is kept across refreshes so typing isn't lost when the project reloads. */
  private form: { key: string; el: HTMLElement } | null = null

  getViewType(): string {
    return TIMELINE_VIEW
  }
  override getIcon(): string {
    return 'list-tree'
  }

  private select(ref: ColumnRef | null, creating: TimelineView['creating'] = null): void {
    this.selected = ref
    this.creating = creating
    this.refresh()
  }

  protected draw(outer: HTMLElement, store: ProjectStore, data: BoardData): void {
    // StoryLine's TimelineEditor: the tree on the left, the selected item's form on the right.
    const layout = outer.createDiv({ cls: 'editor-layout timeline-layout' })
    const container = layout.createEl('aside', { cls: 'entity-list' })
    this.drawForm(layout.createEl('section', { cls: 'entity-form' }), store, data)
    const project = store.snapshot!.project
    const levels = timelineLevelLabels(project)
    const word = (depth: number): string => levelLabel(project, depth)
    const leafWord = levels[levels.length - 1]
    const units = data.timeline
    const groups = data.colGroups
    const tree = buildColumnTree(groups, units)
    const rows = flatten(tree)
    const ro = store.readOnly
    const boardId = data.board.id
    const forms = this.plugin.forms

    const head = container.createDiv({ cls: 'entity-list-head' })
    head.createEl('h2', { text: pluralize(leafWord) })
    const actions = head.createDiv({ cls: 'entity-list-actions' })
    const addBtn = (text: string, fn: () => void): void => {
      const b = actions.createEl('button', { text })
      b.disabled = ro
      b.addEventListener('click', fn)
    }
    addBtn(`+ ${leafWord}`, () => this.select(null, { kind: 'unit', parent: null }))
    // #167: a new group of a level below the top goes inside a group of the level above
    // (a Culture inside a Range): the selected one, or the last. None yet: add that first.
    for (let d = 0; d < levels.length - 1; d++) {
      const parent = parentForLevel(tree, d, this.selected)
      const b = actions.createEl('button', { text: `+ ${word(d)}` })
      b.disabled = ro || parent === undefined
      if (parent === undefined) b.title = `Add a ${word(d - 1).toLowerCase()} first: a ${word(d).toLowerCase()} goes inside one.`
      b.addEventListener('click', () => this.select(null, { kind: 'node', parent: parent ?? null }))
    }
    addBtn('+ Add multiple', () => forms.addOutline(store, boardId))

    if (rows.length === 0) {
      container.createEl('p', { cls: 'muted', text: `No ${pluralize(leafWord.toLowerCase())} yet.` })
      return
    }

    const list = container.createEl('ul', { cls: 'zyx-entity-list zyx-tree' })
    const move = (dragged: ColumnRef, parent: string | null, index?: number): void =>
      void store.mutate((root) => api.moveColumn(root, boardId, dragged, parent, index))

    const moveWithinSiblings = (row: TreeRow, dir: -1 | 1): void => {
      const ref = refOf(row.item)
      const parent = tree.parentOf(ref)
      const refs = tree.childrenOf(parent).map(refOf)
      const i = refs.findIndex((r) => sameRef(r, ref))
      const j = i + dir
      if (i < 0 || j < 0 || j >= refs.length) return
      ;[refs[i], refs[j]] = [refs[j], refs[i]]
      void store.mutate((root) => api.reorderColumns(root, boardId, parent, refs))
    }

    for (const row of rows) {
      const ref = refOf(row.item)
      const isGroup = row.item.kind === 'node'
      const label = row.item.kind === 'node' ? row.item.node.label : row.item.unit.label
      const hasNote = row.item.kind === 'node' ? row.item.node.hasNote : row.item.unit.hasNote
      const li = el('li', {
        cls: ['zyx-entity-row', 'tl-row', isGroup && 'tl-group'],
        attr: { draggable: ro ? undefined : 'true' },
        style: { paddingLeft: `${row.depth * 1.1 + 0.3}rem` }
      })
      dragByMouseOnly(li)
      li.addEventListener('dragstart', (e) => {
        this.dragged = ref
        e.dataTransfer?.setData('text/plain', `${ref.kind}:${ref.id}`)
        list.addClass('is-dragging')
      })
      li.addEventListener('dragend', () => {
        this.dragged = null
        list.removeClass('is-dragging')
        list.querySelectorAll('.drop-before, .drop-after, .drop-inside').forEach((n) => n.removeClass('drop-before', 'drop-after', 'drop-inside'))
      })
      li.addEventListener('dragover', (e) => {
        const dragged = this.dragged
        if (!dragged) return
        const position = zoneOf(e, li, isGroup)
        li.removeClass('drop-before', 'drop-after', 'drop-inside')
        if (!planDrop(tree, dragged, ref, position)) return
        e.preventDefault()
        li.addClass(`drop-${position}`)
      })
      li.addEventListener('dragleave', () => li.removeClass('drop-before', 'drop-after', 'drop-inside'))
      li.addEventListener('drop', (e) => {
        e.preventDefault()
        const dragged = this.dragged
        const plan = dragged && planDrop(tree, dragged, ref, zoneOf(e, li, isGroup))
        this.dragged = null
        if (dragged && plan) move(dragged, plan.parent, plan.index)
      })

      const active = !this.creating && this.selected !== null && sameRef(this.selected, ref)
      if (active) li.addClass('is-active')
      li.append(
        el('button', { cls: 'zyx-entity-main', title: 'Select', on: { click: () => this.select(ref), contextmenu: (e) => this.rowMenu(e, store, data, tree, row, levels) } }, [
          el('span', { cls: 'order-num', text: String(row.position) }),
          el('span', { cls: 'tl-label', text: label }),
          isGroup ? el('span', { cls: 'muted tl-level', text: ` ${word(row.depth)}` }) : null
        ]),
        el('button', {
          cls: ['clickable-icon', hasNote ? '' : 'zyx-faint'],
          text: '📝',
          title: hasNote ? 'Open the note' : 'Write a note',
          on: { click: () => void this.plugin.notes.openFile(entityPath(store.root, boardId, isGroup ? 'colgroup' : 'timeline', ref.id)) }
        })
      )
      if (!ro) {
        const up = el('button', { cls: 'clickable-icon', text: '↑', title: `Move ${label} up`, on: { click: () => moveWithinSiblings(row, -1) } })
        const down = el('button', { cls: 'clickable-icon', text: '↓', title: `Move ${label} down`, on: { click: () => moveWithinSiblings(row, 1) } })
        up.disabled = row.position === 1
        down.disabled = row.position === row.siblings
        li.append(up, down, el('button', { cls: 'clickable-icon', text: '⋯', title: 'More', on: { click: (e) => this.rowMenu(e, store, data, tree, row, levels) } }))
      }
      list.append(li)
    }
    if (groups.length > 0 && !ro) {
      const rootDrop = el('li', { cls: 'tl-root-drop', text: 'Drop here to move to the top level' })
      rootDrop.addEventListener('dragover', (e) => e.preventDefault())
      rootDrop.addEventListener('drop', (e) => {
        e.preventDefault()
        const dragged = this.dragged
        this.dragged = null
        if (dragged) move(dragged, null)
      })
      list.append(rootDrop)
    }
  }

  /** The right-hand column: the form for what is selected or being created. */
  private drawForm(col: HTMLElement, store: ProjectStore, data: BoardData): void {
    const project = store.snapshot!.project
    const levels = timelineLevelLabels(project)
    const word = (d: number): string => levelLabel(project, d)
    const leafWord = levels[levels.length - 1]
    const boardId = data.board.id
    const tree = buildColumnTree(data.colGroups, data.timeline)
    const group = this.selected?.kind === 'node' ? data.colGroups.find((g) => g.id === this.selected!.id) : undefined
    const unit = this.selected?.kind === 'unit' ? data.timeline.find((u) => u.id === this.selected!.id) : undefined
    if (this.selected && !group && !unit) this.selected = null

    let key: string
    if (this.creating) key = `${boardId}:new-${this.creating.kind}:${this.creating.parent ?? ''}`
    else if (group) key = `${boardId}:node:${group.id}`
    else if (unit) key = `${boardId}:unit:${unit.id}`
    else {
      this.form = null
      col.createEl('p', { cls: 'muted', text: `Select a ${leafWord.toLowerCase()}${levels.length > 1 ? ` or a ${word(0).toLowerCase()}` : ''}, or add a new one.` })
      return
    }
    if (this.form?.key !== key) {
      const formEl = createDiv()
      // The form is kept while its column stays selected, so a button looks the
      // column up when pressed: a rename since then shows in its warning (#133).
      const nowData = (): BoardData => store.board(boardId) ?? data
      const nowGroup = (g: ColumnGroup): ColumnGroup => nowData().colGroups?.find((x) => x.id === g.id) ?? g
      const nowUnit = (u: TimelineUnit): TimelineUnit => nowData().timeline.find((x) => x.id === u.id) ?? u
      const openNote = (kind: 'timeline' | 'colgroup', id: string) => () => void this.plugin.notes.openFile(entityPath(store.root, boardId, kind, id))
      if (this.creating) {
        const { kind, parent } = this.creating
        const label = kind === 'unit' ? leafWord : word(parent ? tree.depthOf({ kind: 'node', id: parent }) + 1 : 0)
        const heading = formEl.createEl('h3', { text: `New ${label.toLowerCase()}` })
        const host = formEl.createDiv()
        const hooks = {
          onSaved: () => this.select(null),
          onCancel: () => this.select(null),
          onLevelWord: (w: string) => heading.setText(`New ${w.toLowerCase()}`)
        }
        if (kind === 'node') renderColumnGroupForm(host, store, boardId, null, parent, hooks)
        else renderTimelineForm(host, store, boardId, null, parent, hooks)
      } else if (group) {
        const depth = tree.depthOf({ kind: 'node', id: group.id })
        const extra = [
          ...(depth + 1 < levels.length - 1 ? [{ text: `+ ${word(depth + 1)} inside`, onClick: () => this.select(null, { kind: 'node', parent: group.id }) }] : []),
          { text: `+ ${leafWord} inside`, onClick: () => this.select(null, { kind: 'unit', parent: group.id }) }
        ]
        renderColumnGroupForm(formEl, store, boardId, group, null, {
          onSaved: () => {},
          onOpenNote: openNote('colgroup', group.id),
          onDelete: () => void this.deleteGroup(store, nowData(), nowGroup(group)),
          extra
        })
      } else if (unit) {
        const depth = tree.depthOf({ kind: 'unit', id: unit.id })
        renderTimelineForm(formEl, store, boardId, unit, null, {
          onSaved: () => {},
          onOpenNote: openNote('timeline', unit.id),
          onDelete: () => void this.deleteUnit(store, boardId, nowUnit(unit)),
          extra:
            depth + 1 < levels.length
              ? [{ text: `Break into ${pluralize(word(depth + 1).toLowerCase())}…`, onClick: () => new WrapModal(this.app, store, boardId, nowUnit(unit), word(depth)).open() }]
              : []
        })
      }
      this.form = { key, el: formEl }
    }
    col.append(this.form.el)
  }

  private async deleteUnit(store: ProjectStore, boardId: string, u: TimelineUnit): Promise<void> {
    const ok = await confirmAction(this.app, {
      title: 'Delete column',
      message: `Delete "${u.label}"? This also removes its column and cards from the board.`,
      cta: 'Delete',
      danger: true
    })
    if (!ok) return
    await store.mutate((root) => api.deleteTimelineUnit(root, boardId, u.id))
    this.select(null)
  }

  private rowMenu(e: MouseEvent, store: ProjectStore, data: BoardData, tree: ColumnTree, row: TreeRow, levels: string[]): void {
    e.preventDefault()
    const project = store.snapshot!.project
    const word = (d: number): string => levelLabel(project, d)
    const boardId = data.board.id
    const forms = this.plugin.forms
    const m = new Menu()
    // Copy path (#37): also on a read-only project.
    const target: LinkTarget = row.item.kind === 'node' ? { kind: 'colgroup', id: row.item.node.id } : { kind: 'column', id: row.item.unit.id }
    addLinkItems(m, (how) => void this.plugin.links.copyLink(store.root, boardId, target, how))
    if (store.readOnly) {
      m.showAtMouseEvent(e)
      return
    }
    m.addSeparator()
    if (row.item.kind === 'node') {
      const g = row.item.node
      m.addItem((i) => i.setTitle('Edit…').setIcon('pencil').onClick(() => forms.colgroup(store, boardId, g, null)))
      if (row.depth + 1 < levels.length - 1) m.addItem((i) => i.setTitle(`Add ${word(row.depth + 1).toLowerCase()} inside…`).setIcon('plus').onClick(() => forms.colgroup(store, boardId, null, g.id)))
      m.addItem((i) => i.setTitle(`Add ${levels[levels.length - 1].toLowerCase()} inside…`).setIcon('plus').onClick(() => forms.timeline(store, boardId, null, g.id)))
      m.addSeparator()
      m.addItem((i) => i.setTitle('Delete…').setIcon('trash').setWarning(true).onClick(() => void this.deleteGroup(store, data, g)))
    } else {
      const u = row.item.unit
      m.addItem((i) => i.setTitle('Edit…').setIcon('pencil').onClick(() => forms.timeline(store, boardId, u, null)))
      const depth = tree.depthOf({ kind: 'unit', id: u.id })
      if (depth + 1 < levels.length) {
        m.addItem((i) => i.setTitle(`Break into ${pluralize(word(depth + 1).toLowerCase())}…`).setIcon('split').onClick(() => new WrapModal(this.app, store, boardId, u, word(depth)).open()))
      }
      m.addSeparator()
      m.addItem((i) =>
        i
          .setTitle('Delete…')
          .setIcon('trash')
          .setWarning(true)
          .onClick(async () => {
            const ok = await confirmAction(this.app, {
              title: 'Delete column',
              message: `Delete "${u.label}"? This also removes its column and cards from the board.`,
              cta: 'Delete',
              danger: true
            })
            if (ok) await store.mutate((root) => api.deleteTimelineUnit(root, boardId, u.id))
          })
      )
    }
    m.showAtMouseEvent(e)
  }

  /** A group with things inside lists them first (StoryLine's DeleteGroupModal). */
  private async deleteGroup(store: ProjectStore, data: BoardData, group: ColumnGroup): Promise<void> {
    const descendants = collectColumnDescendants(data.colGroups, data.timeline, group.id)
    let message = `Delete "${group.label}"?`
    if (descendants.length > 0) {
      const nodes = descendants.filter((d) => d.kind === 'node').length
      const units = descendants.filter((d) => d.kind === 'unit').length
      const withNotes = descendants.filter((d) => (d.kind === 'node' ? d.node.hasNote : d.unit.hasNote)).length + (group.hasNote ? 1 : 0)
      const parts = [nodes ? `${nodes} group${nodes === 1 ? '' : 's'}` : null, units ? `${units} column${units === 1 ? '' : 's'}` : null].filter(Boolean)
      message =
        `This also deletes ${parts.join(' and ')} inside it` +
        (withNotes > 0 ? `, and ${withNotes} note${withNotes === 1 ? '' : 's'} written on them` : '') +
        `. The cards on those columns are removed from the board. This can’t be undone.\n\n` +
        descendants.map((d) => `${'  '.repeat(d.depth)}${d.kind === 'node' ? d.node.label : d.unit.label}`).join('\n')
    }
    const ok = await confirmAction(this.app, {
      title: `Delete “${group.label}”?`,
      message,
      cta: descendants.length ? 'Delete everything' : 'Delete',
      danger: true
    })
    if (!ok) return
    await store.mutate((root) => api.deleteColumnGroup(root, data.board.id, group.id))
    this.select(null)
  }
}

/** Break a column into smaller parts (StoryLine's WrapColumnModal). */
class WrapModal extends Modal {
  constructor(
    app: App,
    private readonly store: ProjectStore,
    private readonly boardId: string,
    private readonly unit: TimelineUnit,
    private readonly groupWord: string
  ) {
    super(app)
  }
  override onOpen(): void {
    this.modalEl.addClass('zyx-plot', 'zyx-form')
    const { unit, groupWord } = this
    this.setTitle(`Break “${unit.label}” into smaller parts`)
    this.contentEl.createEl('p', {
      cls: 'muted',
      text: `A new ${groupWord.toLowerCase()} takes this column’s place, and “${unit.label}” moves inside it. Its cards and note stay with it.`
    })
    let label = unit.label
    let moveNote = true
    new Setting(this.contentEl).setName(`New ${groupWord.toLowerCase()} name`).addText((t) => t.setValue(label).onChange((v) => (label = v)))
    if (unit.hasNote) new Setting(this.contentEl).setName(`Move the note up to the new ${groupWord.toLowerCase()}`).addToggle((t) => t.setValue(true).onChange((v) => (moveNote = v)))
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText('Break up')
          .setCta()
          .onClick(async () => {
            if (!label.trim()) return
            this.close()
            await this.store.mutate((root) => api.wrapColumnInGroup(root, this.boardId, unit.id, label.trim(), unit.hasNote ? moveNote : false))
          })
      )
  }
  override onClose(): void {
    this.contentEl.empty()
  }
}
