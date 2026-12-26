import type { ProjectSnapshot, SnapshotReply, BoardData } from '@shared/ipc'
import type { ProjectChange } from '@shared/changes'
import { applyReply, planReload, type HeldSnapshot } from '@shared/patch'
import { api } from '../storyline/preload'
import { io, isEnoent } from '@main/data/io'
import { join } from '@main/data/paths'
import { CALENDARS_FILE, parseCalendarsFile, serializeCalendars, type Calendar } from '../core/calendars'
import { writeFamiliesFromNames } from './familiesFromNames'
import { classify } from '@main/data/watcher'
import { stampChanges, stampProject, type Stamps } from './sweep'

/** One entity's change, whatever its type: to tell whether a batch already names it. */
const changeKey = (c: ProjectChange): string => `${c.kind}\t${c.boardId ?? ''}\t${c.id}`

/**
 * The open project, as the views see it. A vanilla-TS port of the parts of
 * StoryLine's React store (`renderer/src/store.tsx`) that hold project data:
 * every mutation goes through StoryLine's `AppApi` (its IPC handlers, run
 * in-process) and the reply — a whole snapshot or a patch — is merged with the
 * same `applyReply`. External edits arrive as `ProjectChange`s and are batched
 * and reloaded with `planReload`, as StoryLine's live reload does.
 *
 * One project is open at a time: StoryLine's main process holds one project
 * index, and the plugin keeps that rule.
 */
export class ProjectStore {
  private held: HeldSnapshot | null = null
  private listeners = new Set<() => void>()
  private pending: ProjectChange[] = []
  private timer: number | null = null
  /** The last error from a user action, shown by the views. */
  error: string | null = null
  /**
   * The project's fictional calendars (#58), from `calendars.json`. Kept here,
   * beside StoryLine's snapshot rather than in it: StoryLine never reads or
   * writes that file. Empty = Gregorian only, also when the file is broken.
   */
  calendars: Calendar[] = []

  /** #150: every project file's size and modified time when last seen; null when not checking. */
  private stamps: Stamps | null = null

  /**
   * #160: locked by the author against accidental changes, on this device:
   * read-only like a newer project, until unlocked. Set by the plugin.
   */
  private lockedNow = false

  constructor(
    readonly root: string,
    /** True when the project's schema is newer than this build: never write. */
    readonly newerVersion: boolean,
    /**
     * #150: after outside changes, check every file for others Obsidian missed.
     * On for desktop; phones and tablets rely on Reload project from disk.
     */
    private readonly checkMissed = false
  ) {}

  /** Nothing can be changed: the project was saved by a newer version, or the author locked it (#160). */
  get readOnly(): boolean {
    return this.newerVersion || this.lockedNow
  }

  /** #160: whether the author locked the project (a newer version's project is read-only, not locked). */
  get locked(): boolean {
    return this.lockedNow
  }

  /** #160: lock or unlock; the views follow. */
  setLocked(on: boolean): void {
    if (this.lockedNow === on) return
    this.lockedNow = on
    this.emit()
  }

  /** Why an edit was refused. */
  private readOnlyError(): Error {
    return new Error(
      this.newerVersion
        ? 'This project was saved by a newer version, so Zyx Plot opens it read-only. Update Zyx Plot to edit it.'
        : 'Project locked. Unlock it first to edit.'
    )
  }

  /** Note what every project file looks like now (#150). */
  private async restamp(): Promise<void> {
    if (!this.checkMissed) return
    try {
      this.stamps = await stampProject(this.root)
    } catch (err) {
      this.stamps = null
      console.warn('[zyx-plot] could not check the project files (ignored):', err)
    }
  }

  /**
   * The changes Obsidian didn't report (#150): files whose size or modified time
   * differ from when last seen, as changes `batch` doesn't already name. A
   * changed calendars.json is read again here, as its own vault event would.
   */
  private async missedChanges(batch: ProjectChange[]): Promise<ProjectChange[]> {
    if (!this.checkMissed || !this.stamps) return []
    const before = this.stamps
    await this.restamp()
    if (!this.stamps) return []
    const named = new Set(batch.map(changeKey))
    const out: ProjectChange[] = []
    for (const { rel, type } of stampChanges(before, this.stamps)) {
      if (rel === CALENDARS_FILE) {
        void this.loadCalendars()
        continue
      }
      const change = classify(rel, type)
      if (change && !named.has(changeKey(change))) out.push(change)
    }
    return out
  }

  get snapshot(): ProjectSnapshot | null {
    return this.held?.snapshot ?? null
  }

  board(boardId: string | null): BoardData | null {
    const snap = this.snapshot
    if (!snap) return null
    return snap.boards.find((b) => b.board.id === boardId) ?? snap.boards[0] ?? null
  }

  /** Read the project (runs StoryLine's migrations for an older schema). */
  async open(): Promise<void> {
    await this.receive(await api.openProject(this.root))
    // #108, once per project: families that came from names are written down.
    if (!this.readOnly && (await writeFamiliesFromNames(this.root)) > 0) await this.receive(await api.openProject(this.root))
    await this.restamp()
  }

  /**
   * #149: read the whole project from disk again, and its calendars: for when
   * files changed outside Obsidian and its file watcher missed some, so no
   * vault event came. Returns what is wrong with `calendars.json`, as
   * {@link loadCalendars} does.
   */
  async reload(): Promise<string | null> {
    await this.receive(await api.reloadProject(this.root))
    await this.restamp()
    return this.loadCalendars()
  }

  /**
   * (Re)read `calendars.json`. Returns what is wrong with it, or null. A missing
   * file is fine (Gregorian only); a broken one also falls back to Gregorian,
   * and the caller tells the author why. The project opens either way.
   */
  async loadCalendars(): Promise<string | null> {
    let problem: string | null = null
    let next: Calendar[] = []
    try {
      const parsed = parseCalendarsFile(await io().readText(join(this.root, CALENDARS_FILE)))
      if (parsed.ok) next = parsed.calendars
      else problem = parsed.error
    } catch (err) {
      if (!isEnoent(err)) problem = `calendars.json can't be read: ${err instanceof Error ? err.message : String(err)}`
    }
    this.calendars = next
    this.emit()
    return problem
  }

  /** Save the calendars (already checked with `calendarProblems`). Nothing is written when none exist and there were none. */
  async saveCalendars(calendars: Calendar[]): Promise<void> {
    if (this.readOnly) {
      this.fail(this.readOnlyError())
      return
    }
    const path = join(this.root, CALENDARS_FILE)
    try {
      if (calendars.length === 0 && this.calendars.length === 0 && !(await io().stat(path))) return
      await io().writeText(path, serializeCalendars(calendars))
      this.calendars = calendars.map((c) => ({ ...c }))
      this.emit()
    } catch (err) {
      this.fail(err)
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit(): void {
    for (const fn of [...this.listeners]) fn()
  }

  /** Merge a reply; a patch for a version not held is a gap, so read the project whole. */
  async receive(reply: SnapshotReply): Promise<void> {
    let next = applyReply(this.held, reply)
    if (!next && reply.kind === 'patch') next = applyReply(null, await api.reloadProject(reply.root))
    if (!next) return
    this.held = next
    this.emit()
  }

  /**
   * #160: a change to how the board looks (zoom, collapsed groups), which a
   * locked project still allows: reading a crowded plan needs it, and it moves
   * nothing. A project saved by a newer version still writes nothing.
   */
  async mutateView(fn: (root: string) => Promise<SnapshotReply>): Promise<void> {
    if (this.newerVersion) {
      this.fail(this.readOnlyError())
      return
    }
    this.error = null
    try {
      await this.receive(await fn(this.root))
    } catch (err) {
      this.fail(err)
    }
  }

  /**
   * Run a mutation and merge its reply. Errors are kept in `error` (and
   * reported), not thrown, the way StoryLine's `run` sets its error bar.
   */
  async mutate(fn: (root: string) => Promise<SnapshotReply>): Promise<void> {
    if (this.readOnly) {
      this.fail(this.readOnlyError())
      return
    }
    this.error = null
    try {
      await this.receive(await fn(this.root))
    } catch (err) {
      this.fail(err)
    }
  }

  private fail(err: unknown): void {
    this.error = err instanceof Error ? err.message : String(err)
    console.error('[zyx-plot]', err)
    this.emit()
  }

  /**
   * An external edit (vault event). Batched over 150 ms, then reloaded focused
   * or in full, exactly as StoryLine's store does with its watcher events.
   */
  externalChange(change: ProjectChange): void {
    this.pending.push(change)
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => {
      this.timer = null
      const reported = this.pending
      this.pending = []
      void this.reloadBatch(reported)
    }, 150)
  }

  /** Reload what a batch of outside changes touched, plus what Obsidian missed of it (#150). */
  private async reloadBatch(reported: ProjectChange[]): Promise<void> {
    const warn = (e: unknown): void => console.warn('[zyx-plot] live reload failed (ignored):', e)
    try {
      const batch = [...reported, ...(await this.missedChanges(reported))]
      const snap = this.snapshot
      if (!snap) return
      const plan = planReload(snap, batch)
      if (plan.mode === 'full') await this.receive(await api.reloadProject(this.root))
      else if (plan.changes.length > 0) await this.receive(await api.reloadChanges(this.root, plan.changes))
    } catch (e) {
      warn(e)
    }
  }

  dispose(): void {
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.listeners.clear()
  }
}
