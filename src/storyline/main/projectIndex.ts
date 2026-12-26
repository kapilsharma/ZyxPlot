// Zyx Plot: `io` and `paths` replace Node's `fs` and `path` (see data/io.ts).
import { io } from './data/io'
import { join, normalize } from './data/paths'
import type { ProjectSnapshot, SnapshotReply } from '@shared/ipc'
import type { ProjectChange } from '@shared/changes'
import type { Note } from '@shared/types'
import { applyProjectPatch, planReload, type PatchOp, type ProjectPatch } from '@shared/patch'
import { loadChanges, loadSnapshot } from './projectService'
import { classify } from './data/watcher'
import { clearTouches, drainTouches } from './data/journal'

/**
 * The open project, held in memory (#184).
 *
 * Before this, every edit wrote its file and then re-read the *whole* project to
 * hand the renderer a fresh snapshot — 1,100 file reads for one autosave on Zoey
 * Nyxx, 6,300 at 3,000 cards, and Google Drive makes each read ~20× slower.
 *
 * Now the snapshot is read once, on open, and kept here. Every write, delete and
 * rename the app makes is recorded in `data/journal.ts`; asking for the snapshot
 * re-reads just those files (the same `loadChanges` the #131 focused reload uses)
 * and merges them in with `applyProjectPatch`. An edit costs the files it touched.
 *
 * **Invariant:** the snapshot here deep-equals what `loadSnapshot(root)` would read
 * from disk. Anything that can't be patched with certainty — a board appearing or
 * vanishing, a read that keeps failing — rebuilds from disk; a root not held yet
 * is read whole.
 * Disk is the source of truth; this is a cache of it.
 *
 * External edits arrive through the watcher → renderer → `applyChanges` (the
 * `project:reloadChanges` handler), and a full reload through `rebuild`.
 *
 * All work is serialised: two handlers flushing at once would otherwise let the
 * second return a snapshot from before the first's patch landed, and a renderer
 * that applies replies in arrival order would then step back in time.
 *
 * Zyx Plot #162: several projects can be open at once, so one entry is held per
 * project root, each with its own version log and its own `sent`. Asking for
 * another project no longer throws the first away. StoryLine opens one project
 * per window, so there it simply holds one entry. One queue serves them all
 * (#161, decision 4).
 */

interface Index {
  root: string
  snapshot: ProjectSnapshot
  /** Which numbered state `snapshot` is (#188). */
  version: number
  /**
   * The ops that produced each recent version from the one before, oldest first:
   * what a reply is built from. Each step names the version it started from,
   * because version numbers are shared by every project (#162) and so skip.
   */
  log: Map<number, { from: number; ops: PatchOp[] }>
  /**
   * The last version a reply took this project's renderer to, or null before
   * the first. Zyx Plot: one store per project, so one renderer per project.
   */
  sent: number | null
}

/** Normalized project root → that project, held. */
const indexes = new Map<string, Index>()
let queue: Promise<unknown> = Promise.resolve()

/**
 * Version numbers only ever go up, across rebuilds and projects, so a renderer
 * holding an old number can never mistake a new state for one it has.
 */
let lastVersion = 0

/** How many recent versions' patches to keep for building replies. */
const LOG_SIZE = 200

/** Run `fn` after everything already queued, whatever became of it. */
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run
}

/** Zyx Plot: `path` relative to `root`, or null when it lies outside (replaces `path.relative`). */
function relativeTo(root: string, path: string): string | null {
  const r = normalize(root)
  const p = normalize(path)
  if (r === '') return p
  return p.startsWith(r + '/') ? p.slice(r.length + 1) : null
}

/** The held project for `root`, if any. */
const entry = (root: string): Index | undefined => indexes.get(normalize(root))

/**
 * Which project a touched path belongs to: the held root (or `extra`, one about
 * to be held) that holds it, the longest when one project sits in another's
 * folder (link files allow that). Null when none does.
 */
function ownerOf(path: string, extra?: string): string | null {
  let best: string | null = null
  for (const r of extra === undefined ? indexes.keys() : [...indexes.keys(), normalize(extra)]) {
    if (relativeTo(r, path) !== null && (best === null || r.length > best.length)) best = r
  }
  return best
}

/**
 * The touches the index for `root` takes: its own, and any no held project owns
 * (a handler that wrote to a project not held yet; building it reads the files).
 */
const takenBy = (root: string) => (path: string): boolean => {
  const owner = ownerOf(path, root)
  return owner === null || owner === normalize(root)
}

/** How long to wait before re-reading after a failed read (Drive mid-sync, #137). */
const RETRY_MS = 500

/** Read the whole project and hold it. `stampLastOpened` as for `loadSnapshot`. */
async function build(root: string, stampLastOpened = false): Promise<Index> {
  // Anything the journal holds for this project is about to be read anyway.
  clearTouches(takenBy(root))
  const snapshot = await loadSnapshot(root, stampLastOpened)
  const built: Index = { root, snapshot, version: ++lastVersion, log: new Map(), sent: null }
  indexes.set(normalize(root), built)
  return built
}

/** The whole held project as a reply, and note that the renderer now has it. */
function whole(current: Index): Extract<SnapshotReply, { kind: 'snapshot' }> {
  current.sent = current.version
  return { kind: 'snapshot', version: current.version, snapshot: current.snapshot }
}

/**
 * What to send the renderer now (#188): the ops from the version it was last
 * sent to the current one, or — first time, a rebuild in between, or older
 * than the log reaches — the whole project.
 */
function reply(current: Index): SnapshotReply {
  const sent = current.sent
  if (sent === null || sent > current.version) return whole(current)
  // Walk back from the current version to the one the renderer has.
  const steps: PatchOp[][] = []
  for (let v = current.version; v !== sent; ) {
    const step = current.log.get(v)
    if (!step || step.from < sent) return whole(current)
    steps.push(step.ops)
    v = step.from
  }
  const ops = steps.reverse().flat()
  const from = sent
  current.sent = current.version
  return { kind: 'patch', root: current.root, from, version: current.version, patch: { ops } }
}

/** Open a project: read it whole, stamp `lastOpened`, and hold it. */
export function openIndex(root: string): Promise<Extract<SnapshotReply, { kind: 'snapshot' }>> {
  return serial(async () => whole(await build(root, true)))
}

/** Throw the held snapshot away and read the project again (a full reload). */
export function rebuildIndex(root: string): Promise<SnapshotReply> {
  return serial(async () => whole(await build(root)))
}

/**
 * Forget one project (Zyx Plot #162: its last tab closed), or, given nothing,
 * every project (app start, or a test starting over). Its touches go with it.
 */
export function dropIndex(root?: string): void {
  if (root === undefined) {
    indexes.clear()
    clearTouches()
    return
  }
  const r = normalize(root)
  // Before removing it, so its own touches still name it as their owner.
  clearTouches((path) => ownerOf(path) === r)
  indexes.delete(r)
}

/** Where a change's file lives — the inverse of `classify`. */
function changePath(root: string, change: ProjectChange): string {
  const { kind, id, boardId } = change
  if (kind === 'project') return join(root, 'project.json')
  // The pool and the trees are the project's (schema 5).
  if (kind === 'character') return join(root, 'characters', `${id}.md`)
  if (kind === 'view') return join(root, 'views', `${id}.json`)
  if (kind === 'place') return join(root, 'places', `${id}.md`)
  const board = join(root, 'boards', boardId ?? '')
  if (kind === 'board') return join(board, 'board.json')
  const folder = { timeline: 'timeline', colgroup: 'colgroups', note: 'notes' }[kind]
  return join(board, folder, `${id}.md`)
}

/** Is this entity already in the snapshot? */
function held(snapshot: ProjectSnapshot, change: ProjectChange): boolean {
  if (change.kind === 'project') return true
  if (change.kind === 'character') return snapshot.characters.some((c) => c.id === change.id)
  if (change.kind === 'view') return snapshot.views.some((v) => v.id === change.id)
  if (change.kind === 'place') return snapshot.places.some((p) => p.id === change.id)
  const bd = snapshot.boards.find((b) => b.board.id === change.boardId)
  if (!bd) return false
  const list = {
    board: [bd.board],
    timeline: bd.timeline,
    colgroup: bd.colGroups,
    note: bd.notes
  }[change.kind]
  return list.some((x) => x.id === change.id)
}

/**
 * Drop the changes whose file is, right now, empty but whose entity we already
 * hold. Google Drive (and some editors) truncate a file before writing it back;
 * reading it in that moment would replace a good note with a blank one and orphan
 * its card. Keeping the old entry is right — the watcher fires again when the
 * real content lands. A file that is *new* and empty is taken as it is.
 */
async function withoutHalfWritten(root: string, snapshot: ProjectSnapshot, changes: ProjectChange[]): Promise<ProjectChange[]> {
  const keep = await Promise.all(
    changes.map(async (change) => {
      if (change.type === 'unlink' || !held(snapshot, change)) return true
      const stat = await io().stat(changePath(root, change))
      // gone: let the read report it (as a removal)
      return stat ? (stat.size ?? 1) > 0 : true
    })
  )
  return changes.filter((_, i) => keep[i])
}

/** `loadChanges`, once more after a pause if the first attempt fails. */
async function readChanges(root: string, changes: ProjectChange[]): Promise<ProjectPatch> {
  try {
    return await loadChanges(root, changes)
  } catch {
    // Zyx Plot: window.setTimeout (popout windows; tests/setup.ts gives Node a `window`).
    await new Promise<void>((r) => window.setTimeout(r, RETRY_MS))
    return loadChanges(root, changes)
  }
}

/** The project after an update, and the patch that got it there — null when it was rebuilt instead. */
interface Updated {
  current: Index
  patch: ProjectPatch | null
}

/**
 * Bring the held snapshot up to date with `changes` (plus whatever the journal
 * recorded) and return it with the patch that was applied. Rebuilds from disk
 * when the changes can't be patched, or reading them keeps failing.
 */
async function update(root: string, extra: ProjectChange[]): Promise<Updated> {
  const rebuilt = async (): Promise<Updated> => ({ current: await build(root), patch: null })
  const current = entry(root)
  if (!current) return rebuilt()
  const changes = [
    ...drainTouches(takenBy(root)).flatMap(({ path, type }) => {
      const rel = relativeTo(current.root, path)
      if (rel === null) return []
      const change = classify(rel, type)
      return change ? [change] : []
    }),
    ...extra
  ]
  if (changes.length === 0) return { current, patch: { ops: [] } }

  const plan = planReload(current.snapshot, changes)
  if (plan.mode === 'full') return rebuilt()

  let patch: ProjectPatch
  try {
    patch = await readChanges(root, await withoutHalfWritten(root, current.snapshot, plan.changes))
  } catch {
    // Still failing after the retry: start again from disk. If that throws too,
    // the caller sees it, as it did before the index existed.
    return rebuilt()
  }
  if (patch.ops.length > 0) {
    current.snapshot = applyProjectPatch(current.snapshot, patch)
    const from = current.version
    current.version = ++lastVersion
    current.log.set(current.version, { from, ops: patch.ops })
    if (current.log.size > LOG_SIZE) current.log.delete(current.log.keys().next().value!)
  }
  return { current, patch }
}

/**
 * The project as it is on disk, after the app's own recent writes — what every
 * mutating handler returns. Costs only the files written since the last call.
 */
export function indexSnapshot(root: string): Promise<ProjectSnapshot> {
  return serial(async () => (await update(root, [])).current.snapshot)
}

/**
 * The reply for a handler that changed the project: bring the index up to date
 * with its writes and send the renderer what changed since its copy (#188).
 */
export function indexReply(root: string): Promise<SnapshotReply> {
  return serial(async () => reply((await update(root, [])).current))
}

/**
 * Apply watcher-reported external edits (#131's focused reload) and reply with
 * what changed, as for an in-app edit.
 */
export function applyChanges(root: string, changes: ProjectChange[]): Promise<SnapshotReply> {
  return serial(async () => reply((await update(root, changes)).current))
}

/**
 * The note ids and uids on a board, up to date with the app's own writes — for
 * picking a fresh id without listing (and reading) every note file.
 */
export async function noteKeys(root: string, boardId: string): Promise<{ ids: string[]; uids: string[] }> {
  const snapshot = await indexSnapshot(root)
  const notes: Note[] = snapshot.boards.find((b) => b.board.id === boardId)?.notes ?? []
  return {
    ids: notes.map((n) => n.id),
    uids: notes.map((n) => n.uid).filter((u): u is string => Boolean(u))
  }
}
