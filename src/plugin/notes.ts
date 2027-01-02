import { App, Component, Keymap, MarkdownRenderer, Menu, Modal, Notice, Platform, Setting, TFile, WorkspaceLeaf, normalizePath, parseLinktext } from 'obsidian'
import type { Note } from '@shared/types'
import type { EntityBodyKind } from '@shared/ipc'
import { cardStatuses, findCardStatus } from '@shared/cardStatus'
import { PROGRESS_STEPS } from '@shared/cardProgress'
import { isImageAsset } from '@shared/assets'
import { isManuscriptCard } from '@shared/manuscript'
import { MULTI_PLACE_ICON, placeChoices, placePatch, placesOf, togglePlace } from '@shared/places'
import { join } from '@main/data/paths'
import { api } from '../storyline/preload'
import type { ProjectStore } from './store'
import { askHoverText, askText } from './ui/prompt'
import { Forms } from './forms'
import { classifyLink } from './linkTarget'
import { isLinkPath } from './projectLink'
import { findHeading } from './deepLink'
import { CARD_COLOR_NAMES, cardColorLabel, normalizeCardColor, parseCardColor } from './cardColor'
import { CardDateModal } from './views/cardDate'
import { cardSpan, spanLines, storedDateProblems } from '../core/dates'
import { noteDateNotices } from '../core/boardDates'

/**
 * Vault path of a note or entity file inside a project. Characters are the
 * project's since schema 5 (#83), and so are places (#115): `boardId` is not part of their path.
 */
export function entityPath(root: string, boardId: string, kind: 'note' | EntityBodyKind, id: string): string {
  if (kind === 'character') return normalizePath(join(root, 'characters', `${id}.md`))
  if (kind === 'place') return normalizePath(join(root, 'places', `${id}.md`))
  const folder = kind === 'note' ? 'notes' : kind === 'timeline' ? 'timeline' : 'colgroups'
  return normalizePath(join(root, 'boards', boardId, folder, `${id}.md`))
}

/**
 * Opening notes from the board (StoryLine #83, Zyx Plot #47):
 *  - `tab` (the default): the file opens in a tab next to the board's, one tab
 *    that the next note reuses;
 *  - `popup`: a read-only preview (StoryLine's NotePopup), with Edit opening
 *    the file in Obsidian;
 *  - `panel`: the file opens in an Obsidian tab split off to the right of the
 *    board (StoryLine's side panel). On a phone or tablet, which has no real
 *    split panes, this opens the reused tab instead.
 *
 * On a phone, `tab` and `panel` open the note in the board's own tab (#195).
 *
 * Either way it is "the note Zyx Plot opened": the next note reuses it, and
 * Escape closes it and goes back to the board.
 */
export class NoteOpener {
  private sideLeaf: WorkspaceLeaf | null = null
  /** How that note was opened: split off to the right, or as a tab (#47). */
  private sideKind: 'split' | 'tab' = 'split'
  /** The tab that was active when the side note opened (the board), to return to on close. */
  private origin: WorkspaceLeaf | null = null

  /**
   * Follows a link to a `.zyxp` link file clicked in a note popup, so a link to
   * a card, chapter or character (#36) goes to the board, not to a side tab.
   */
  onLinkFile: ((path: string, subpath: string, newTab: boolean) => void) | null = null

  constructor(
    private readonly app: App,
    private readonly mode: () => 'popup' | 'panel' | 'tab'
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
    // #157: a tab that now shows a Zyx Plot view (a board opened in it) is no
    // longer the side note, so the next note doesn't replace that view.
    if (!this.isOpen(this.sideLeaf) || this.sideLeaf.view.getViewType().startsWith('zyx-plot-')) return null
    return this.sideLeaf
  }

  /**
   * #157: whether `leaf` is the tab Zyx Plot opened beside a board, whatever it
   * shows now (a `.zyxp` link file opened in it, say), and the tab it was
   * opened from, if that is still open.
   */
  sideOf(leaf: WorkspaceLeaf): { origin: WorkspaceLeaf | null } | null {
    if (leaf !== this.sideLeaf || !this.isOpen(leaf)) return null
    return { origin: this.isOpen(this.origin) ? this.origin : null }
  }

  /**
   * Close the side note (StoryLine: Escape closes the side panel) and give focus
   * back to the board it was opened from. Only ever closes the tab Zyx Plot
   * opened. Obsidian saves notes as you type, so nothing is lost.
   */
  closeSide(refocus = true): boolean {
    const leaf = this.openSideLeaf
    if (!leaf) return false
    leaf.detach()
    this.sideLeaf = null
    if (refocus && this.isOpen(this.origin)) this.app.workspace.setActiveLeaf(this.origin, { focus: true })
    this.origin = null
    return true
  }

  /**
   * The board in `leaf` is going away: its tab switched to Characters, Family or
   * the timeline, or it was closed (#6). Close the side note it opened, so the
   * next view gets the whole width. A side note opened from another board, or
   * from anywhere else, stays. Focus is left to Obsidian: the tab is either
   * switching view (and already active) or being closed.
   */
  closeSideFrom(leaf: WorkspaceLeaf): boolean {
    // Only a note split off beside the board: a note tab has a place of its own (#47).
    return this.origin === leaf && this.sideKind === 'split' ? this.closeSide(false) : false
  }

  /**
   * Where the note Zyx Plot opens goes: a tab next to the board's, or split off
   * to the right. A phone or tablet always gets the tab (#47).
   */
  private placeKind(): 'split' | 'tab' {
    // A popup's Edit button also lands here: split on desktop, as before.
    return this.mode() === 'tab' || Platform.isMobile ? 'tab' : 'split'
  }

  /**
   * #195: on a phone, a note opened from a Zyx Plot tab takes that tab's place,
   * so the phone's Back button returns to the board. It is not the "side note":
   * nothing may close it, as that would close the board's tab. A pinned tab
   * stays as it is, and the note gets a tab of its own.
   */
  private ownTab(): WorkspaceLeaf | null {
    if (!Platform.isPhone) return null
    const leaf = this.app.workspace.getMostRecentLeaf()
    if (!leaf || !leaf.view.getViewType().startsWith('zyx-plot-') || leaf.getViewState().pinned) return null
    return leaf
  }

  /**
   * Open a file where notes from the board go (reused: split off beside the
   * board, or the note tab, #47), or with `beside` false in a fresh tab.
   * `subpath` (`#Heading`, `#^block`) scrolls to that part of the note.
   * `reading` (#160: a locked or read-only project) opens it in Reading view,
   * where an accidental keystroke changes nothing; the author can still switch to editing.
   */
  async openFile(path: string, beside = true, subpath = '', reading = false): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path)
    if (!(file instanceof TFile)) {
      new Notice(`File not found: ${path}`)
      return
    }
    let leaf: WorkspaceLeaf
    const own = beside ? this.ownTab() : null
    if (own) {
      leaf = own
    } else if (beside) {
      const current = this.app.workspace.getMostRecentLeaf()
      if (current && current !== this.openSideLeaf) this.origin = current
      const kind = this.placeKind()
      const reuse = this.openSideLeaf && this.sideKind === kind ? this.openSideLeaf : null
      leaf = reuse ?? (kind === 'split' ? this.app.workspace.getLeaf('split', 'vertical') : this.app.workspace.getLeaf('tab'))
      this.sideLeaf = leaf
      this.sideKind = kind
    } else {
      leaf = this.app.workspace.getLeaf('tab')
    }
    await leaf.openFile(file, subpath || reading ? { ...(subpath ? { eState: { subpath } } : {}), ...(reading ? { state: { mode: 'preview' } } : {}) } : undefined)
    this.app.workspace.setActiveLeaf(leaf, { focus: true })
  }

  /** Open a card's note, as a popup or in the side tab. `heading` (`A` or `A#B`) scrolls to it (#36). */
  openNote(store: ProjectStore, boardId: string, noteId: string, heading = ''): void {
    const path = entityPath(store.root, boardId, 'note', noteId)
    if (this.mode() !== 'popup') void this.openFile(path, true, this.headingSubpath(path, heading), store.readOnly)
    else new NotePopup(this.app, store, boardId, noteId, this, heading).open()
  }

  /**
   * #148: open a project file in `leaf`, at `heading` when given, whatever the
   * note-view setting says: a link followed in a note opens the item's note
   * where the link was, beside the board that shows the item.
   */
  async openIn(leaf: WorkspaceLeaf, path: string, heading = ''): Promise<void> {
    const file = this.app.vault.getFileByPath(path)
    if (!file) {
      new Notice(`"${path}" was not found.`)
      return
    }
    const subpath = this.headingSubpath(path, heading)
    await leaf.openFile(file, subpath ? { eState: { subpath } } : undefined)
  }

  /**
   * The subpath that opens a note file at a heading. Obsidian opens a note at
   * the top when the heading isn't there, so say so instead of failing quietly.
   */
  private headingSubpath(path: string, heading: string): string {
    if (!heading) return ''
    const headings = this.app.metadataCache.getCache(path)?.headings ?? []
    if (findHeading(headings.map((h) => ({ level: h.level, text: h.heading })), heading) < 0) {
      new Notice(`No heading "${heading.replace(/#/g, ' › ')}" in ${path.split('/').pop()}.`)
      return ''
    }
    return `#${heading}`
  }

  openEntity(store: ProjectStore, boardId: string, kind: EntityBodyKind, id: string, heading = ''): void {
    const path = entityPath(store.root, boardId, kind, id)
    if (this.mode() !== 'popup') void this.openFile(path, true, this.headingSubpath(path, heading), store.readOnly)
    else new EntityPopup(this.app, store, boardId, kind, id, this, heading).open()
  }

  /**
   * Follow a link clicked in a rendered note (Issue #3, StoryLine #219). A card
   * note on the same board opens the way card notes open (popup or side tab);
   * anything else opens in the side tab. `newTab` (Ctrl/Cmd or middle click)
   * opens it in a new tab instead, as Obsidian does.
   */
  followLink(store: ProjectStore, boardId: string, linktext: string, sourcePath: string, newTab: boolean): void {
    const { path, subpath } = parseLinktext(linktext)
    // `[[#Heading]]` points into the note the link is in.
    const file = path ? this.app.metadataCache.getFirstLinkpathDest(path, sourcePath) : this.app.vault.getFileByPath(sourcePath)
    const notesFolder = normalizePath(join(store.root, 'boards', boardId, 'notes'))
    const noteIds = store.board(boardId)?.notes.map((n) => n.id) ?? []
    const target = classifyLink(file?.path ?? null, subpath, notesFolder, noteIds)
    // No note is created for a broken link: a stray file in a project folder
    // would show up in StoryLine as a loose note.
    if (target.kind === 'missing') new Notice(`No note called "${path || linktext}".`)
    else if (target.kind === 'card' && !newTab) this.openNote(store, boardId, target.noteId)
    else if (target.kind === 'card') void this.openFile(entityPath(store.root, boardId, 'note', target.noteId), false)
    else if (isLinkPath(target.path) && this.onLinkFile) this.onLinkFile(target.path, target.subpath, newTab)
    else void this.openFile(target.path, !newTab, target.subpath)
  }
}

/**
 * Make the internal links in a rendered note clickable. Obsidian's renderer
 * draws them, but outside a note tab nothing follows them. `follow` gets the
 * link text and whether to open a new tab (Ctrl/Cmd + click, or middle click).
 */
export function wireLinks(el: HTMLElement, follow: (linktext: string, newTab: boolean) => void): void {
  const linkOf = (e: MouseEvent): HTMLAnchorElement | null =>
    // .instanceOf, not instanceof: a popout window has its own Element (#51).
    (e.target as Node | null)?.instanceOf(Element) ? (e.target as Element).closest<HTMLAnchorElement>('a.internal-link') : null
  const linktext = (a: HTMLAnchorElement): string => a.getAttribute('data-href') ?? a.getAttribute('href') ?? ''
  el.addEventListener('click', (e) => {
    const a = linkOf(e)
    if (!a) return
    e.preventDefault()
    follow(linktext(a), Boolean(Keymap.isModEvent(e)))
  })
  el.addEventListener('auxclick', (e) => {
    const a = linkOf(e)
    if (!a || e.button !== 1) return
    e.preventDefault()
    follow(linktext(a), true)
  })
}

/**
 * Scroll a rendered note to a heading (`A`, or `A#B` for B under A) and mark it
 * for a moment (#36). False when the note has no such heading.
 */
export function scrollToHeading(body: HTMLElement, heading: string): boolean {
  const els = Array.from(body.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'))
  const i = findHeading(
    els.map((h) => ({ level: Number(h.tagName.slice(1)), text: h.textContent ?? '' })),
    heading
  )
  if (i < 0) return false
  const target = els[i]
  target.scrollIntoView({ block: 'start' })
  target.addClass('zyx-link-target')
  window.setTimeout(() => target.removeClass('zyx-link-target'), 3000)
  return true
}

/** The heading a popup was asked to open at, or a notice when the note has none such. */
function goToHeading(body: HTMLElement, heading: string, name: string): void {
  if (heading && !scrollToHeading(body, heading)) new Notice(`No heading "${heading.replace(/#/g, ' › ')}" in ${name}.`)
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
    private readonly opener: NoteOpener,
    /** Heading to open at (#36), once. */
    private heading = ''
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
    // Where it happens (#115). Not for a manuscript card's note: that is about the text.
    const cards = store.board(boardId)?.board.cards.filter((c) => c.noteUid === note.uid) ?? []
    if (!cards.some(isManuscriptCard)) {
      // A card can have several places (#124), so a button with the same tick
      // menu as the card's Place…, not a dropdown that holds one.
      const places = store.snapshot?.places ?? []
      const now = placesOf(note, places)
      meta.addButton((b) => {
        b.setButtonText(now.length === 0 ? '📍 No place' : now.length === 1 ? `${now[0].icon} ${now[0].name}` : `${MULTI_PLACE_ICON} ${now.map((p) => p.name).join(', ')}`)
          .setTooltip('Where it happens: pick places to add or take off')
          .setDisabled(ro)
          .onClick((e) => {
            const menu = new Menu()
            for (const c of placeChoices(note, places)) {
              menu.addItem((i) => i.setTitle(c.label).setChecked(c.checked).onClick(() => void save(placePatch(note, togglePlace(note, c.id)))))
            }
            menu.addSeparator()
            menu.addItem((i) =>
              i.setTitle('New place…').onClick(() => new Forms(this.app).newPlace(store, (id) => void (id && save(placePatch(note, [...(note.places ?? []), id])))))
            )
            menu.showAtMouseEvent(e)
          })
        b.buttonEl.addClass('zyx-note-place')
      })
    }
    // The card's background colour (#38).
    meta.addDropdown((d) => {
      const CUSTOM = '\u0000custom'
      const now = parseCardColor(note.color)
      d.addOption('', '— No colour —')
      for (const name of CARD_COLOR_NAMES) d.addOption(name, cardColorLabel(name))
      if (now?.kind === 'hex') d.addOption(now.hex, now.hex)
      if (note.color && !now) d.addOption(note.color, `${note.color} (not a colour)`)
      d.addOption(CUSTOM, 'Custom colour…')
      const current = now ? (now.kind === 'named' ? now.name : now.hex) : (note.color ?? '')
      d.setValue(current)
        .setDisabled(ro)
        .onChange(async (v) => {
          if (v !== CUSTOM) return void save({ color: v || undefined })
          const typed = await askText(this.app, { title: 'Card colour', placeholder: '#ff8800, or a colour name', value: now?.kind === 'hex' ? now.hex : '', cta: 'Set colour' })
          const color = typed?.trim() ? normalizeCardColor(typed) : null
          if (color) return void save({ color })
          if (typed?.trim()) new Notice(`"${typed.trim()}" isn't a colour. Use a hex colour such as #ff8800, or one of: ${CARD_COLOR_NAMES.join(', ')}.`, 8000)
          d.setValue(current)
        })
    })
    meta.addButton((b) =>
      b
        .setButtonText(note.image ? 'Change image…' : 'Choose image…')
        .setDisabled(ro)
        .onClick(() => new ImagePicker(this.app, store, boardId, note.image, (image) => void save({ image })).open())
    )
    // When it happens (#59): the same Date form as the card menu.
    meta.addButton((b) =>
      b
        .setButtonText(note.date ? 'Date…' : 'Set date…')
        .setDisabled(ro)
        .onClick(() =>
          new CardDateModal(this.app, {
            title: note.title,
            stored: { date: note.date, end: note.end },
            calendars: store.calendars,
            readOnly: ro,
            onSave: async (patch) => {
              await save(patch)
              const data = store.board(boardId)
              const notices = patch.date && data ? noteDateNotices(data, noteId, store.calendars) : []
              if (notices.length) new Notice(`${notices.join('\n')}\nSaved anyway.`, 10000)
            }
          }).open()
        )
    )
    meta.addButton((b) =>
      b
        .setButtonText(note.hover ? 'Edit hover text…' : 'Add hover text…')
        .setDisabled(ro)
        .onClick(async () => {
          const hover = await askHoverText(this.app, note.hover)
          if (hover !== null) await save({ hover: hover || undefined })
        })
    )
    meta.addButton((b) => b.setButtonText('Edit').setCta().onClick(() => {
      this.close()
      void this.opener.openFile(path)
    }))

    if (note.image) {
      const url = this.app.vault.adapter.getResourcePath(normalizePath(join(store.root, note.image)))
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
    // Its dates in every calendar (#59), and what is wrong with one that can't be used.
    const span = cardSpan(note, store.calendars)
    if (span) {
      const p = contentEl.createEl('p', { cls: 'zyx-note-hover' })
      p.createSpan({ cls: 'muted', text: 'Date ' })
      p.appendText(spanLines(span, store.calendars).map((l) => l.text).join(' · '))
    }
    for (const problem of storedDateProblems(note, store.calendars)) contentEl.createEl('p', { cls: 'zyx-convert-error', text: `${problem.message} Fix it with ${note.date ? 'Date…' : 'Set date…'}.` })

    const body = contentEl.createDiv({ cls: 'zyx-note-body markdown-rendered' })
    await renderMarkdown(this.app, note.body, body, path, this.owner)
    goToHeading(body, this.heading, `"${note.title}"`)
    this.heading = ''
    wireLinks(body, (linktext, newTab) => {
      this.close()
      this.opener.followLink(store, boardId, linktext, path, newTab)
    })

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
    private readonly opener: NoteOpener,
    /** Heading to open at (#36). */
    private readonly heading = ''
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
          : kind === 'place'
            ? store.snapshot?.places.find((p) => p.id === id)?.name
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
    wireLinks(body, (linktext, newTab) => {
      this.close()
      this.opener.followLink(store, boardId, linktext, path, newTab)
    })
    try {
      const md = await api.getEntityBody(store.root, boardId, kind, id)
      await renderMarkdown(this.app, md, body, path, this.owner)
      goToHeading(body, this.heading, `the note for "${label ?? id}"`)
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
 * Choose a card's image (StoryLine #218): one of the project's images, or a new
 * one uploaded into the project's `assets/` folder (one folder since schema 5, #87). Opened from the note popup
 * and from the card's right-click menu (StoryLine #235). The wording follows
 * StoryLine's ("image", not "picture") so the two apps match.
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
    this.setTitle(this.current ? 'Change image' : 'Choose image')
    const { contentEl, store, boardId } = this
    const images = await api.listImageAssets(store.root, boardId)
    const grid = contentEl.createDiv({ cls: 'zyx-image-grid' })
    if (images.length === 0) grid.createEl('p', { cls: 'muted', text: 'This project has no images yet.' })
    for (const name of images) {
      const ref = `assets/${name}`
      const btn = grid.createEl('button', { cls: ['zyx-image-thumb', ref === this.current ? 'current' : ''].join(' '), attr: { title: name } })
      btn.createEl('img', {
        attr: { src: this.app.vault.adapter.getResourcePath(normalizePath(join(store.root, ref))), alt: name }
      })
      btn.addEventListener('click', () => {
        this.close()
        this.onPick(ref)
      })
    }
    const actions = new Setting(contentEl)
    actions.addButton((b) =>
      b.setButtonText('Upload new image…').onClick(() => {
        const input = createEl('input', { type: 'file', attr: { accept: 'image/*' } })
        const upload = async (): Promise<void> => {
          const file = input.files?.[0]
          if (!file) return
          if (!isImageAsset(file.name)) {
            new Notice('That file type is not a supported image.')
            return
          }
          const data = new Uint8Array(await file.arrayBuffer())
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
          .setButtonText('Remove image')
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
