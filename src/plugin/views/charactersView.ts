import { App, Component, FuzzySuggestModal, MarkdownRenderer, Menu, Notice, setIcon } from 'obsidian'
import type { BoardData } from '@shared/ipc'
import type { Character } from '@shared/types'
import { isCalendarRow, isPlotRow } from '@shared/types'
import { buildGraph } from '@shared/graph'
import { viewMembers } from '@shared/selection'
import { rowLabel } from '@shared/project'
import { isEmptyEntityBody } from '@shared/entityBody'
import { pluralize } from '@renderer/lib/text'
import { boardMembers } from '@renderer/components/board/grid-utils'
import { api } from '../../storyline/preload'
import type { ProjectStore } from '../store'
import { confirmAction } from '../ui/prompt'
import { el } from '../ui/dom'
import { renderCharacterForm } from '../forms'
import { entityPath, wireLinks } from '../notes'
import { ProjectView } from './projectView'
import { addLinkItems } from '../ui/linkMenu'
import { addBoardMember, removeBoardMember } from '@renderer/components/board/grid-utils'
import { deleteEverywhereMessage, isMember, removeBlocked } from '../membership'
import { lower, words, type Words } from '../words'
import { normalize } from '@main/data/paths'
import { DEFAULT_SORT, sectionOf, sortCharacters, sortKeys, type CharacterSort, type SortKey } from '../../core/characterSort'

export const CHARACTERS_VIEW = 'zyx-plot-characters'

type Where = 'all' | 'board' | 'tree' | 'reference'
const whereFilters = (w: Words): { key: Where; label: string; hint: string }[] => [
  { key: 'all', label: 'Whole project', hint: `Every ${lower(w.row)} in the project` },
  { key: 'board', label: 'On this board', hint: 'Rows on this board' },
  { key: 'tree', label: 'On a tree', hint: 'On at least one family tree' },
  { key: 'reference', label: 'Reference', hint: 'Neither on the board nor on a tree' }
]

/** #60: which kind of row: people, planning threads, or calendar rows (periods). */
type Kind = 'any' | 'character' | 'plot' | 'calendar'
const kindFilters = (w: Words): { key: Kind; label: string; hint: string }[] => [
  { key: 'any', label: 'Every kind', hint: `${w.rows}, plot rows and calendar rows` },
  { key: 'character', label: w.rows, hint: 'Rows that aren’t plot or calendar rows' },
  { key: 'plot', label: 'Plot', hint: 'Planning threads' },
  { key: 'calendar', label: 'Calendar', hint: 'Calendar rows: eras, books, wars' }
]
const kindOf = (c: Character): Exclude<Kind, 'any'> => (isCalendarRow(c) ? 'calendar' : isPlotRow(c) ? 'plot' : 'character')

/**
 * StoryLine's Characters tab (CharacterEditor.tsx): three columns — the list,
 * the selected character's properties, and their note (the file's body).
 * "Edit note" opens the character file as a normal Obsidian note in a tab on
 * the right, beside this one.
 */
export class CharactersView extends ProjectView {
  /** The tab's name: the project's Row label, plural (#94). */
  protected get title(): string {
    return lower(this.words().rows)
  }
  protected readonly navTab = 'characters' as const
  private words(): Words {
    return words(this.store?.snapshot?.project)
  }
  private query = ''
  private where: Where = 'all'
  private kind: Kind = 'any'
  private selectedId: string | null = null
  private creating = false
  /** The form is kept across refreshes so typing isn't lost when the project reloads. */
  private form: { key: string; el: HTMLElement } | null = null
  private notesOwner: Component | null = null

  getViewType(): string {
    return CHARACTERS_VIEW
  }
  override getIcon(): string {
    return 'users'
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), characterId: this.selectedId }
  }
  override async setState(state: { root?: string; boardId?: string | null; characterId?: string | null }, result: Parameters<ProjectView['setState']>[1]): Promise<void> {
    if (typeof state.characterId === 'string') this.selectedId = state.characterId
    await super.setState(state, result)
  }

  /** Right-click a character in the list: copy a link to them (#37). */
  private characterMenu(e: MouseEvent, store: ProjectStore, data: BoardData, c: Character): void {
    e.preventDefault()
    const m = new Menu()
    m.addItem((i) => i.setTitle('Open note').setIcon('file-text').onClick(() => this.plugin.notes.openEntity(store, data.board.id, 'character', c.id)))
    if (!store.readOnly) {
      m.addSeparator()
      const on = isMember(data.board, c.id)
      m.addItem((i) =>
        i
          .setTitle(on ? 'Remove from this board' : 'Add to this board')
          .setIcon(on ? 'user-minus' : 'user-plus')
          .onClick(() => (on ? this.removeFromBoard(store, data, c) : this.addToBoard(store, data, c)))
      )
      m.addItem((i) =>
        i
          .setTitle('Merge into…')
          .setIcon('merge')
          .onClick(() => this.mergeInto(store, data, c))
      )
    }
    m.addSeparator()
    addLinkItems(m, (how) => void this.plugin.links.copyLink(store.root, data.board.id, { kind: 'character', id: c.id }, how))
    m.showAtMouseEvent(e)
  }

  private select(id: string | null, creating = false): void {
    this.selectedId = id
    this.creating = creating
    this.app.workspace.requestSaveLayout()
    this.refresh()
  }

  protected draw(container: HTMLElement, store: ProjectStore, data: BoardData): void {
    const characters = data.characters
    const selected = characters.find((c) => c.id === this.selectedId) ?? null
    if (this.selectedId && !selected) this.selectedId = null

    const layout = container.createDiv({ cls: 'editor-layout character-layout' })
    this.drawList(layout.createEl('aside', { cls: 'entity-list' }), store, data)

    const formCol = layout.createEl('section', { cls: 'entity-form' })
    const editing = this.creating || selected !== null
    if (!editing) {
      this.form = null
      formCol.createEl('p', { cls: 'muted', text: `Select a ${lower(this.words().row)} or add a new one.` })
    } else {
      const key = `${data.board.id}:${this.creating ? 'new' : selected!.id}`
      if (this.form?.key !== key) {
        const formEl = createDiv()
        renderCharacterForm(formEl, store, data.board.id, this.creating ? null : selected, false, {
          onSaved: () => {
            // A new character goes back to "nothing selected", as in StoryLine;
            // a rename may have changed the id, so look it up by name.
            if (this.creating) this.select(null)
            else if (!store.board(data.board.id)?.characters.some((c) => c.id === this.selectedId)) this.select(null)
          },
          onCancel: this.creating ? () => this.select(null) : undefined,
          // Looked up when pressed: the form is kept, and a rename since then shows in the warning (#133).
          onDelete: selected ? () => void this.deleteCharacter(store, data.board.id, store.board(data.board.id)?.characters.find((c) => c.id === selected.id) ?? selected) : undefined
        })
        this.form = { key, el: formEl }
      }
      if (selected && !this.creating) this.drawMembership(formCol, store, data, selected)
      formCol.append(this.form.el)
    }

    const notesCol = layout.createEl('section', { cls: 'character-notes' })
    if (selected && !this.creating) this.drawNotes(notesCol, store, data.board.id, selected)
  }

  private drawList(list: HTMLElement, store: ProjectStore, data: BoardData): void {
    const characters = data.characters
    const ro = store.readOnly
    const word = store.snapshot ? rowLabel(store.snapshot.project) : 'Character'
    const w = words(store.snapshot?.project)
    const onBoard = new Set(boardMembers(data.board, characters).map((c) => c.id))
    const onTree = new Set<string>()
    const graph = buildGraph(characters)
    for (const view of data.views) for (const id of viewMembers(graph, view)) onTree.add(id)
    const counts = { all: characters.length, board: 0, tree: 0, reference: 0 }
    for (const c of characters) {
      const b = onBoard.has(c.id)
      const t = onTree.has(c.id)
      if (b) counts.board++
      if (t) counts.tree++
      if (!b && !t) counts.reference++
    }

    const head = list.createDiv({ cls: 'entity-list-head' })
    const title = head.createDiv({ cls: 'entity-list-title' })
    title.createEl('h2', { text: pluralize(word) })
    // #60: only worth filtering by once the board has rows that aren't people.
    const mixed = characters.some(isPlotRow)
    // #185: search, filters and sorting are folded away until asked for. A filter
    // still on while they are hidden colours the button, so nobody seems missing.
    const open = this.plugin.prefs.characterFilters
    const filtering = this.query.trim() !== '' || this.where !== 'all' || (mixed && this.kind !== 'any')
    const label = open ? 'Hide filters' : filtering ? `Show filters (some ${lower(w.rows)} are hidden)` : 'Show filters'
    const toggle = title.createEl('button', {
      cls: ['clickable-icon', 'entity-filter-toggle', ...(open || filtering ? ['is-active'] : [])],
      attr: { 'aria-label': label, 'aria-expanded': String(open) }
    })
    setIcon(toggle, 'list-filter')
    toggle.addEventListener('click', () => {
      this.plugin.prefs.characterFilters = !open
      void this.plugin.saveSettings()
      this.refresh()
    })
    const actions = head.createDiv({ cls: 'entity-list-actions' })
    const add = actions.createEl('button', { text: '+ Add' })
    add.disabled = ro
    add.addEventListener('click', () => this.select(null, true))
    const many = actions.createEl('button', { text: '+ Add multiple' })
    many.disabled = ro
    many.addEventListener('click', () => this.plugin.forms.addCharacters(store, data.board.id))

    const filters = list.createDiv({ cls: ['entity-filters', ...(open ? [] : ['zyx-hidden'])] })
    const search = filters.createEl('input', { cls: 'search', attr: { type: 'search', placeholder: `Search ${pluralize(word).toLowerCase()}…` } })
    search.value = this.query
    const chips = filters.createDiv({ cls: 'tag-filter' })
    for (const f of whereFilters(words(store.snapshot?.project))) {
      chips.append(
        el('button', {
          cls: ['tag-chip', this.where === f.key && 'is-active'],
          text: `${f.label} (${counts[f.key]})`,
          title: f.hint,
          on: {
            click: () => {
              this.where = f.key
              this.refresh()
            }
          }
        })
      )
    }
    if (mixed) {
      const kinds = filters.createDiv({ cls: 'tag-filter' })
      const kindCount = (k: Kind): number => (k === 'any' ? characters.length : characters.filter((c) => kindOf(c) === k).length)
      for (const k of kindFilters(words(store.snapshot?.project))) {
        kinds.append(
          el('button', {
            cls: ['tag-chip', this.kind === k.key && 'is-active'],
            text: `${k.label} (${kindCount(k.key)})`,
            title: k.hint,
            on: {
              click: () => {
                this.kind = k.key
                this.refresh()
              }
            }
          })
        )
      }
    }
    // #159: sort by a first key, then a second within it; remembered per project on this device.
    const sortKey = normalize(store.root)
    const sort = this.plugin.prefs.characterSort[sortKey] ?? DEFAULT_SORT
    const keys = sortKeys(characters)
    const labelOf = (k: SortKey): string => keys.find((x) => x.key === k)?.label ?? k.replace(/^custom:/, '')
    const setSort = (next: CharacterSort): void => {
      if (next.first === DEFAULT_SORT.first && next.then === DEFAULT_SORT.then) delete this.plugin.prefs.characterSort[sortKey]
      else this.plugin.prefs.characterSort[sortKey] = next
      void this.plugin.saveSettings()
      this.refresh()
    }
    const picker = (label: string, value: SortKey, onPick: (k: SortKey) => void): HTMLElement => {
      const select = el('select', { cls: 'dropdown', attr: { 'aria-label': label } })
      const options = keys.some((k) => k.key === value) ? keys : [...keys, { key: value, label: labelOf(value) }]
      for (const k of options) select.append(el('option', { text: k.label, attr: { value: k.key } }))
      select.value = value
      select.addEventListener('change', () => onPick(select.value as SortKey))
      return el('label', { cls: 'entity-sort-pick' }, [el('span', { cls: 'muted small', text: label }), select])
    }
    filters.append(
      el('div', { cls: 'entity-sort' }, [
        picker('Sort by', sort.first, (k) => setSort({ ...sort, first: k })),
        picker('then by', sort.then, (k) => setSort({ ...sort, then: k }))
      ])
    )
    const ctx = { calendars: store.calendars, rows: w.rows }

    const ul = list.createEl('ul')
    const matches = (c: Character): boolean => {
      if (mixed && this.kind !== 'any' && kindOf(c) !== this.kind) return false
      const b = onBoard.has(c.id)
      const t = onTree.has(c.id)
      if (this.where === 'board' && !b) return false
      if (this.where === 'tree' && !t) return false
      if (this.where === 'reference' && (b || t)) return false
      const q = this.query.trim().toLowerCase()
      return !q || c.name.toLowerCase().includes(q)
    }
    const drawItems = (): void => {
      ul.empty()
      const shown = sortCharacters(characters.filter(matches), sort, ctx)
      if (shown.length === 0) {
        ul.append(
          el('p', {
            cls: 'muted',
            text: characters.length === 0 ? `No ${lower(w.rows)} yet.` : this.where === 'reference' ? `Every ${lower(w.row)} is on the board or a tree.` : `No ${lower(w.row)} matches this filter.`
          })
        )
        return
      }
      // A heading each time the first key's value changes (#159): "Researchers", "No group".
      let section: string | null = null
      for (const c of shown) {
        const head = sectionOf(c, sort.first, ctx, labelOf(sort.first))
        if (head !== null && head !== section) ul.append(el('li', { cls: 'entity-section', text: head }))
        section = head
        ul.append(
          el('li', {}, [
            el('button', { cls: ['entity-row', c.id === this.selectedId && !this.creating && 'active'], on: { click: () => this.select(c.id), contextmenu: (e) => this.characterMenu(e, store, data, c) } }, [
              el('span', { cls: 'swatch', style: { background: c.colour } }),
              el('span', { text: c.name }),
              c.hasNote ? el('span', { cls: 'entity-note-icon', text: '📝', title: `${c.name} has a note` }) : null,
              !onBoard.has(c.id) && !onTree.has(c.id) ? el('span', { cls: 'muted small', text: 'ref', title: 'Not on the board or any tree' }) : null
            ])
          ])
        )
      }
    }
    search.addEventListener('input', () => {
      this.query = search.value
      drawItems()
    })
    drawItems()
  }

  /** The character's note: their file's body, rendered; Edit opens it in Obsidian beside this tab. */
  private drawNotes(col: HTMLElement, store: ProjectStore, boardId: string, c: Character): void {
    const path = entityPath(store.root, boardId, 'character', c.id)
    const head = col.createDiv({ cls: 'character-notes-head' })
    head.createEl('h2', { text: 'Notes' })
    const edit = head.createEl('button', { text: c.hasNote ? 'Edit note' : 'Write a note' })
    edit.disabled = store.readOnly
    edit.addEventListener('click', () => void this.plugin.notes.openFile(path))
    const body = col.createDiv({ cls: 'character-notes-body markdown-rendered' })
    wireLinks(body, (linktext, newTab) => this.plugin.notes.followLink(store, boardId, linktext, path, newTab))
    if (this.notesOwner) this.removeChild(this.notesOwner)
    const owner = new Component()
    this.notesOwner = this.addChild(owner)
    api
      .getEntityBody(store.root, boardId, 'character', c.id)
      .then(async (md) => {
        if (isEmptyEntityBody(md)) {
          body.createEl('p', { cls: 'muted', text: `No note for ${c.name} yet. “Write a note” opens their file in Obsidian.` })
          return
        }
        await MarkdownRenderer.render(this.app, md, body, path, owner)
      })
      .catch((err) => body.setText(`Could not read the note: ${err instanceof Error ? err.message : String(err)}`))
  }

  /**
   * Zyx Plot #84: whether the selected character is a row on this board, with the
   * action that changes it. The character is the project's (#83): taking them off
   * a board never deletes them.
   */
  private drawMembership(col: HTMLElement, store: ProjectStore, data: BoardData, c: Character): void {
    const on = isMember(data.board, c.id)
    const line = col.createDiv({ cls: 'character-membership setting-item-description' })
    line.createSpan({ text: on ? `On the board “${data.board.name}”. ` : `Not on the board “${data.board.name}”. ` })
    const btn = line.createEl('button', { text: on ? 'Remove from this board' : 'Add to this board' })
    btn.disabled = store.readOnly
    btn.addEventListener('click', () => (on ? this.removeFromBoard(store, data, c) : this.addToBoard(store, data, c)))
  }

  private addToBoard(store: ProjectStore, data: BoardData, c: Character): void {
    void store.mutate((root) => api.saveBoard(root, addBoardMember(data.board, data.characters, c.id)))
  }

  /** Blocked while the row has cards here (#84): those are moved or deleted first. */
  private removeFromBoard(store: ProjectStore, data: BoardData, c: Character): void {
    const word = store.snapshot ? rowLabel(store.snapshot.project).toLowerCase() : 'row'
    const blocked = removeBlocked(data.board, c, word)
    if (blocked) {
      new Notice(blocked, 8000)
      return
    }
    void store.mutate((root) => api.saveBoard(root, removeBoardMember(data.board, data.characters, c.id)))
  }

  /**
   * Merge duplicates (#88): `drop` (the one right-clicked) folds into the one
   * picked, which keeps its id and fields. Used after the schema 5 upgrade, which
   * renames rather than merges two boards' characters that shared an id.
   */
  private mergeInto(store: ProjectStore, data: BoardData, drop: Character): void {
    const others = data.characters.filter((c) => c.id !== drop.id)
    if (others.length === 0) return
    new PickCharacterModal(this.app, others, `Merge ${drop.name} into…`, (keep) => {
      void confirmAction(this.app, {
        title: `Merge ${lower(this.words().rows)}`,
        message:
          `Merge “${drop.name}” into “${keep.name}”?\n\n` +
          `${keep.name} keeps their id and fields; a field they leave empty is filled from ${drop.name}. ` +
          `${drop.name}’s cards, board places, groups, family links and tree positions move to ${keep.name}, ` +
          `and ${drop.name}’s note is added to the end of ${keep.name}’s. Then ${drop.name} is deleted. This can’t be undone.`,
        cta: 'Merge',
        danger: true
      }).then(async (ok) => {
        if (!ok) return
        await store.mutate((root) => api.mergeCharacters(root, keep.id, drop.id))
        this.select(keep.id)
      })
    }).open()
  }

  /** Delete everywhere (#84): the file, and the character's cards and rows on every board. */
  private async deleteCharacter(store: ProjectStore, boardId: string, c: Character): Promise<void> {
    const snapshot = store.snapshot
    if (!snapshot) return
    const ok = await confirmAction(this.app, {
      title: 'Delete everywhere',
      message: deleteEverywhereMessage(snapshot, c),
      cta: 'Delete everywhere',
      danger: true
    })
    if (!ok) return
    await store.mutate((root) => api.deleteCharacter(root, boardId, c.id))
    this.select(null)
  }
}

/** Pick one character by name (Merge into…, #88). */
class PickCharacterModal extends FuzzySuggestModal<Character> {
  constructor(
    app: App,
    private readonly characters: Character[],
    placeholder: string,
    private readonly onPick: (c: Character) => void
  ) {
    super(app)
    this.setPlaceholder(placeholder)
  }
  getItems(): Character[] {
    return this.characters
  }
  getItemText(c: Character): string {
    return c.name === c.id ? c.name : `${c.name} (${c.id})`
  }
  onChooseItem(c: Character): void {
    this.onPick(c)
  }
}
