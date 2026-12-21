import { Component, MarkdownRenderer, Menu } from 'obsidian'
import type { BoardData } from '@shared/ipc'
import type { Place } from '@shared/types'
import { isEmptyEntityBody } from '@shared/entityBody'
import { deletePlaceMessage, placeIcon, placeUses, sortedPlaces, type PlaceUse } from '@shared/places'
import { api } from '../../storyline/preload'
import type { ProjectStore } from '../store'
import { renderPlaceForm } from '../forms'
import { entityPath, wireLinks } from '../notes'
import { el } from '../ui/dom'
import { confirmAction } from '../ui/prompt'
import { ProjectView } from './projectView'

export const PLACES_VIEW = 'zyx-plot-places'

/**
 * The Places tab (#115): where cards happen. Laid out as the Characters tab:
 * the list, the selected place's name and icon, and its note. Places are the
 * project's, so there is no board to pick.
 */
export class PlacesView extends ProjectView {
  protected readonly title = 'places'
  protected readonly navTab = 'places' as const
  protected override readonly perBoard = false
  private query = ''
  private selectedId: string | null = null
  private creating = false
  /** The form is kept across refreshes so typing isn't lost when the project reloads. */
  private form: { key: string; el: HTMLElement } | null = null
  private notesOwner: Component | null = null

  getViewType(): string {
    return PLACES_VIEW
  }
  override getIcon(): string {
    return 'map-pin'
  }

  private select(id: string | null, creating = false): void {
    this.selectedId = id
    this.creating = creating
    this.form = null
    this.refresh()
  }

  protected draw(container: HTMLElement, store: ProjectStore, data: BoardData): void {
    const snapshot = store.snapshot
    if (!snapshot) return
    const places = sortedPlaces(snapshot.places)
    const uses = placeUses(snapshot)
    const selected = this.creating ? null : (places.find((p) => p.id === this.selectedId) ?? null)
    if (!selected) this.selectedId = null

    const layout = container.createDiv({ cls: 'editor-layout character-layout places-layout' })
    this.drawList(layout.createEl('aside', { cls: 'entity-list' }), store, data, places, uses)

    const formCol = layout.createEl('section', { cls: 'entity-form' })
    if (!this.creating && !selected) {
      this.form = null
      formCol.createEl('p', {
        cls: 'muted',
        text: places.length === 0 ? 'Places say where your cards happen: a house, a city, a ship. Every board shares them.' : 'Select a place or add a new one.'
      })
    } else {
      // The name and icon are in the key: a change made outside the form redraws it.
      const key = selected ? `${selected.id}\n${selected.name}\n${selected.icon ?? ''}` : ''
      if (this.form?.key !== key) {
        const formEl = createDiv()
        renderPlaceForm(formEl, store, selected, {
          onSaved: (id) => this.select(id),
          onCancel: selected ? undefined : () => this.select(null),
          onDelete: selected ? () => void this.deletePlace(store, selected) : undefined,
          autofocus: !selected
        })
        this.form = { key, el: formEl }
      }
      formCol.append(this.form.el)
    }

    const notesCol = layout.createEl('section', { cls: 'character-notes' })
    if (selected) this.drawNotes(notesCol, store, data.board.id, selected)
  }

  private drawList(list: HTMLElement, store: ProjectStore, data: BoardData, places: Place[], uses: Map<string, PlaceUse>): void {
    const head = list.createDiv({ cls: 'entity-list-head' })
    head.createEl('h2', { text: 'Places' })
    const add = head.createDiv({ cls: 'entity-list-actions' }).createEl('button', { text: '+ Place' })
    add.disabled = store.readOnly
    add.addEventListener('click', () => this.select(null, true))

    const search = list.createEl('input', { cls: 'search', attr: { type: 'search', placeholder: 'Search places…' } })
    search.value = this.query
    const ul = list.createEl('ul')
    const drawItems = (): void => {
      ul.empty()
      const q = this.query.trim().toLowerCase()
      const shown = places.filter((p) => !q || p.name.toLowerCase().includes(q))
      if (shown.length === 0) {
        ul.append(el('p', { cls: 'muted', text: places.length === 0 ? 'No places yet.' : 'No place matches this search.' }))
        return
      }
      for (const p of shown) {
        const cards = uses.get(p.id)?.cards ?? 0
        ul.append(
          el('li', {}, [
            el('button', { cls: ['entity-row', p.id === this.selectedId && 'active'], on: { click: () => this.select(p.id), contextmenu: (e) => this.placeMenu(e, store, data.board.id, p) } }, [
              el('span', { cls: 'place-icon', text: placeIcon(p) }),
              el('span', { text: p.name }),
              p.hasNote ? el('span', { cls: 'entity-note-icon', text: '📝', title: `${p.name} has a note` }) : null,
              el('span', { cls: 'muted small', text: String(cards), title: cards === 1 ? '1 card happens here' : `${cards} cards happen here` })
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

  private placeMenu(e: MouseEvent, store: ProjectStore, boardId: string, p: Place): void {
    e.preventDefault()
    const m = new Menu()
    m.addItem((i) => i.setTitle('Open note').setIcon('file-text').onClick(() => this.plugin.notes.openEntity(store, boardId, 'place', p.id)))
    if (!store.readOnly) {
      m.addSeparator()
      m.addItem((i) => i.setTitle('Delete…').setIcon('trash').setWarning(true).onClick(() => void this.deletePlace(store, p)))
    }
    m.showAtMouseEvent(e)
  }

  /** The place's note: its file's body, rendered; Edit opens it in Obsidian beside this tab. */
  private drawNotes(col: HTMLElement, store: ProjectStore, boardId: string, p: Place): void {
    const path = entityPath(store.root, boardId, 'place', p.id)
    const head = col.createDiv({ cls: 'character-notes-head' })
    head.createEl('h2', { text: 'Notes' })
    const edit = head.createEl('button', { text: p.hasNote ? 'Edit note' : 'Write a note' })
    edit.disabled = store.readOnly
    edit.addEventListener('click', () => void this.plugin.notes.openFile(path))
    const body = col.createDiv({ cls: 'character-notes-body markdown-rendered' })
    wireLinks(body, (linktext, newTab) => this.plugin.notes.followLink(store, boardId, linktext, path, newTab))
    if (this.notesOwner) this.removeChild(this.notesOwner)
    const owner = new Component()
    this.notesOwner = this.addChild(owner)
    api
      .getEntityBody(store.root, boardId, 'place', p.id)
      .then(async (md) => {
        if (isEmptyEntityBody(md)) {
          body.createEl('p', { cls: 'muted', text: `No note for ${p.name} yet. “Write a note” opens its file in Obsidian.` })
          return
        }
        await MarkdownRenderer.render(this.app, md, body, path, owner)
      })
      .catch((err) => body.setText(`Could not read the note: ${err instanceof Error ? err.message : String(err)}`))
  }

  /** Its cards stay and lose the place; its note goes to the trash. */
  private async deletePlace(store: ProjectStore, p: Place): Promise<void> {
    const snapshot = store.snapshot
    if (!snapshot) return
    const ok = await confirmAction(this.app, {
      title: 'Delete place',
      message: deletePlaceMessage(p, placeUses(snapshot).get(p.id)),
      cta: 'Delete place',
      danger: true
    })
    if (!ok) return
    await store.mutate((root) => api.deletePlace(root, p.id))
    if (this.selectedId === p.id) this.select(null)
  }
}
