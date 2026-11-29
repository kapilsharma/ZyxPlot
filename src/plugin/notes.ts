import { App, Component, MarkdownRenderer, Modal, Notice, Setting, TFile, WorkspaceLeaf, normalizePath } from 'obsidian'
import type { Note } from '@shared/types'
import type { EntityBodyKind } from '@shared/ipc'
import { cardStatuses, findCardStatus } from '@shared/cardStatus'
import { PROGRESS_STEPS } from '@shared/cardProgress'
import { isImageAsset } from '@shared/assets'
import { join } from '@main/data/paths'
import { api } from '../storyline/preload'
import type { ProjectStore } from './store'
import { askText } from './ui/prompt'

/** Vault path of a note or entity file inside a project. */
export function entityPath(root: string, boardId: string, kind: 'note' | EntityBodyKind, id: string): string {
  const folder = kind === 'note' ? 'notes' : kind === 'character' ? 'characters' : kind === 'timeline' ? 'timeline' : 'colgroups'
  return normalizePath(join(root, 'boards', boardId, folder, `${id}.md`))
}

/**
 * Opening notes from the board, in the two ways StoryLine offers (#83):
 *  - `popup`: a read-only preview (StoryLine's NotePopup), with Edit opening
 *    the file in Obsidian;
 *  - `panel`: the file opens in an Obsidian tab beside the board, edited with
 *    Obsidian's own editor (replaces StoryLine's side panel).
 */
export class NoteOpener {
  private sideLeaf: WorkspaceLeaf | null = null
  /** The tab that was active when the side note opened (the board), to return to on close. */
  private origin: WorkspaceLeaf | null = null

  constructor(
    private readonly app: App,
    private readonly mode: () => 'popup' | 'panel'
  ) {}

  private isOpen(leaf: WorkspaceLeaf | null): leaf is WorkspaceLeaf {
    if (!leaf) return false
    let alive = false
    this.app.workspace.iterateAllLeaves((l) => {
      if (l === leaf) alive = true
    })
    return alive
  }

  /** The side note tab Zyx Plot opened, if it is still open. */
  get openSideLeaf(): WorkspaceLeaf | null {
    return this.isOpen(this.sideLeaf) ? this.sideLeaf : null
  }

  /**
   * Close the side note (StoryLine: Escape closes the side panel) and give focus
   * back to the board it was opened from. Only ever closes the tab Zyx Plot
   * opened. Obsidian saves notes as you type, so nothing is lost.
   */
  closeSide(): boolean {
    const leaf = this.openSideLeaf
    if (!leaf) return false
    leaf.detach()
    this.sideLeaf = null
    if (this.isOpen(this.origin)) this.app.workspace.setActiveLeaf(this.origin, { focus: true })
    this.origin = null
    return true
  }

  /** Open a file in the tab beside the board (reused), or a new tab. */
  async openFile(path: string, beside = true): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path)
    if (!(file instanceof TFile)) {
      new Notice(`File not found: ${path}`)
      return
    }
    let leaf: WorkspaceLeaf
    if (beside) {
      const current = this.app.workspace.getMostRecentLeaf()
      if (current && current !== this.sideLeaf) this.origin = current
      leaf = this.openSideLeaf ?? this.app.workspace.getLeaf('split', 'vertical')
      this.sideLeaf = leaf
    } else {
      leaf = this.app.workspace.getLeaf('tab')
    }
    await leaf.openFile(file)
    this.app.workspace.setActiveLeaf(leaf, { focus: true })
  }

  openNote(store: ProjectStore, boardId: string, noteId: string): void {
    const path = entityPath(store.root, boardId, 'note', noteId)
    if (this.mode() === 'panel') void this.openFile(path)
    else new NotePopup(this.app, store, boardId, noteId, this).open()
  }

  openEntity(store: ProjectStore, boardId: string, kind: EntityBodyKind, id: string): void {
    const path = entityPath(store.root, boardId, kind, id)
    if (this.mode() === 'panel') void this.openFile(path)
    else new EntityPopup(this.app, store, boardId, kind, id, this).open()
  }
}

/** Render Markdown with Obsidian's renderer into `el`. */
async function renderMarkdown(app: App, markdown: string, el: HTMLElement, sourcePath: string, owner: Component): Promise<void> {
  el.empty()
  if (!markdown.trim()) {
    el.createEl('p', { cls: 'muted', text: 'No note yet.' })
    return
  }
  await MarkdownRenderer.render(app, markdown, el, sourcePath, owner)
}

/** The read-only note popup (port of StoryLine's NotePopup). */
class NotePopup extends Modal {
  private owner = new Component()
  constructor(
    app: App,
    private readonly store: ProjectStore,
    private readonly boardId: string,
    private readonly noteId: string,
    private readonly opener: NoteOpener
  ) {
    super(app)
  }

  override async onOpen(): Promise<void> {
    this.modalEl.addClass('zyx-plot', 'zyx-note-popup')
    this.owner.load()
    await this.draw()
  }

  private async draw(): Promise<void> {
    const { contentEl, store, boardId, noteId } = this
    contentEl.empty()
    let note: Note
    try {
      note = await api.getNote(store.root, boardId, noteId)
    } catch (err) {
      contentEl.createEl('p', { text: `Could not read the note: ${err instanceof Error ? err.message : String(err)}` })
      return
    }
    const path = entityPath(store.root, boardId, 'note', noteId)
    this.setTitle(note.title)
    const ro = store.readOnly
    const project = store.snapshot?.project
    const statuses = project ? cardStatuses(project) : []

    const save = async (patch: Partial<Note>): Promise<void> => {
      const full = await api.getNote(store.root, boardId, noteId)
      await store.mutate((root) => api.saveNote(root, boardId, { ...full, ...patch }))
      await this.draw()
    }

    const meta = new Setting(contentEl).setClass('zyx-note-meta')
    const unknown = note.status !== undefined && !findCardStatus(statuses, note.status)
    if (statuses.length > 0 || unknown) {
      meta.addDropdown((d) => {
        d.addOption('', '— No status —')
        for (const s of statuses) d.addOption(s.id, `${s.icon} ${s.label}`)
        if (unknown && note.status) d.addOption(note.status, `${note.status} (no longer defined)`)
        d.setValue(note.status ?? '')
          .setDisabled(ro)
          .onChange((v) => void save({ status: v || undefined }))
      })
    }
    meta.addDropdown((d) => {
      d.addOption('', '— % complete —')
      for (const p of PROGRESS_STEPS) d.addOption(String(p), `${p}%`)
      if (note.progress !== undefined && !PROGRESS_STEPS.includes(note.progress)) d.addOption(String(note.progress), `${note.progress}%`)
      d.setValue(note.progress === undefined ? '' : String(note.progress))
        .setDisabled(ro)
        .onChange((v) => void save({ progress: v === '' ? undefined : Number(v) }))
    })
    meta.addButton((b) =>
      b
        .setButtonText(note.image ? 'Change picture…' : 'Picture…')
        .setDisabled(ro)
        .onClick(() => new ImagePicker(this.app, store, boardId, note.image, (image) => void save({ image })).open())
    )
    meta.addButton((b) => b.setButtonText('Edit').setCta().onClick(() => {
      this.close()
      void this.opener.openFile(path)
    }))

    if (note.image) {
      const url = this.app.vault.adapter.getResourcePath(normalizePath(join(store.root, 'boards', boardId, note.image)))
      contentEl.createEl('img', { cls: 'zyx-note-image', attr: { src: url, alt: '' } })
    }
    if (note.tags?.length) {
      const tags = contentEl.createDiv({ cls: 'zyx-tag-row' })
      for (const t of note.tags) tags.createSpan({ cls: 'tag', text: t })
    }
    if (note.hover) {
      const p = contentEl.createEl('p', { cls: 'zyx-note-hover' })
      p.createSpan({ cls: 'muted', text: 'Hover text ' })
      p.appendText(note.hover)
    }

    const body = contentEl.createDiv({ cls: 'zyx-note-body markdown-rendered' })
    await renderMarkdown(this.app, note.body, body, path, this.owner)

    const related = note.related ?? []
    if (related.length > 0) {
      const box = contentEl.createDiv({ cls: 'zyx-related' })
      box.createEl('h4', { text: 'Related' })
      const ul = box.createEl('ul')
      const notes = store.board(boardId)?.notes ?? []
      for (const r of related) {
        const id = r.file.replace(/\.md$/, '')
        const li = ul.createEl('li')
        if (notes.some((n) => n.id === id)) {
          li.createEl('a', { text: id, href: '#' }).addEventListener('click', (e) => {
            e.preventDefault()
            this.close()
            this.opener.openNote(store, boardId, id)
          })
        } else li.createSpan({ cls: 'muted', text: `${r.file} (missing)` })
        if (r.comment) li.appendText(` — ${r.comment}`)
      }
    }

    const foot = new Setting(contentEl).setDesc(`File: ${noteId}.md`)
    foot.addButton((b) =>
      b
        .setButtonText('Rename file…')
        .setDisabled(ro)
        .onClick(async () => {
          const next = await askText(this.app, { title: 'Rename note file', value: noteId, cta: 'Rename' })
          if (next && next.trim() && next.trim() !== noteId) {
            await store.mutate((root) => api.renameNote(root, boardId, noteId, next.trim()))
            this.close()
          }
        })
    )
  }

  override onClose(): void {
    this.owner.unload()
    this.contentEl.empty()
  }
}

/** A character / column / column-group note (StoryLine's CharacterNotePopup / ColumnNotePopup). */
class EntityPopup extends Modal {
  private owner = new Component()
  constructor(
    app: App,
    private readonly store: ProjectStore,
    private readonly boardId: string,
    private readonly kind: EntityBodyKind,
    private readonly id: string,
    private readonly opener: NoteOpener
  ) {
    super(app)
  }

  override async onOpen(): Promise<void> {
    this.modalEl.addClass('zyx-plot', 'zyx-note-popup')
    this.owner.load()
    const { store, boardId, kind, id } = this
    const data = store.board(boardId)
    const label =
      kind === 'character'
        ? data?.characters.find((c) => c.id === id)?.name
        : kind === 'timeline'
          ? data?.timeline.find((t) => t.id === id)?.label
          : data?.colGroups.find((g) => g.id === id)?.label
    this.setTitle(label ?? id)
    const path = entityPath(store.root, boardId, kind, id)
    new Setting(this.contentEl).addButton((b) =>
      b
        .setButtonText('Edit')
        .setCta()
        .onClick(() => {
          this.close()
          void this.opener.openFile(path)
        })
    )
    const body = this.contentEl.createDiv({ cls: 'zyx-note-body markdown-rendered' })
    try {
      const md = await api.getEntityBody(store.root, boardId, kind, id)
      await renderMarkdown(this.app, md, body, path, this.owner)
    } catch (err) {
      body.setText(`Could not read the note: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  override onClose(): void {
    this.owner.unload()
    this.contentEl.empty()
  }
}

/**
 * Choose a card's picture (StoryLine #218): one of the board's images, or a
 * new one uploaded into the board's `assets/` folder.
 */
export class ImagePicker extends Modal {
  constructor(
    app: App,
    private readonly store: ProjectStore,
    private readonly boardId: string,
    private readonly current: string | undefined,
    private readonly onPick: (image: string | undefined) => void
  ) {
    super(app)
  }

  override async onOpen(): Promise<void> {
    this.modalEl.addClass('zyx-plot')
    this.setTitle('Card picture')
    const { contentEl, store, boardId } = this
    const images = await api.listImageAssets(store.root, boardId)
    const grid = contentEl.createDiv({ cls: 'zyx-image-grid' })
    if (images.length === 0) grid.createEl('p', { cls: 'muted', text: 'This board has no pictures yet.' })
    for (const name of images) {
      const ref = `assets/${name}`
      const btn = grid.createEl('button', { cls: ['zyx-image-thumb', ref === this.current ? 'current' : ''].join(' '), attr: { title: name } })
      btn.createEl('img', {
        attr: { src: this.app.vault.adapter.getResourcePath(normalizePath(join(store.root, 'boards', boardId, ref))), alt: name }
      })
      btn.addEventListener('click', () => {
        this.close()
        this.onPick(ref)
      })
    }
    const actions = new Setting(contentEl)
    actions.addButton((b) =>
      b.setButtonText('Upload new picture…').onClick(() => {
        const input = createEl('input', { type: 'file', attr: { accept: 'image/*' } })
        const upload = async (): Promise<void> => {
          const file = input.files?.[0]
          if (!file) return
          if (!isImageAsset(file.name)) {
            new Notice('That file type is not a supported picture.')
            return
          }
          const data = bytesToBase64(new Uint8Array(await file.arrayBuffer()))
          try {
            const ref = await api.importAsset(store.root, boardId, { name: file.name, data })
            this.close()
            this.onPick(ref.markdownPath)
          } catch (err) {
            new Notice(err instanceof Error ? err.message : String(err))
          }
        }
        input.addEventListener('change', () => void upload())
        input.click()
      })
    )
    if (this.current) {
      actions.addButton((b) =>
        b
          .setButtonText('Make it a text card')
          .setDestructive()
          .onClick(() => {
            this.close()
            this.onPick(undefined)
          })
      )
    }
  }

  override onClose(): void {
    this.contentEl.empty()
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(binary)
}
