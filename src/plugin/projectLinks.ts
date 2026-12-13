import { FileView, Notice, TAbstractFile, TFile, TFolder, type WorkspaceLeaf } from 'obsidian'
import { join, normalize } from '@main/data/paths'
import type ZyxPlotPlugin from './main'
import { rootLabel } from './projects'
import { BOARD_VIEW } from './board/boardView'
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
 * project folder, and `obsidian://zyxplot?vault=…&project=…`. The path rules
 * live in ./projectLink; this is the Obsidian side.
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
    return !!this.plugin.app.vault.getFileByPath(join(normalize(root), 'project.json'))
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
    void this.plugin.open(root)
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

/** What a `.zyxp` file shows: it opens its project's board in the same tab. */
export class LinkView extends FileView {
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
    return 'layout-grid'
  }
  override canAcceptExtension(extension: string): boolean {
    return extension.toLowerCase() === LINK_EXT
  }

  override async onLoadFile(file: TFile): Promise<void> {
    const root = this.plugin.links.resolve(file.path)
    this.draw(file, root)
    if (root === null || !this.plugin.links.shouldRedirect(this.leaf, file.path)) return
    window.setTimeout(() => void this.plugin.openInLeaf(this.leaf, root), 0)
  }

  override async onUnloadFile(): Promise<void> {
    this.contentEl.empty()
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
    button.addEventListener('click', () => void this.plugin.openInLeaf(this.leaf, root))
  }
}
