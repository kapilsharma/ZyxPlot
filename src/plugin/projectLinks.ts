import { FileView, Notice, SuggestModal, TAbstractFile, TFile, TFolder, type App, type HeadingCache, type WorkspaceLeaf } from 'obsidian'
import { join, normalize } from '@main/data/paths'
import type ZyxPlotPlugin from './main'
import { rootLabel } from './projects'
import { BOARD_VIEW, BoardView } from './board/boardView'
import { CHARACTERS_VIEW } from './views/charactersView'
import { headingPathFor, linkFromParams, linkTo, parseSubpath, resolveLink, wikiLink, type DeepLink, type LinkTarget } from './deepLink'
import { entityPath } from './notes'
import type { CopyHow } from './ui/linkMenu'
import { LOGO_ICON } from './logo'
import {
  LINK_CONTENT,
  LINK_EXT,
  URI_ACTION,
  folderFollowsLink,
  isLinkPath,
  linkFollowsFolder,
  linkPathFor,
  linkTargets,
  projectFromUri,
  projectUri
} from './projectLink'

/**
 * Opening a project from a link (#28): the `<Folder>.zyxp` file beside a
 * project folder, and `obsidian://zyxplot?vault=…&project=…`. A link can go
 * on to a board, card, chapter or character and a heading in its note (#36):
 * `[[Thettana.zyxp#Board#card:Item#Heading]]`, or `&board=…&item=…&heading=…`.
 * The path rules live in ./projectLink and ./deepLink; this is the Obsidian side.
 */

export const LINK_VIEW = 'zyx-plot-link'

export class ProjectLinks {
  /** Paths we are renaming something to, so their rename events are skipped. */
  private renaming = new Set<string>()
  /**
   * Leaves that went from a link file to its board. Coming back to the file
   * with Back shows its page instead of jumping forward again (which would trap
   * Back). Forgotten once the leaf shows anything else, so the next open of the
   * file goes straight to the board.
   */
  private redirected = new Map<WorkspaceLeaf, string>()

  constructor(private readonly plugin: ZyxPlotPlugin) {}

  register(): void {
    const p = this.plugin
    p.registerView(LINK_VIEW, (leaf) => new LinkView(leaf, p))
    p.registerExtensions([LINK_EXT], LINK_VIEW)
    p.registerObsidianProtocolHandler(URI_ACTION, (params) => this.openUri(params))
    p.registerEvent(p.app.vault.on('rename', (file, oldPath) => void this.onRename(file, oldPath)))
    p.registerEvent(p.app.workspace.on('layout-change', () => this.forgetRedirects()))
    p.notes.onLinkFile = (path, subpath, newTab) => this.openLinkFile(path, subpath, newTab)
  }

  /**
   * Go where a link points: the project's board, or the board, card, chapter
   * or character it names, then the heading in that item's note (#36). In
   * `leaf` when given (a link file's own tab), else in the project's open
   * board or characters tab, or a new one. What the link names but the
   * project hasn't is said in a notice; the rest still opens.
   *
   * #165: the link may be to another project than the one whose note it is in.
   * That project opens beside the ones already open; their tabs are left alone.
   */
  async go(root: string, link: DeepLink, leaf: WorkspaceLeaf | null): Promise<void> {
    const p = this.plugin
    // #149: a link to the project or a board opens the project, so it is read
    // from disk again; one to a card, chapter or character, often followed while
    // writing, uses the copy in memory.
    const store = await p.ensureStore(root, { fresh: link.item === null && link.heading === '' })
    const snap = store?.snapshot
    if (!store || !snap) return
    const r = resolveLink(snap.boards, link)
    if (r.missing) new Notice(r.missing, 8000)
    const item = r.item
    // #148: followed in a tab beside a board of this project, the link uses that board.
    const beside = leaf ? this.boardBeside(root, leaf) : null
    if (leaf && beside) {
      await this.goBeside(root, r, beside, leaf)
      return
    }
    const board = r.boardId ? { boardId: r.boardId } : {}
    // #157, #165: opened in the note tab Zyx Plot put beside another project's
    // board (a `.zyxp` file clicked while that note was open): the new project
    // opens in a new main tab beside that board, which stays as it is, and the
    // side tab closes, rather than the new board squeezing into the side pane.
    let target = leaf
    let closeAfter: WorkspaceLeaf | null = null
    const side = leaf ? p.notes.sideOf(leaf) : null
    if (leaf && side) {
      const boards = p.app.workspace.getLeavesOfType(BOARD_VIEW).filter((l) => l !== leaf)
      const main = side.origin && boards.includes(side.origin) ? side.origin : (boards[0] ?? null)
      if (main) {
        // A new tab goes into the active tab's group: make that the board's.
        p.app.workspace.setActiveLeaf(main, { focus: false })
        target = p.app.workspace.getLeaf('tab')
        closeAfter = leaf
      }
    }
    const show = async (type: string, state: Record<string, unknown>): Promise<WorkspaceLeaf> => {
      if (!target) return p.openView(type, root, state)
      await target.setViewState({ type, active: true, state: { root, ...state } })
      if (closeAfter) {
        closeAfter.detach()
        p.app.workspace.setActiveLeaf(target, { focus: true })
      }
      return target
    }
    if (item?.kind === 'character') {
      await show(CHARACTERS_VIEW, { ...board, characterId: item.id })
    } else {
      const shown = await show(BOARD_VIEW, board)
      if (item && shown.view instanceof BoardView) shown.view.revealItem(item)
    }
    if (!item || !r.heading || !r.boardId) return
    if (item.kind === 'card') p.notes.openNote(store, r.boardId, item.noteId, r.heading)
    else p.notes.openEntity(store, r.boardId, item.kind === 'column' ? 'timeline' : item.kind, item.id, r.heading)
  }

  /** A board tab of the project at `root` other than `leaf`, if one is open (#148). */
  private boardBeside(root: string, leaf: WorkspaceLeaf): WorkspaceLeaf | null {
    return (
      this.plugin.app.workspace
        .getLeavesOfType(BOARD_VIEW)
        .find((l) => l !== leaf && l.view instanceof BoardView && l.view.root !== null && normalize(l.view.root) === normalize(root)) ?? null
    )
  }

  /**
   * #148: a link followed in a tab while a board of its project is open in
   * another: that board shows the item (its board, the item centred and
   * highlighted) and the link's own tab opens the item's note, so the note is
   * read where the link was, beside the board. A link to the project or a board
   * only sends the link's tab back to the note it came from.
   */
  private async goBeside(root: string, r: ReturnType<typeof resolveLink>, boardLeaf: WorkspaceLeaf, leaf: WorkspaceLeaf): Promise<void> {
    const { app } = this.plugin
    const view = boardLeaf.view as BoardView
    if (r.boardId) view.selectBoard(r.boardId)
    const item = r.item
    const boardId = r.boardId ?? view.activeStore?.board(view.boardId)?.board.id ?? null
    if (item && boardId) {
      const path =
        item.kind === 'card'
          ? entityPath(root, boardId, 'note', item.noteId)
          : entityPath(root, boardId, item.kind === 'column' ? 'timeline' : item.kind, item.id)
      await this.plugin.notes.openIn(leaf, path, r.heading)
    } else {
      // Nothing to read: back to the note the link was clicked in, when Obsidian keeps one.
      const history = (leaf as unknown as { history?: { backHistory?: unknown[]; back?: () => Promise<void> | void } }).history
      if (history?.back && (history.backHistory?.length ?? 0) > 0) await history.back()
    }
    // Keep the board in sight without taking the focus from the note, unless the
    // two share a tab group: then the note stays in front.
    if (boardLeaf.parent !== leaf.parent) await app.workspace.revealLeaf(boardLeaf)
    app.workspace.setActiveLeaf(leaf, { focus: true })
    if (item && item.kind !== 'character') view.revealItem(item)
  }

  /** A link to a `.zyxp` file followed from inside Zyx Plot (a note popup). */
  openLinkFile(path: string, subpath: string, newTab: boolean): void {
    const root = this.resolve(path)
    if (root === null) {
      new Notice(`"${path}" is not beside a Zyx Plot project, so it opens nothing.`)
      return
    }
    void this.go(root, parseSubpath(subpath), newTab ? this.plugin.app.workspace.getLeaf('tab') : null)
  }

  /** True when this leaf should jump from the link file to the board now. */
  shouldRedirect(leaf: WorkspaceLeaf, linkPath: string): boolean {
    if (this.redirected.get(leaf) === linkPath) {
      this.redirected.delete(leaf)
      return false
    }
    this.redirected.set(leaf, linkPath)
    return true
  }

  private forgetRedirects(): void {
    for (const [leaf, path] of this.redirected) {
      const view = leaf.view
      const onBoard = view?.getViewType() === BOARD_VIEW
      const onLink = view instanceof LinkView && view.file?.path === path
      if (!onBoard && !onLink) this.redirected.delete(leaf)
    }
  }

  private get vaultName(): string {
    return this.plugin.app.vault.getName()
  }

  isProjectFolder(root: string): boolean {
    const at = normalize(root)
    return !!this.plugin.app.vault.getFileByPath(join(at, 'project.json')) && !this.plugin.foreign.has(at)
  }

  /** The project a link file opens, or null when there is none beside it. */
  resolve(linkPath: string): string | null {
    return linkTargets(linkPath).find((t) => this.isProjectFolder(t)) ?? null
  }

  /** The link file of a project, if it exists. */
  existing(root: string): TFile | null {
    return this.plugin.app.vault.getFileByPath(linkPathFor(root, this.vaultName))
  }

  /** Create a project's link file (never overwriting one). */
  async ensure(root: string, announce: boolean): Promise<void> {
    const path = linkPathFor(root, this.vaultName)
    if (this.plugin.app.vault.getAbstractFileByPath(path)) {
      if (announce) new Notice(`"${path}" already exists.`)
      return
    }
    try {
      await this.plugin.app.vault.create(path, LINK_CONTENT)
      if (announce) new Notice(`Created "${path}". Click it, or link to it with [[${path.split('/').pop()}]], to open the project.`)
    } catch (err) {
      this.plugin.fail(`Could not create "${path}"`, err)
    }
  }

  /**
   * Copy a link to a board, card, chapter or character (#37): "Copy path" gives
   * `[[Thettana.zyxp#Board#card:Item|Item]]` for a note (making the project's
   * link file first if it has none), "Copy web link" the `obsidian://` form,
   * and "Copy path to heading…" asks which heading of the item's note.
   */
  async copyLink(root: string, boardId: string, target: LinkTarget, how: CopyHow): Promise<void> {
    const store = await this.plugin.ensureStore(root)
    const snap = store?.snapshot
    if (!snap) return
    let heading = ''
    if (how === 'heading') {
      const path = this.notePath(root, boardId, target)
      const headings = path ? (this.plugin.app.metadataCache.getCache(path)?.headings ?? []) : []
      if (headings.length === 0) {
        new Notice('This note has no headings to link to.')
        return
      }
      const index = await pickHeading(this.plugin.app, headings)
      if (index === null) return
      heading = headingPathFor(
        headings.map((h) => ({ level: h.level, text: h.heading })),
        index
      )
    }
    const built = linkTo(snap.boards, boardId, target, heading)
    if (!built) {
      new Notice('Could not make a link to this: its name and id both hold characters a link can’t.')
      return
    }
    const text = how === 'web' ? projectUri(this.vaultName, root, built.link) : await this.pathLink(root, built.link, built.label)
    if (text === null) return
    try {
      await navigator.clipboard.writeText(text)
      new Notice(`Copied a ${how === 'web' ? 'web link' : 'link'} to "${built.label}".`)
    } catch (err) {
      this.plugin.fail('Could not copy the link', err)
    }
  }

  /** `[[…zyxp#…|label]]`, written as Obsidian would link to the link file from anywhere. */
  private async pathLink(root: string, link: DeepLink, label: string): Promise<string | null> {
    const path = linkPathFor(root, this.vaultName)
    if (!this.existing(root)) await this.ensure(root, false)
    const file = this.plugin.app.vault.getFileByPath(path)
    if (!file) return null // ensure() said why
    return wikiLink(this.plugin.app.metadataCache.fileToLinktext(file, ''), link, label)
  }

  /** The note file of a card, chapter or character; null for a board. */
  private notePath(root: string, boardId: string, target: LinkTarget): string | null {
    if (target.kind === 'board') return null
    if (target.kind === 'card') {
      const data = this.plugin.storeFor(root)?.board(boardId)
      const card = data?.board.cards.find((c) => c.id === target.cardId)
      const note = card && data?.notes.find((n) => n.uid === card.noteUid)
      return note ? entityPath(root, boardId, 'note', note.id) : null
    }
    return entityPath(root, boardId, target.kind === 'column' ? 'timeline' : target.kind, target.id)
  }

  async copyUri(root: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(projectUri(this.vaultName, root))
      new Notice(`Copied a link to "${rootLabel(root)}".`)
    } catch (err) {
      this.plugin.fail('Could not copy the link', err)
    }
  }

  private openUri(params: Record<string, string | undefined>): void {
    const target = projectFromUri(params)
    if (!target) {
      new Notice('This Zyx Plot link names no project.')
      return
    }
    const root = 'linkPath' in target ? this.resolve(target.linkPath) : target.root
    if (root === null || !this.isProjectFolder(root)) {
      const named = 'linkPath' in target ? target.linkPath : rootLabel(target.root)
      new Notice(`No Zyx Plot project at "${named}" in this vault.`)
      return
    }
    void this.go(root, linkFromParams(params), null)
  }

  // ── Keeping the link file beside its folder ──────────────────────────────

  private async onRename(file: TAbstractFile, oldPath: string): Promise<void> {
    if (this.renaming.delete(normalize(file.path))) return
    if (file instanceof TFolder) {
      this.plugin.projectMoved(oldPath, file.path)
      if (!this.isProjectFolder(file.path)) return
      const move = linkFollowsFolder(oldPath, file.path, this.vaultName)
      if (!move) return
      const vault = this.plugin.app.vault
      const link = vault.getFileByPath(move.from)
      // Already moved with its parent folder, or a file is in the way: leave it.
      if (!link || vault.getAbstractFileByPath(move.to)) return
      await this.rename(link, move.to)
      return
    }
    if (!(file instanceof TFile) || !isLinkPath(file.path) || !isLinkPath(oldPath)) return
    const move = folderFollowsLink(oldPath, file.path)
    if (move) {
      const vault = this.plugin.app.vault
      const folder = vault.getFolderByPath(move.from)
      if (!folder || !this.isProjectFolder(move.from)) return
      if (vault.getAbstractFileByPath(move.to)) {
        new Notice(`Did not rename the project folder "${move.from}": "${move.to}" already exists.`, 8000)
        return
      }
      await this.rename(folder, move.to)
      return
    }
    // Moved to another folder: the project stays where it is.
    if (!this.resolve(file.path)) {
      new Notice(`"${file.name}" is no longer beside its project folder, so it doesn't open a project.`, 8000)
    }
  }

  private async rename(file: TAbstractFile, to: string): Promise<void> {
    const key = normalize(to)
    this.renaming.add(key)
    try {
      await this.plugin.app.fileManager.renameFile(file, to)
    } catch (err) {
      this.renaming.delete(key)
      this.plugin.fail(`Could not rename "${file.path}" to "${to}"`, err)
    }
  }
}

/**
 * What a `.zyxp` file shows: it opens its project's board in the same tab, and
 * goes on to what the link's `#…` part names (#36).
 */
export class LinkView extends FileView {
  /** The `#Board#Item#Heading` part of the link that opened the file. */
  private subpath = ''
  /** The jump to the board, waiting for Obsidian to hand over the subpath. */
  private pending: number | null = null

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: ZyxPlotPlugin
  ) {
    super(leaf)
  }

  getViewType(): string {
    return LINK_VIEW
  }
  override getIcon(): string {
    return LOGO_ICON
  }
  override canAcceptExtension(extension: string): boolean {
    return extension.toLowerCase() === LINK_EXT
  }

  override async onLoadFile(file: TFile): Promise<void> {
    this.subpath = ''
    const root = this.plugin.links.resolve(file.path)
    this.draw(file, root)
    if (root === null || !this.plugin.links.shouldRedirect(this.leaf, file.path)) return
    // Obsidian passes a link's `#…` part (setEphemeralState) just after the
    // file loads, so the jump waits a tick for it.
    this.pending = window.setTimeout(() => {
      this.pending = null
      this.go(root)
    }, 0)
  }

  override setEphemeralState(state: unknown): void {
    super.setEphemeralState(state)
    const sub = (state as { subpath?: unknown } | null)?.subpath
    if (typeof sub !== 'string' || !sub.replace(/^#+/, '').trim()) return
    this.subpath = sub
    // The file was already open here (its page shown after Back), so Obsidian
    // did not load it again: a link into it still goes on to the board.
    const file = this.file
    if (this.pending !== null || !file) return
    const root = this.plugin.links.resolve(file.path)
    if (root !== null && this.plugin.links.shouldRedirect(this.leaf, file.path)) this.go(root)
  }

  override async onUnloadFile(): Promise<void> {
    if (this.pending !== null) window.clearTimeout(this.pending)
    this.pending = null
    this.contentEl.empty()
  }

  private go(root: string): void {
    void this.plugin.links.go(root, parseSubpath(this.subpath), this.leaf)
  }

  private draw(file: TFile, root: string | null): void {
    const c = this.contentEl
    c.empty()
    c.addClass('zyx-plot', 'zyx-link-view')
    c.createEl('h2', { text: file.basename })
    if (root === null) {
      c.createEl('p', {
        text: `This Zyx Plot link file opens the project folder beside it, "${file.basename}", but there is no project there (no project.json). Rename the file to match its project folder, or move it next to it.`
      })
      return
    }
    c.createEl('p', { text: `Zyx Plot project: ${rootLabel(root)}` })
    const button = c.createEl('button', { text: 'Open board', cls: 'mod-cta' })
    button.addEventListener('click', () => this.go(root))
  }
}

/** Ask which heading of a note to link to: its index in `headings`, or null. */
function pickHeading(app: App, headings: HeadingCache[]): Promise<number | null> {
  return new Promise((resolve) => {
    let chosen: number | null = null
    class HeadingPicker extends SuggestModal<number> {
      getSuggestions(query: string): number[] {
        const q = query.trim().toLowerCase()
        return headings.map((_, i) => i).filter((i) => headings[i].heading.toLowerCase().includes(q))
      }
      renderSuggestion(i: number, el: HTMLElement): void {
        el.createSpan({ cls: 'zyx-heading-level', text: '#'.repeat(headings[i].level) + ' ' })
        el.createSpan({ text: headings[i].heading })
      }
      onChooseSuggestion(i: number): void {
        chosen = i
      }
      override onClose(): void {
        super.onClose()
        // onChooseSuggestion runs after onClose: wait for it.
        window.setTimeout(() => resolve(chosen), 0)
      }
    }
    const picker = new HeadingPicker(app)
    picker.setPlaceholder('Link to which heading?')
    picker.open()
  })
}
