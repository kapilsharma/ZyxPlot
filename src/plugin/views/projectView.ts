import { ItemView, type ViewStateResult, type WorkspaceLeaf } from 'obsidian'
import type { BoardData } from '@shared/ipc'
import { normalize } from '@main/data/paths'
import type ZyxPlotPlugin from '../main'
import { longPressToContextMenu } from '../ui/longPress'
import { renderProjectNav, type NavTab } from './projectNav'
import type { ProjectStore } from '../store'
import { HELP_LINKS } from '../help'

/**
 * Shared base for the per-board project views (Characters, Timeline, Family):
 * holds the project root and board id as view state, follows the store, and
 * draws StoryLine's BoardPicker ("Board: …") at the top.
 */
export abstract class ProjectView extends ItemView {
  root: string | null = null
  boardId: string | null = null
  protected store: ProjectStore | null = null
  private unsubscribe: (() => void) | null = null
  protected bodyEl!: HTMLElement

  constructor(
    leaf: WorkspaceLeaf,
    protected readonly plugin: ZyxPlotPlugin
  ) {
    super(leaf)
  }

  /** Which project tab this view is (for the tab strip). */
  protected abstract readonly navTab: NavTab
  /** What the tab is called after the project name, e.g. "characters". */
  protected abstract readonly title: string
  /** Offer the board picker. Off for a view that is the same on every board (Places). */
  protected readonly perBoard: boolean = true
  /** Draw the view for a board. */
  protected abstract draw(container: HTMLElement, store: ProjectStore, data: BoardData): void

  getDisplayText(): string {
    const name = this.store?.snapshot?.project.name
    return name ? `${name} — ${this.title}` : `Zyx Plot ${this.title}`
  }

  override getState(): Record<string, unknown> {
    return { root: this.root, boardId: this.boardId }
  }

  override async setState(state: { root?: string; boardId?: string | null }, result: ViewStateResult): Promise<void> {
    if (typeof state.root === 'string') {
      if (typeof state.boardId === 'string') this.boardId = state.boardId
      await this.attach(state.root)
    }
    await super.setState(state, result)
  }

  override async onOpen(): Promise<void> {
    this.contentEl.empty()
    this.contentEl.addClass('zyx-plot', 'zyx-project-view')
    this.bodyEl = this.contentEl.createDiv({ cls: 'zyx-view-body' })
    this.register(this.plugin.onStoreChange(() => this.followStore()))
    // Long-press opens the right-click menus on a touch screen (#47).
    this.register(longPressToContextMenu(this.contentEl))
    this.refresh()
  }

  override async onClose(): Promise<void> {
    this.unsubscribe?.()
    this.unsubscribe = null
  }

  /**
   * Another project was opened (one at a time): let go of ours rather than
   * reopening it, which would make two views of two projects fight.
   */
  private followStore(): void {
    const current = this.plugin.store
    if (current && this.root !== null && normalize(current.root) === normalize(this.root)) {
      void this.attach(this.root)
      return
    }
    this.unsubscribe?.()
    this.unsubscribe = null
    this.store = null
    this.refresh()
  }

  async attach(root: string): Promise<void> {
    this.root = root
    const store = await this.plugin.ensureStore(root)
    if (store !== this.store) {
      this.unsubscribe?.()
      this.store = store
      this.unsubscribe = store ? store.subscribe(() => this.refresh()) : null
    }
    this.refresh()
  }

  refresh(): void {
    if (!this.bodyEl) return
    const store = this.store
    const snap = store?.snapshot
    this.bodyEl.empty()
    if (!store || !snap) {
      if (this.root !== null && this.plugin.store && normalize(this.plugin.store.root) !== normalize(this.root)) {
        detachedNotice(this.bodyEl, this.root, () => void this.attach(this.root!))
        return
      }
      if (this.root === null) noProjectNotice(this.bodyEl, this.plugin)
      else this.bodyEl.createEl('p', { cls: 'muted placeholder', text: 'Loading…' })
      return
    }
    ;(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.()
    const data = store.board(this.boardId)
    if (!data) {
      this.bodyEl.createEl('p', { cls: 'muted placeholder', text: 'This project has no boards yet.' })
      return
    }
    this.boardId = data.board.id
    renderProjectNav(this.bodyEl, { plugin: this.plugin, store, leaf: this.leaf, current: this.navTab, boardId: this.boardId })
    if (store.readOnly) this.bodyEl.createDiv({ cls: 'zyx-banner', text: 'Read-only: this project was saved by a newer version. Update Zyx Plot to edit it.' })
    if (store.error) this.bodyEl.createDiv({ cls: 'zyx-banner zyx-error', text: store.error })
    if (this.perBoard && snap.boards.length > 1) {
      const picker = this.bodyEl.createDiv({ cls: 'board-picker' })
      picker.createEl('label', { text: 'Board' })
      const sel = picker.createEl('select', { cls: 'dropdown' })
      for (const b of snap.boards) sel.createEl('option', { text: b.board.name, value: b.board.id })
      sel.value = data.board.id
      sel.addEventListener('change', () => {
        this.boardId = sel.value
        this.app.workspace.requestSaveLayout()
        this.refresh()
      })
    }
    this.draw(this.bodyEl.createDiv({ cls: 'zyx-view-main' }), store, data)
  }
}

/** Shown in a view whose project is not the open one. */
export function detachedNotice(parent: HTMLElement, root: string, onSwitch: () => void): void {
  const box = parent.createDiv({ cls: 'placeholder' })
  box.createEl('p', { cls: 'muted', text: `Another project is open. Zyx Plot works on one project at a time.` })
  box.createEl('button', { cls: 'mod-cta', text: `Switch back to ${root || 'the vault root project'}` }).addEventListener('click', onSwitch)
}

/** Shown in a view with no project, such as the welcome tab: start one, or try the example (#80). */
export function noProjectNotice(parent: HTMLElement, plugin: ZyxPlotPlugin): void {
  const box = parent.createDiv({ cls: 'placeholder zyx-no-project' })
  box.createEl('h2', { text: 'Welcome to Zyx Plot' })
  box.createEl('p', {
    cls: 'muted',
    text: 'Plan a story on a grid: characters down the side, chapters across the top, and a card where they meet. Start a project of your own, or open a small example story to look around.'
  })
  const buttons = box.createDiv({ cls: 'zyx-no-project-buttons' })
  buttons.createEl('button', { text: 'Create project…' }).addEventListener('click', () => plugin.pickCreate())
  buttons.createEl('button', { cls: 'mod-cta', text: 'Try the example project' }).addEventListener('click', () => plugin.pickCreateExample())
  // #112: the tutorial, which builds a project step by step and then uses the example.
  const help = box.createEl('p', { cls: 'muted zyx-no-project-help', text: 'New to Zyx Plot? Follow the ' })
  help.createEl('a', { cls: 'external-link', text: 'tutorial', href: HELP_LINKS.tutorial, attr: { target: '_blank', rel: 'noopener' } })
  help.appendText(', in your browser.')
}
