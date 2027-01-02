import { FileView, ItemView, MarkdownView, Notice, Platform, Plugin, TAbstractFile, TFile, TFolder, addIcon, normalizePath, parseYaml, stringifyYaml, type WorkspaceLeaf } from 'obsidian'
import type { ChangeType } from '@shared/changes'
import { setIo } from '@main/data/io'
import { setYaml } from '@main/data/frontmatter'
import { createProject } from '@main/projectService'
import { migrateIfNeeded } from '@main/data/migrate'
import { askUpgrade, UpgradeReportModal } from './upgrade'
import { isProject, readBoard, readProject, writeBoard, writeProject } from '@main/data/repository'
import { structureChoices, withStructureChosen } from '../core/structures'
import { classify, hidden } from '@main/data/watcher'
import { basename, dirname, normalize } from '@main/data/paths'
import { setDocumentSink } from '@main/electronShim'
import { disposeIpc, forgetProject, noteExternalChange, registerIpc } from '@main/ipc'
import { setApiHost } from '../storyline/preload'
import { readSchemaVersion, refuseForeign } from '../core/project'
import { ForeignProjects } from './foreignProjects'
import { CALENDARS_FILE } from '../core/calendars'
import { SCHEMA_VERSION } from '@shared/types'
import { createVaultIo } from './vaultIo'
import { FolderPickerModal, ProjectPickerModal, TextPromptModal, childPath, findProjectRoots, hasFolders, rootLabel } from './projects'
import { ProjectStore } from './store'
import { OpenProjects } from './openProjects'
import { ZyxSettingTab, loadSettings, needsTabSwitch, switchBoardTabs, switchNoteView, type ZyxSettings } from './settings'
import { NoteOpener } from './notes'
import { Forms } from './forms'
import { BOARD_VIEW, BoardView } from './board/boardView'
import { CHARACTERS_VIEW, CharactersView } from './views/charactersView'
import { PLACES_VIEW, PlacesView } from './views/placesView'
import { TIMELINE_VIEW, TimelineView } from './views/timelineView'
import { FAMILY_VIEW, FamilyView } from './views/familyView'
import { ProjectSettingsModal } from './views/projectSettings'
import { ConvertDateModal } from './views/convertDate'
import { disposeHoverTip } from './ui/hoverTip'
import { handleEditorFiles } from './attachments'
import { LINK_VIEW, ProjectLinks } from './projectLinks'
import { openHelp } from './help'
import { LOGO_ICON, LOGO_ICON_SVG } from './logo'
import { OWN_WRITE_MS } from './ownWrite'
import { isLinkPath } from './projectLink'
import { movedSwapValues, movedSwaps } from './board/swap'
import { EXAMPLE_NAME, exampleRoot, writeExample } from './example/example'
import { linkPathFor } from './projectLink'

/** The tabs that show a project, by view type (#163: a project is held while one is open). */
const PROJECT_VIEWS = [BOARD_VIEW, CHARACTERS_VIEW, PLACES_VIEW, TIMELINE_VIEW, FAMILY_VIEW]

/** A board name as part of a file name: letters, digits, `.`, `-` and `_` only. */
const safeFileName = (name: string): string => name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'export'

export default class ZyxPlotPlugin extends Plugin {
  prefs!: ZyxSettings
  notes!: NoteOpener
  forms!: Forms
  /** `.zyxp` link files and `obsidian://zyxplot` links (#28). */
  links!: ProjectLinks
  /** `project.json` files that belong to other programs (#129). */
  foreign!: ForeignProjects
  /**
   * Every open project, one store each (#163): a project is held while a tab
   * shows it, and let go a few seconds after its last tab closes.
   */
  readonly projects = new OpenProjects<ProjectStore>(
    (root) => this.projectInUse(root),
    (store) => this.released(store)
  )
  /** Projects being opened, by normalized root, so two tabs asking at once open one store. */
  private opening = new Map<string, Promise<ProjectStore | null>>()
  /** The project whose tab was last active (normalized root), for commands with no project tab in front. */
  private lastRoot: string | null = null
  private storeListeners = new Set<() => void>()
  /** Normalized path → time of our last write, to skip the vault event it causes. */
  private ownWrites = new Map<string, number>()

  override async onload(): Promise<void> {
    await this.applySavedSettings(await this.loadData())
    this.notes = new NoteOpener(this.app, () => this.prefs.boardNoteView)
    this.forms = new Forms(this.app)

    // The StoryLine-shaped data layer reaches files and YAML only through these.
    setIo(
      createVaultIo(
        this.app.vault.adapter,
        (path) => this.noteOwnWrite(path),
        // #97: a deleted note goes where the user's "Deleted files" setting says;
        // #131: so does a deleted board's folder.
        async (path) => {
          const file = this.app.vault.getAbstractFileByPath(path)
          if (file instanceof TFile || file instanceof TFolder) await this.app.fileManager.trashFile(file)
          else await this.app.vault.adapter.trashLocal(path)
        }
      )
    )
    setYaml({ parse: (text): unknown => parseYaml(text), stringify: (data) => stringifyYaml(data) })
    this.installApiHost()
    setDocumentSink({ save: (markdown, name, _options, root) => this.saveExport(markdown, name, root) })
    registerIpc()

    this.registerView(BOARD_VIEW, (leaf) => new BoardView(leaf, this))
    this.registerView(CHARACTERS_VIEW, (leaf) => new CharactersView(leaf, this))
    this.registerView(PLACES_VIEW, (leaf) => new PlacesView(leaf, this))
    this.registerView(TIMELINE_VIEW, (leaf) => new TimelineView(leaf, this))
    this.registerView(FAMILY_VIEW, (leaf) => new FamilyView(leaf, this))
    this.foreign = new ForeignProjects(this.app)
    this.foreign.register(this)
    this.links = new ProjectLinks(this)
    this.links.register()
    this.addSettingTab(new ZyxSettingTab(this.app, this))
    addIcon(LOGO_ICON, LOGO_ICON_SVG)
    this.addRibbonIcon(LOGO_ICON, 'Zyx Plot: open project', () => void this.pickAndOpen())
    this.registerCommands()
    this.registerLiveReload()
    this.registerProjectTabs()
    this.registerEscapeToClose()

    // Pictures pasted or dropped into a project note go to the board's assets (#4).
    this.registerEvent(
      this.app.workspace.on('editor-paste', (evt, editor, info) =>
        handleEditorFiles(this.app, evt, evt.clipboardData?.files, editor, info, true, this.foreign)
      )
    )
    this.registerEvent(
      this.app.workspace.on('editor-drop', (evt, editor, info) =>
        handleEditorFiles(this.app, evt, evt.dataTransfer?.files, editor, info, false, this.foreign)
      )
    )

    // Right-click a folder: open it, or create a project in it.
    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        if (file instanceof TFile && file.name === 'project.json') {
          const root = file.parent && !file.parent.isRoot() ? file.parent.path : ''
          if (this.foreign.has(root)) return
          menu.addItem((item) => item.setTitle('Open as Zyx Plot project').setIcon(LOGO_ICON).onClick(() => this.open(root)))
          return
        }
        if (file instanceof TFile && isLinkPath(file.path)) {
          const root = this.links.resolve(file.path)
          if (root !== null) menu.addItem((item) => item.setTitle('Copy Zyx Plot link').setIcon('link').onClick(() => this.links.copyUri(root)))
          return
        }
        if (!(file instanceof TFolder)) return
        const root = file.isRoot() ? '' : file.path
        const hasProject = file.children.some((c) => c.name === 'project.json') && !this.foreign.has(root)
        menu.addItem((item) =>
          hasProject
            ? item.setTitle('Open as Zyx Plot project').setIcon(LOGO_ICON).onClick(() => this.open(root))
            : item.setTitle('New Zyx Plot project here…').setIcon(LOGO_ICON).onClick(() => this.promptCreate(file))
        )
        if (!hasProject) return
        if (!this.links.existing(root)) {
          menu.addItem((item) => item.setTitle('Create Zyx Plot link file').setIcon('file-plus').onClick(() => this.links.ensure(root, true)))
        }
        menu.addItem((item) => item.setTitle('Copy Zyx Plot link').setIcon('link').onClick(() => this.links.copyUri(root)))
      })
    )
  }

  /**
   * Take the saved settings in. Settings saved before 1.7.0 switch "Note opened
   * from a board" to a new tab, once, saved and announced (#47).
   */
  async applySavedSettings(saved: unknown): Promise<void> {
    this.prefs = loadSettings(saved)
    if (!needsTabSwitch(saved)) return
    await this.saveData(this.prefs)
    new Notice('Zyx Plot: notes from a board now open in a new tab. To change it back: Settings → Zyx Plot → Note opened from a board.', 12000)
  }

  override onunload(): void {
    this.projects.dispose()
    disposeIpc()
    disposeHoverTip()
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.prefs)
    // #203: a tab Obsidian hasn't loaded yet has no board to redraw; it reads the settings when it loads.
    for (const { view } of this.app.workspace.getLeavesOfType(BOARD_VIEW)) if (view instanceof BoardView) view.refresh()
  }

  // ── Projects ─────────────────────────────────────────────────────────────

  /** The store of the project at `root`, if it is open. */
  storeFor(root: string | null | undefined): ProjectStore | null {
    return typeof root === 'string' ? this.projects.get(root) : null
  }

  /**
   * The project a command acts on (#164), in this order: the active tab's, when
   * it is a Zyx Plot view or a link file; the one holding the note in the active
   * tab; the one whose tab was last active; else the one opened last. Null when
   * no project is open. Views never ask this: each uses its own project.
   */
  get store(): ProjectStore | null {
    const view = this.app.workspace.getActiveViewOfType(ItemView)
    const activeRoot = view ? this.leafRoot(view.leaf) : null
    const activeFile = activeRoot === null && view instanceof FileView ? (view.file?.path ?? null) : null
    return this.projects.front(activeRoot, activeFile, this.lastRoot)
  }

  /** The project folder a tab shows (a Zyx Plot view, or a link file), normalized; null for any other tab. */
  private leafRoot(leaf: WorkspaceLeaf): string | null {
    // From the saved state, so a tab Obsidian hasn't loaded yet (deferred) counts too.
    const { type, state } = leaf.getViewState()
    if (PROJECT_VIEWS.includes(type)) return typeof state?.root === 'string' ? normalize(state.root) : null
    if (type === LINK_VIEW && typeof state?.file === 'string') {
      const root = this.links.resolve(state.file)
      return root === null ? null : normalize(root)
    }
    return null
  }

  /**
   * An open tab of `type` showing the project at `root`, other than `except`.
   * #202: after a restart Obsidian loads a background tab only when it is shown;
   * such a tab counts too (call `loadIfDeferred` before using its view). With
   * several, the one in use, else one already loaded.
   */
  leafShowing(type: string, root: string, except: WorkspaceLeaf | null = null): WorkspaceLeaf | null {
    const key = normalize(root)
    const open = this.app.workspace.getLeavesOfType(type).filter((l) => l !== except && this.leafRoot(l) === key)
    const recent = this.app.workspace.getMostRecentLeaf()
    return open.find((l) => l === recent) ?? open.find((l) => !l.isDeferred) ?? open[0] ?? null
  }

  /** Whether any tab still shows the project at `root` (normalized). */
  private projectInUse(root: string): boolean {
    let used = false
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (!used && this.leafRoot(leaf) === root) used = true
    })
    return used
  }

  /** A project was let go: forget its data too, and tell the views. */
  private released(store: ProjectStore): void {
    forgetProject(store.root)
    if (this.lastRoot === normalize(store.root)) this.lastRoot = null
    for (const fn of [...this.storeListeners]) fn()
  }

  onStoreChange(fn: () => void): () => void {
    this.storeListeners.add(fn)
    return () => this.storeListeners.delete(fn)
  }

  /**
   * The store for `root`, opening the project if it isn't open yet; other open
   * projects stay open (#163). A project newer than this build opens read-only
   * (guiding decision 1).
   *
   * `fresh` (#149): when the author opens the project (its link file, Open
   * project, the folder menu), an already open one is read from disk again, as
   * a first open would be. Views and in-project navigation leave it out and get
   * the copy in memory, kept current by vault events.
   */
  async ensureStore(root: string, { fresh = false }: { fresh?: boolean } = {}): Promise<ProjectStore | null> {
    const key = normalize(root)
    const held = async (): Promise<ProjectStore | null> => {
      const store = this.projects.get(key)
      if (!store) return null
      if (fresh) this.calendarNotice(await store.reload())
      return store
    }
    const open = await held()
    if (open) return open
    const pending = this.opening.get(key)
    if (pending) {
      await pending.catch(() => null)
      return held()
    }
    const opening = (async () => {
      try {
        if (!(await isProject(root))) throw new Error(`"${rootLabel(root)}" is not a Zyx Plot project (no project.json).`)
        await refuseForeign(root)
        const version = await readSchemaVersion(root)
        // An older format is upgraded only when the author says so (#82): after it,
        // Zyx Plot 1.x opens the project read-only.
        if (version < SCHEMA_VERSION) {
          if (!(await askUpgrade(this.app, root, version))) return null
          const report = await migrateIfNeeded(root)
          if (report && report.renames.length > 0) new UpgradeReportModal(this.app, root, report).open()
          else new Notice(`Upgraded "${rootLabel(root)}" to the Zyx Plot 2 format.`)
        }
        // #150: on desktop, outside changes are a cue to look for ones Obsidian missed.
        const store = new ProjectStore(root, version > SCHEMA_VERSION, !Platform.isMobile)
        // #160: locked on this device before it opens, so opening writes nothing either.
        store.setLocked(this.isLocked(root))
        await store.open()
        this.calendarNotice(await store.loadCalendars())
        this.projects.add(store)
        this.lastRoot = key
        if (store.readOnly) new Notice(`"${rootLabel(root)}" was saved by a newer version (schema v${version}). It opens read-only until you update Zyx Plot.`, 10000)
        for (const fn of [...this.storeListeners]) fn()
        return store
      } catch (err) {
        this.fail(`Could not open "${rootLabel(root)}"`, err)
        return null
      } finally {
        this.opening.delete(key)
      }
    })()
    this.opening.set(key, opening)
    return opening
  }

  /** A broken calendars.json falls back to Gregorian only; say why (#58). */
  private calendarNotice(problem: string | null): void {
    if (problem) new Notice(`${problem} Showing Gregorian years only until it is fixed.`, 10000)
  }

  private async pickAndOpen(): Promise<void> {
    await this.foreign.refresh()
    const roots = findProjectRoots(this.app, (root) => this.foreign.has(root))
    if (roots.length === 0) {
      void this.openWelcome()
      return
    }
    if (roots.length === 1) {
      void this.open(roots[0])
      return
    }
    new ProjectPickerModal(this.app, roots, (root) => void this.open(root), () => this.pickCreateExample()).open()
  }

  /**
   * No project in the vault yet: a Zyx Plot tab with no project, which offers
   * "Create project…" and "Try the example project" (#80). The project made
   * from it opens in the same tab.
   */
  async openWelcome(): Promise<void> {
    const leaf = this.welcomeLeaf() ?? this.app.workspace.getLeaf('tab')
    await leaf.setViewState({ type: BOARD_VIEW, active: true, state: {} })
    await this.app.workspace.revealLeaf(leaf)
  }

  /** A board tab showing no project (the welcome tab), if one is open. */
  private welcomeLeaf(): WorkspaceLeaf | null {
    // Not a deferred tab (not loaded yet): it has no root until it loads, but it has a project.
    return this.app.workspace.getLeavesOfType(BOARD_VIEW).find((l) => l.view instanceof BoardView && l.view.root === null) ?? null
  }

  private promptCreate(parent: TFolder): void {
    const parentPath = parent.isRoot() ? '' : parent.path
    new TextPromptModal(
      this.app,
      {
        title: 'New Zyx Plot project',
        label: 'Project name (becomes its folder)',
        cta: 'Create',
        // #143: the first board's structure, and the one new boards start with.
        choice: {
          label: 'Story structure',
          desc: 'A guide to where each beat of the story falls, drawn above the board. New boards start with it; each board can change it.',
          options: structureChoices(null).map((c) => ({ value: c.value, label: c.label })),
          value: ''
        }
      },
      (name, structure) => void this.create(childPath(parentPath, name), structure || null)
    ).open()
  }

  /** #143: the new project's first board shows `structure`, which becomes the project's default for new boards. */
  private async applyStructure(root: string, structure: string): Promise<void> {
    const { value: project } = await readProject(root)
    await writeProject(root, { ...project, defaultStructure: structure })
    for (const id of project.boards) {
      const { value: board } = await readBoard(root, id)
      // A new board has no columns yet: its beats wait for Spread beats.
      await writeBoard(root, withStructureChosen(board, structure, []))
    }
  }

  async create(root: string, structure: string | null = null): Promise<void> {
    try {
      if (await isProject(root)) {
        await this.foreign.refresh()
        new Notice(
          this.foreign.has(root)
            ? `"${rootLabel(root)}" already has a project.json from another program. Choose another name.`
            : `"${rootLabel(root)}" already holds a project.`
        )
        return
      }
      await createProject(root)
      if (structure) await this.applyStructure(root, structure)
      // Beside the folder, outside the project (#28).
      await this.links.ensure(root, false)
      new Notice(`Created Zyx Plot project "${rootLabel(root)}".`)
      await this.open(root)
    } catch (err) {
      this.fail('Could not create the project', err)
    }
  }

  /** Ask for a folder; a vault with none besides its root isn't asked (#199, #207). Keep `question` short, so a phone shows all of it. */
  private pickFolder(question: string, onPick: (folder: TFolder) => void): void {
    if (hasFolders(this.app)) new FolderPickerModal(this.app, onPick, question).open()
    else onPick(this.app.vault.getRoot())
  }

  /** Ask for a folder, then start a project in it: the same as right-clicking the folder. */
  pickCreate(): void {
    this.pickFolder('Choose a folder for the project…', (folder) => this.promptCreate(folder))
  }

  /** Ask for a folder, then write the example project into it (#80). */
  pickCreateExample(): void {
    this.pickFolder('Choose a folder for the example…', (folder) => void this.createExample(folder.isRoot() ? '' : folder.path))
  }

  /** The example is being written: a second tap must not make a second copy (#199). */
  private creatingExample = false

  /**
   * Write the built-in example project (#80) into `parent` and open it. Never
   * overwrites: when "Zyx Stories" or its link file is there, it becomes
   * "Zyx Stories (2)", and so on.
   */
  async createExample(parent: string): Promise<string | null> {
    if (this.creatingExample) return null
    this.creatingExample = true
    // Stays until the example is open: on a phone that takes a few seconds (#199).
    const progress = new Notice(`Creating the example project "${EXAMPLE_NAME}"…`, 0)
    const vaultName = this.app.vault.getName()
    const taken = (root: string): boolean =>
      this.app.vault.getAbstractFileByPath(root) !== null || this.app.vault.getAbstractFileByPath(linkPathFor(root, vaultName)) !== null
    const root = exampleRoot(parent, taken)
    try {
      await writeExample(root, new Date().toISOString().slice(0, 10))
      await this.links.ensure(root, false)
      await this.open(root)
      new Notice(`Created the example project "${rootLabel(root)}".`)
      return root
    } catch (err) {
      this.fail('Could not create the example project', err)
      return null
    } finally {
      progress.hide()
      this.creatingExample = false
    }
  }

  /** Open a project on its board view, because the author asked to: an open one is read from disk again (#149). */
  async open(root: string): Promise<void> {
    const store = await this.ensureStore(root, { fresh: true })
    if (!store) return
    await this.openView(BOARD_VIEW, root)
  }

  /**
   * A folder was renamed or moved in the vault. When it is (or holds) an open
   * project, point that project and its views at the new place, so they keep
   * working (a `.zyxp` rename renames the folder too, #28).
   */
  projectMoved(oldPath: string, newPath: string): void {
    const from = normalize(oldPath)
    const to = normalize(newPath)
    if (from === '' || from === to) return
    // Swapped boards (#42) are kept by project folder: follow the move, open or not.
    const swaps = movedSwaps(this.prefs.swappedBoards, from, to)
    const widths = movedSwapValues(this.prefs.swappedHeaderWidths, from, to)
    const widthsMoved = Object.keys(widths).some((k) => !(k in this.prefs.swappedHeaderWidths))
    // The calendars on card date lines (#59) are kept by the same key.
    const dates = movedSwapValues(this.prefs.cardDateCalendars, from, to)
    const datesMoved = Object.keys(dates).some((k) => !(k in this.prefs.cardDateCalendars))
    // And the calendar view settings (#60).
    const views = movedSwapValues(this.prefs.calendarViews, from, to)
    const viewsMoved = Object.keys(views).some((k) => !(k in this.prefs.calendarViews))
    // And the calendars of the family trees' rulers (#183).
    const rulers = movedSwapValues(this.prefs.treeRulers, from, to)
    const rulersMoved = Object.keys(rulers).some((k) => !(k in this.prefs.treeRulers))
    if (widthsMoved || datesMoved || viewsMoved || rulersMoved || swaps.some((k, i) => k !== this.prefs.swappedBoards[i])) {
      this.prefs.swappedBoards = swaps
      this.prefs.swappedHeaderWidths = widths
      this.prefs.cardDateCalendars = dates
      this.prefs.calendarViews = views
      this.prefs.treeRulers = rulers
      void this.saveData(this.prefs)
    }
    const moved = (root: string): string | null => {
      const r = normalize(root)
      if (r === from) return to
      return r.startsWith(from + '/') ? to + r.slice(from.length) : null
    }
    // #163: the old place is gone, so its store goes now, not when its tabs close.
    const gone = this.projects.all().filter((s) => moved(s.root) !== null)
    if (gone.length === 0) return
    // The last active project keeps that place at its new path.
    const last = this.lastRoot === null ? null : (moved(this.lastRoot) ?? this.lastRoot)
    for (const s of gone) this.projects.free(s.root)
    for (const type of PROJECT_VIEWS) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        const view = leaf.view as unknown as { root?: string | null; getState(): Record<string, unknown> }
        const root = typeof view.root === 'string' ? moved(view.root) : null
        if (root !== null) void leaf.setViewState({ type, state: { ...view.getState(), root } })
      }
    }
    for (const s of gone) void this.ensureStore(moved(s.root)!).then(() => (this.lastRoot = last))
  }

  /** Show a project view (reusing an open one for this project). */
  async openView(type: string, root: string, state: Record<string, unknown> = {}): Promise<WorkspaceLeaf> {
    const existing = this.leafShowing(type, root)
    await existing?.loadIfDeferred()
    // A new project from the welcome tab (#80) takes its place.
    const leaf = existing ?? (type === BOARD_VIEW ? this.welcomeLeaf() : null) ?? this.app.workspace.getLeaf('tab')
    await leaf.setViewState({ type, active: true, state: { root, ...state } })
    await this.app.workspace.revealLeaf(leaf)
    return leaf
  }

  /** #160: whether the author locked the project at `root` on this device. */
  isLocked(root: string): boolean {
    return this.prefs.lockedProjects.includes(normalize(root))
  }

  /**
   * #160: lock or unlock a project against accidental changes. Kept in the
   * plugin's settings (this device), so the project's files don't change.
   * A project saved by a newer version stays read-only either way.
   */
  async toggleLock(store: ProjectStore): Promise<void> {
    const key = normalize(store.root)
    const on = !store.locked
    this.prefs.lockedProjects = on ? [...this.prefs.lockedProjects.filter((k) => k !== key), key] : this.prefs.lockedProjects.filter((k) => k !== key)
    store.setLocked(on)
    await this.saveSettings()
    new Notice(on ? `Locked "${rootLabel(store.root)}": nothing in it can be changed until you unlock it.` : `Unlocked "${rootLabel(store.root)}".`)
  }

  /**
   * The board view the user is looking at, or else a board tab of the project
   * commands act on (#164: never another project's).
   */
  activeBoardView(): BoardView | null {
    const active = this.app.workspace.getActiveViewOfType(BoardView)
    if (active) return active
    const store = this.store
    if (!store) return null
    const leaf = this.app.workspace
      .getLeavesOfType(BOARD_VIEW)
      .find((l) => l.view instanceof BoardView && l.view.activeStore === store)
    return (leaf?.view as BoardView | undefined) ?? null
  }

  /** The project commands act on and the board the user is working on. */
  context(): { store: ProjectStore; boardId: string } | null {
    const view = this.activeBoardView()
    const store = view?.activeStore ?? this.store
    if (!store?.snapshot) {
      new Notice('Open a Zyx Plot project first.')
      return null
    }
    const boardId = store.board(view?.boardId ?? null)?.board.id
    if (!boardId) {
      new Notice('This project has no boards yet.')
      return null
    }
    return { store, boardId }
  }

  // ── Commands ─────────────────────────────────────────────────────────────

  private registerCommands(): void {
    this.addCommand({ id: 'open-project', name: 'Open project', callback: () => void this.pickAndOpen() })
    this.addCommand({
      id: 'create-project',
      name: 'Create project…',
      callback: () => this.pickCreate()
    })
    this.addCommand({ id: 'create-example-project', name: 'Create example project…', callback: () => this.pickCreateExample() })
    const withProject = (fn: (root: string) => void) => () => {
      if (!this.store) {
        void this.pickAndOpen()
        return
      }
      fn(this.store.root)
    }
    this.addCommand({
      id: 'create-link-file',
      name: 'Create link file for the current project',
      callback: withProject((root) => void this.links.ensure(root, true))
    })
    this.addCommand({ id: 'copy-project-link', name: 'Copy link to the current project', callback: withProject((root) => void this.links.copyUri(root)) })
    // #149: when files changed outside Obsidian and its file watcher missed some.
    this.addCommand({
      id: 'reload-project',
      name: 'Reload project from disk',
      callback: () => {
        const store = this.store
        if (!store) {
          new Notice('Open a Zyx Plot project first.')
          return
        }
        void store
          .reload()
          .then((problem) => {
            this.calendarNotice(problem)
            new Notice(`Reloaded "${rootLabel(store.root)}" from disk.`)
          })
          .catch((err: unknown) => this.fail(`Could not reload "${rootLabel(store.root)}"`, err))
      }
    })
    this.addCommand({ id: 'show-board', name: 'Show board', callback: withProject((root) => void this.openView(BOARD_VIEW, root)) })
    this.addCommand({ id: 'show-characters', name: 'Show rows (characters)', callback: withProject((root) => void this.openView(CHARACTERS_VIEW, root)) })
    this.addCommand({ id: 'show-places', name: 'Show places', callback: withProject((root) => void this.openView(PLACES_VIEW, root)) })
    this.addCommand({ id: 'show-timeline', name: 'Show timeline (columns)', callback: withProject((root) => void this.openView(TIMELINE_VIEW, root)) })
    this.addCommand({ id: 'show-family', name: 'Show family tree', callback: withProject((root) => void this.openView(FAMILY_VIEW, root)) })
    // New tab, popup or side tab, without going to Settings (#9, #47). No default
    // hotkey, as Obsidian asks of plugins; users can set one in Settings → Hotkeys.
    // A note that is open stays open: the setting only decides what the next click
    // opens. The id is unchanged, so a hotkey set for it still works.
    this.addCommand({
      id: 'switch-note-view',
      name: 'Switch how board notes open (new tab, popup, side tab)',
      callback: () => {
        const { next, notice } = switchNoteView(this.prefs.boardNoteView)
        this.prefs.boardNoteView = next
        void this.saveSettings()
        new Notice(notice)
      }
    })
    // #160: lock the current project against accidental changes, or unlock it.
    this.addCommand({
      id: 'toggle-lock',
      name: 'Lock or unlock the project',
      callback: () => {
        if (this.store) void this.toggleLock(this.store)
        else new Notice('Open a Zyx Plot project first.')
      }
    })
    // #155: full board names that scroll, or tabs that shrink, without going to Settings.
    this.addCommand({
      id: 'switch-board-tabs',
      name: 'Switch board tabs (full names that scroll, or shrink to fit)',
      callback: () => {
        const { next, notice } = switchBoardTabs(this.prefs.boardTabs)
        this.prefs.boardTabs = next
        void this.saveSettings()
        new Notice(notice)
      }
    })
    this.addCommand({
      id: 'project-settings',
      name: 'Project settings…',
      callback: () => {
        if (this.store) new ProjectSettingsModal(this.app, this.store, this).open()
        else new Notice('Open a Zyx Plot project first.')
      }
    })
    // #112: the tutorial, in the browser.
    this.addCommand({ id: 'open-tutorial', name: 'Open the tutorial', callback: () => openHelp('tutorial') })
    // #58: a year in any of the current project's calendars (Gregorian only without a project).
    this.addCommand({
      id: 'convert-date',
      name: 'Convert a date…',
      callback: () => new ConvertDateModal(this.app, this.store?.calendars ?? []).open()
    })

    const board = (id: string, name: string, fn: (view: BoardView) => void): void => {
      this.addCommand({
        id,
        name,
        checkCallback: (checking) => {
          const view = this.activeBoardView()
          if (!view?.activeStore?.snapshot) return false
          if (!checking) fn(view)
          return true
        }
      })
    }
    board('new-board', 'New board…', (v) => void v.addBoard())
    // Chapters as rows, characters as columns (#42). No default hotkey.
    board('swap-rows-columns', 'Swap rows and columns', (v) => v.toggleSwap())
    board('add-row', 'Add row…', () => {
      const c = this.context()
      if (c) this.forms.character(c.store, c.boardId, null, true)
    })
    board('add-column', 'Add column…', () => {
      const c = this.context()
      if (c) this.forms.timeline(c.store, c.boardId, null)
    })
    board('add-characters', 'Add multiple rows (paste)…', () => {
      const c = this.context()
      if (c) this.forms.addCharacters(c.store, c.boardId)
    })
    board('add-outline', 'Add multiple columns (paste an outline)…', () => {
      const c = this.context()
      if (c) this.forms.addOutline(c.store, c.boardId)
    })
    board('save-preset', 'Save preset…', (v) => {
      const b = v.activeStore?.board(v.boardId)?.board
      if (b) void v.savePreset(b)
    })
    board('toggle-revision', 'Toggle revision mode', (v) => v.boardUi.setRevising(!v.boardUi.revising))
    board('reveal-all', 'Reveal every card (revision mode)', (v) => v.boardUi.revealAll(true))
    board('hide-all', 'Hide every card again (revision mode)', (v) => v.boardUi.revealAll(false))
    board('toggle-cards', 'Expand or collapse all cards', (v) => v.boardUi.setAll(!v.boardUi.allExpanded))
    board('toggle-filters', 'Show or hide filters', (v) => {
      v.boardUi.filtersOpen = !v.boardUi.filtersOpen
      v.boardUi.changed()
    })
    board('zoom-in', 'Zoom in', (v) => v.zoom('in'))
    board('zoom-out', 'Zoom out', (v) => v.zoom('out'))
    board('zoom-reset', 'Reset zoom', (v) => v.zoom('reset'))
  }

  private noteOwnWrite(path: string): void {
    const now = Date.now()
    this.ownWrites.set(normalize(path), now)
    if (this.ownWrites.size > 500) {
      for (const [p, t] of this.ownWrites) if (now - t > OWN_WRITE_MS) this.ownWrites.delete(p)
    }
  }

  // ── Escape closes the side note (StoryLine's side panel does) ───────────

  private registerEscapeToClose(): void {
    // Capture phase, on the window: the editor (CodeMirror) and Obsidian handle
    // Escape themselves and mark it used, so a listener that waits for them
    // never sees it. Listening first means this code must step aside itself
    // whenever something on screen needs Escape — see escapeBelongsElsewhere.
    this.registerDomEvent(
      window,
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || e.isComposing) return
        if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
        if (!this.prefs.escapeClosesSideNote) return
        const side = this.notes.openSideLeaf
        if (!side) return
        const focus = document.activeElement as HTMLElement | null
        const inSide = !!focus && side.view.containerEl.contains(focus)
        const inZyx = !!focus?.closest?.('.zyx-plot')
        if (!inSide && !inZyx) {
          console.debug('[zyx-plot] Escape: focus is outside the side note and Zyx Plot views', focus)
          return
        }
        const reason = this.escapeBelongsElsewhere(side, focus, inSide)
        if (reason) {
          console.debug(`[zyx-plot] Escape left alone: ${reason}`)
          return
        }
        if (this.notes.closeSide()) {
          e.preventDefault()
          e.stopPropagation()
        }
      },
      { capture: true }
    )
  }

  /** Why Escape has a job to do in front of the user (leave it alone then), or null. */
  private escapeBelongsElsewhere(side: WorkspaceLeaf, focus: HTMLElement | null, inSide: boolean): string | null {
    const visible = (sel: string): boolean =>
      [...activeDocument.querySelectorAll<HTMLElement>(sel)].some((el) => el.isConnected && el.offsetParent !== null)
    // Popups, menus, the command palette, link and tag suggestions, autocomplete,
    // and the editor's own find/replace bar.
    const popup = ['.modal-container', '.menu', '.prompt', '.suggestion-container', '.cm-tooltip-autocomplete', '.document-search-container', '.cm-panel.cm-search'].find(visible)
    if (popup) return `${popup} is open`
    if (!inSide) return null
    // In Vim mode Escape inside the editor means "leave insert mode".
    const vim = (this.app.vault as unknown as { getConfig?: (k: string) => unknown }).getConfig?.('vimMode') === true
    if (vim && focus?.closest?.('.cm-editor')) return 'Vim mode, inside the editor'
    // With text selected (or several cursors), Escape first collapses the selection.
    const view = side.view
    if (view instanceof MarkdownView && view.editor.somethingSelected()) return 'text is selected'
    return null
  }

  // ── Live reload (replaces StoryLine's file watcher) ─────────────────────

  /**
   * #163: remember the project whose tab was last active (for commands), and
   * let a project go a few seconds after its last tab closes.
   */
  private registerProjectTabs(): void {
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', (leaf) => {
        const root = leaf ? this.leafRoot(leaf) : null
        if (root !== null) this.lastRoot = root
      })
    )
    this.registerEvent(this.app.workspace.on('layout-change', () => this.projects.sweepSoon()))
  }

  private registerLiveReload(): void {
    const report = (path: string, type: ChangeType): void => {
      // #163: to the project that holds the path; the inner one when one sits in another's folder.
      const owner = this.projects.owner(path)
      if (!owner) return
      const { store, rel } = owner
      const p = normalize(path)
      if (hidden(rel)) return
      // Our own write comes back as a vault event; the store already has it (#130).
      const at = this.ownWrites.get(p)
      if (at !== undefined && Date.now() - at < OWN_WRITE_MS && type !== 'unlink') return
      // calendars.json is Zyx Plot's own file (#58), outside StoryLine's snapshot: read it again.
      if (rel === CALENDARS_FILE) {
        void store.loadCalendars().then((problem) => this.calendarNotice(problem))
        return
      }
      const change = classify(rel, type)
      if (change) {
        noteExternalChange(store.root)
        store.externalChange(change)
        return
      }
      // A folder under boards/ changing can add or remove many entities at once:
      // report it as its board going away, so the store reloads in full (StoryLine's folderBoard rule).
      // So does the project's characters, trees or places folder as a whole.
      if (rel === 'characters' || rel === 'views' || rel === 'places') {
        noteExternalChange(store.root)
        store.externalChange({ kind: 'board', id: '*', boardId: '*', type: 'unlink' })
        return
      }
      const parts = rel.split('/')
      if (parts[0] === 'boards' && parts.length >= 2 && parts.length <= 3 && !parts[1].startsWith('.')) {
        noteExternalChange(store.root)
        store.externalChange({ kind: 'board', id: parts[1], boardId: parts[1], type: 'unlink' })
      }
    }
    const isFile = (f: TAbstractFile): boolean => f instanceof TFile
    this.registerEvent(this.app.vault.on('create', (f) => report(f.path, isFile(f) ? 'add' : 'change')))
    this.registerEvent(this.app.vault.on('modify', (f) => report(f.path, 'change')))
    this.registerEvent(this.app.vault.on('delete', (f) => report(f.path, 'unlink')))
    this.registerEvent(
      this.app.vault.on('rename', (f, oldPath) => {
        report(oldPath, 'unlink')
        report(f.path, 'add')
      })
    )
  }

  // ── Host services for StoryLine's API ───────────────────────────────────

  private installApiHost(): void {
    const noop = (): (() => void) => () => {}
    setApiHost({
      getConfig: async () => ({ recents: [], settings: this.prefs }),
      updateSettings: async (settings) => {
        this.prefs = { ...this.prefs, ...settings }
        await this.saveSettings()
        return { recents: [], settings: this.prefs }
      },
      createProject: async () => null,
      pickProject: async () => null,
      removeRecent: async () => ({ recents: [], settings: this.prefs }),
      pickAsset: async () => null,
      onProjectChange: noop,
      setMenuState: () => {},
      onMenuCommand: noop,
      exportStaticSite: async () => {
        throw new Error('Publishing a static site is not available in Zyx Plot.')
      }
    })
  }

  /**
   * Where a board's Markdown export goes: a note beside the project folder
   * (never inside it, so the project stays exactly what StoryLine expects).
   */
  private async saveExport(markdown: string, suggestedName: string, root: string): Promise<{ path: string; bytes: number }> {
    const path = this.exportPath(root, suggestedName, 'md')
    await this.app.vault.create(path, markdown)
    return { path, bytes: new TextEncoder().encode(markdown).length }
  }

  /**
   * A board's spreadsheet export (#18), beside the project folder like the
   * Markdown export. The byte-order mark tells Excel the file is UTF-8, so
   * accented letters survive.
   */
  async saveSpreadsheet(root: string, csv: string, boardName: string): Promise<string> {
    const path = this.exportPath(root, safeFileName(boardName), 'csv')
    await this.app.vault.create(path, '\uFEFF' + csv)
    return path
  }

  /** A board's Excel export (#19), beside the project folder like the CSV export. */
  async saveWorkbook(root: string, bytes: Uint8Array, boardName: string): Promise<string> {
    const path = this.exportPath(root, safeFileName(boardName), 'xlsx')
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    await this.app.vault.createBinary(path, buffer)
    return path
  }

  /** `<parent of project>/<project> - <name>.<ext>`, numbered when that file exists. */
  private exportPath(root: string, suggestedName: string, ext: string): string {
    const parent = dirname(root)
    const project = basename(root) || 'Project'
    const base = `${project} - ${suggestedName}`
    let path = normalizePath(parent ? `${parent}/${base}.${ext}` : `${base}.${ext}`)
    for (let n = 2; this.app.vault.getAbstractFileByPath(path); n++) {
      path = normalizePath(parent ? `${parent}/${base} ${n}.${ext}` : `${base} ${n}.${ext}`)
    }
    return path
  }

  fail(what: string, err: unknown): void {
    console.error(`[zyx-plot] ${what}`, err)
    new Notice(`${what}: ${err instanceof Error ? err.message : String(err)}`, 10000)
  }
}
