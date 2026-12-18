// Zyx Plot #82: the schema 4 → 5 migration (Zyx Plot 2.0.0, epic #66).
import { ASSETS_DIR } from '@shared/assets'
import { copyAny, exists, io } from './io'
import { basename, join } from './paths'
import { parseFrontmatter, serializeFrontmatter } from './frontmatter'
import { uniqueSlug } from './slug'

/**
 * Schema 4 → 5: characters, family trees and assets move from each board to the
 * project, and a row's group moves from the character file to the board.
 *
 *   boards/<b>/characters/<id>.md  →  characters/<id>.md
 *   boards/<b>/views/<id>.json     →  views/<id>.json      (order: project.views)
 *   boards/<b>/assets/<file>       →  assets/<file>
 *   character `group:`             →  boards/<b>/board.json `rowGroups`
 *   board.json `members: null`     →  the board's own character ids
 *
 * **Nothing is merged.** Two boards with a character of the same id may hold one
 * person or two, so the board that comes later (in `project.boards` order) gets
 * a new id (`mina-harker-2`) and every reference on that board follows it. The
 * same goes for trees. Two assets with the same name are kept once when their
 * bytes are the same; otherwise the later one is renamed (`map-2.png`) and the
 * references in that board's files are rewritten. Every rename is reported.
 *
 * **Safe to stop at any point.** Old files are only copied until the new layout
 * is complete and `schemaVersion: 5` is written; only then are they removed. A
 * marker file records where a run got to: a run that stopped while copying is
 * thrown away and started again from the untouched board folders, and one that
 * stopped while tidying up finishes the tidying.
 */

/** One thing the migration renamed, so the author can check it (and merge duplicates, #88). */
export interface MigrationRename {
  kind: 'character' | 'view' | 'asset'
  boardId: string
  from: string
  to: string
  /** The character's or tree's name, when it has one. */
  name?: string
}

export interface MigrationReport {
  renames: MigrationRename[]
}

/** Where an interrupted run got to. Hidden (a dot-file), so the watcher and Obsidian ignore it. */
export const MIGRATION_MARKER = '.zn-story-line-migrating-v5.json'

interface Marker {
  phase: 'copy' | 'cleanup'
  /** Asset files this run added to `<project>/assets/` (the folder may hold the author's own too). */
  assets: string[]
  /** The boards whose old folders are removed at the end. */
  boards: string[]
}

/** The schema-4 per-board folders that schema 5 moves to the project. */
const OLD_FOLDERS = ['characters', 'views', ASSETS_DIR]

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await io().readText(path)) as T
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await io().writeText(path, JSON.stringify(value, null, 2) + '\n')
}

/** File names in a folder with this extension ('' = every file); [] when the folder is missing. */
async function filesIn(dir: string, ext = ''): Promise<string[]> {
  try {
    return (await io().list(dir)).files.filter((f) => !f.startsWith('.') && f.endsWith(ext)).sort()
  } catch {
    return []
  }
}

const stems = async (dir: string, ext: string): Promise<string[]> =>
  (await filesIn(dir, ext)).map((f) => basename(f, ext))

async function readMarker(root: string): Promise<Marker | null> {
  try {
    return await readJson<Marker>(join(root, MIGRATION_MARKER))
  } catch {
    return null
  }
}

/** Same bytes? */
async function sameFile(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([io().readBinary(a), io().readBinary(b)])
  return x.byteLength === y.byteLength && x.every((v, i) => v === y[i])
}

/** `map.png` → `map-2.png`, `map-3.png`… : the first not in `taken` (case-insensitive). */
function freeAssetName(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  let n = 2
  while (taken.has(`${stem}-${n}${ext}`.toLowerCase())) n++
  return `${stem}-${n}${ext}`
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Point `assets/<old>` references in a file's text at the new names. */
function rewriteAssets(text: string, renames: Map<string, string>): string {
  let out = text
  for (const [from, to] of renames) {
    // `assets/map.png`, but not `assets/map.png.bak` or `assets/map.pngx`.
    out = out.replace(new RegExp(`${escape(ASSETS_DIR)}/${escape(from)}(?![\\w.-])`, 'g'), `${ASSETS_DIR}/${to}`)
  }
  return out
}

interface LegacyBoard {
  members?: string[] | null
  cards?: { rowId: string; [k: string]: unknown }[]
  rowOrder?: string[]
  rowGroupOrder?: string[]
  hiddenRows?: string[]
  presets?: { hiddenRows?: string[]; [k: string]: unknown }[]
  rowGroups?: Record<string, string>
  views?: string[]
  [key: string]: unknown
}

interface LegacyView {
  id?: string
  root?: string | null
  members?: string[] | null
  hidden?: string[]
  collapsed?: string[]
  overrides?: Record<string, unknown>
  [key: string]: unknown
}

/** Finish (or redo) the tidy-up of a run that stamped schema 5 but stopped before removing the old folders. */
export async function finishV5Cleanup(root: string): Promise<void> {
  const marker = await readMarker(root)
  if (!marker || marker.phase !== 'cleanup') return
  await cleanup(root, marker.boards)
}

async function cleanup(root: string, boards: string[]): Promise<void> {
  for (const boardId of boards) {
    for (const folder of OLD_FOLDERS) await io().removeDir(join(root, 'boards', boardId, folder))
  }
  await io().removeFile(join(root, MIGRATION_MARKER))
}

export async function migrateV4toV5(root: string, project: Record<string, unknown>): Promise<MigrationReport> {
  const boardsDir = join(root, 'boards')
  const poolDir = join(root, 'characters')
  const viewsDir = join(root, 'views')
  const assetsDir = join(root, ASSETS_DIR)
  const markerPath = join(root, MIGRATION_MARKER)

  // ── 0. An earlier, interrupted run, or folders that aren't ours ──
  const marker = await readMarker(root)
  if (marker?.phase === 'copy') {
    // Everything it wrote is ours; the board folders are untouched. Start again.
    await io().removeDir(poolDir)
    await io().removeDir(viewsDir)
    for (const file of marker.assets) await io().removeFile(join(assetsDir, file))
  } else if ((await exists(poolDir)) || (await exists(viewsDir))) {
    // A project at the vault root may sit beside the author's own `characters`
    // folder of notes. Never mix those into the project.
    throw new Error(
      'This project folder already has a "characters" or "views" folder that Zyx Plot did not make. ' +
        'Zyx Plot 2 keeps the project’s characters and family trees in those folders: rename yours, then open the project again.'
    )
  }

  // ── 1. Back up (once) ──
  const backup = join(root, '.zn-story-line-backup-v4')
  if (!(await exists(backup))) {
    await io().mkdirp(backup)
    for (const item of ['project.json', 'calendars.json', 'boards']) {
      const src = join(root, item)
      if (await exists(src)) await copyAny(src, join(backup, item))
    }
  }

  // ── 2. The boards, in the order the app shows them (earlier boards keep their ids) ──
  let folders: string[] = []
  try {
    folders = (await io().list(boardsDir)).folders.filter((n) => !n.startsWith('.'))
  } catch {
    // no boards
  }
  const withBoard: string[] = []
  for (const f of folders.sort()) if (await exists(join(boardsDir, f, 'board.json'))) withBoard.push(f)
  const listed = Array.isArray(project.boards) ? project.boards.filter((b): b is string => typeof b === 'string') : []
  const boardIds = [...listed.filter((b) => withBoard.includes(b)), ...withBoard.filter((b) => !listed.includes(b))]

  // ── 3. Plan every new name before writing anything ──
  const renames: MigrationRename[] = []
  const poolIds = new Set<string>()
  const treeIds = new Set<string>()
  // The author's own files in a root `assets` folder (a vault-root project) count as taken.
  const assetNames = new Set((await filesIn(assetsDir)).map((n) => n.toLowerCase()))
  const assetOwner = new Map<string, string>() // lower-case name → path of the file that holds it
  for (const n of await filesIn(assetsDir)) assetOwner.set(n.toLowerCase(), join(assetsDir, n))
  const addedAssets: string[] = []

  interface Plan {
    boardId: string
    chars: Map<string, string>
    trees: Map<string, string>
    /** Asset file → its name in the project folder, or null when an identical file is already there. */
    assets: Map<string, { to: string; copy: boolean }>
  }
  const plans: Plan[] = []

  for (const boardId of boardIds) {
    const dir = join(boardsDir, boardId)
    const plan: Plan = { boardId, chars: new Map(), trees: new Map(), assets: new Map() }

    for (const id of await stems(join(dir, 'characters'), '.md')) {
      let to = id
      if (poolIds.has(id.toLowerCase())) {
        to = uniqueSlug(id, poolIds)
        const { data } = parseFrontmatter(await io().readText(join(dir, 'characters', `${id}.md`)))
        renames.push({ kind: 'character', boardId, from: id, to, ...(typeof data.name === 'string' ? { name: data.name } : {}) })
      }
      poolIds.add(to.toLowerCase())
      plan.chars.set(id, to)
    }

    for (const id of await stems(join(dir, 'views'), '.json')) {
      let to = id
      if (treeIds.has(id.toLowerCase())) {
        to = uniqueSlug(id, treeIds)
        const fallback: LegacyView = {}
        const view = await readJson<LegacyView>(join(dir, 'views', `${id}.json`)).catch(() => fallback)
        renames.push({ kind: 'view', boardId, from: id, to, ...(typeof view.name === 'string' ? { name: view.name } : {}) })
      }
      treeIds.add(to.toLowerCase())
      plan.trees.set(id, to)
    }

    for (const file of await filesIn(join(dir, ASSETS_DIR))) {
      const src = join(dir, ASSETS_DIR, file)
      const owner = assetOwner.get(file.toLowerCase())
      if (owner === undefined) {
        plan.assets.set(file, { to: file, copy: true })
      } else if (await sameFile(owner, src)) {
        plan.assets.set(file, { to: basename(owner), copy: false })
      } else {
        const to = freeAssetName(file, assetNames)
        plan.assets.set(file, { to, copy: true })
        renames.push({ kind: 'asset', boardId, from: file, to })
      }
      const { to, copy } = plan.assets.get(file)!
      if (copy) {
        assetNames.add(to.toLowerCase())
        assetOwner.set(to.toLowerCase(), src)
        addedAssets.push(to)
      }
    }
    plans.push(plan)
  }

  await writeJson(markerPath, { phase: 'copy', assets: addedAssets, boards: boardIds } satisfies Marker)

  // ── 4. Write the new layout ──
  const treeOrder: string[] = []
  for (const { boardId, chars, trees, assets } of plans) {
    const dir = join(boardsDir, boardId)
    const id = (x: string): string => chars.get(x) ?? x
    const assetRenames = new Map([...assets].filter(([from, { to }]) => from !== to).map(([from, { to }]) => [from, to]))
    const fixAssets = (text: string): string => (assetRenames.size ? rewriteAssets(text, assetRenames) : text)

    // Assets first, so nothing ever points at a picture that isn't there yet.
    for (const [from, { to, copy }] of assets) {
      if (copy) await io().copyFile(join(dir, ASSETS_DIR, from), join(assetsDir, to))
    }

    // Characters: into the pool, family links following any renamed id, group to the board.
    const groups: Record<string, string> = {}
    for (const [from, to] of chars) {
      const { data, body } = parseFrontmatter(await io().readText(join(dir, 'characters', `${from}.md`)))
      const next: Record<string, unknown> = { ...data, id: to }
      if (typeof data.group === 'string' && data.group.trim()) groups[to] = data.group
      delete next.group
      if (typeof data.father === 'string') next.father = id(data.father)
      if (typeof data.mother === 'string') next.mother = id(data.mother)
      const spouse: unknown = data.spouse
      if (Array.isArray(spouse)) next.spouse = spouse.map((s: unknown) => (typeof s === 'string' ? id(s) : s))
      await io().writeText(join(poolDir, `${to}.md`), fixAssets(serializeFrontmatter(next, body)))
    }

    // The board's own notes, columns and groups keep their place; only asset names change.
    if (assetRenames.size) {
      for (const sub of ['notes', 'timeline', 'colgroups']) {
        for (const file of await filesIn(join(dir, sub), '.md')) {
          const path = join(dir, sub, file)
          const text = await io().readText(path)
          const next = fixAssets(text)
          if (next !== text) await io().writeText(path, next)
        }
      }
    }

    // Trees: into the project, following renamed characters.
    for (const [from, to] of trees) {
      const view = await readJson<LegacyView>(join(dir, 'views', `${from}.json`))
      const overrides: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(view.overrides ?? {})) overrides[id(k)] = v
      await writeJson(join(viewsDir, `${to}.json`), {
        ...view,
        id: to,
        ...(typeof view.root === 'string' ? { root: id(view.root) } : {}),
        ...(Array.isArray(view.members) ? { members: view.members.map(id) } : {}),
        ...(Array.isArray(view.hidden) ? { hidden: view.hidden.map(id) } : {}),
        ...(Array.isArray(view.collapsed) ? { collapsed: view.collapsed.map(id) } : {}),
        ...(view.overrides ? { overrides } : {})
      })
    }

    // The board: explicit members, every row reference renamed, groups, no trees.
    const boardFile = join(dir, 'board.json')
    const board = await readJson<LegacyBoard>(boardFile)
    const order = Array.isArray(board.views) ? board.views : []
    for (const v of [...order, ...[...trees.keys()].filter((t) => !order.includes(t))]) {
      const to = trees.get(v)
      if (to && !treeOrder.includes(to)) treeOrder.push(to)
    }
    const members = Array.isArray(board.members) ? board.members : [...chars.keys()]
    const rowGroups = { ...(board.rowGroups ?? {}), ...groups }
    const next: LegacyBoard = {
      ...board,
      members: members.map(id),
      ...(Array.isArray(board.cards) ? { cards: board.cards.map((c) => ({ ...c, rowId: id(c.rowId) })) } : {}),
      ...(Array.isArray(board.rowOrder) ? { rowOrder: board.rowOrder.map(id) } : {}),
      ...(Array.isArray(board.rowGroupOrder) ? { rowGroupOrder: board.rowGroupOrder.map(id) } : {}),
      ...(Array.isArray(board.hiddenRows) ? { hiddenRows: board.hiddenRows.map(id) } : {}),
      ...(Array.isArray(board.presets)
        ? { presets: board.presets.map((p) => (Array.isArray(p.hiddenRows) ? { ...p, hiddenRows: p.hiddenRows.map(id) } : p)) }
        : {}),
      views: []
    }
    delete next.rowGroups
    if (Object.keys(rowGroups).length > 0) next.rowGroups = rowGroups
    await writeJson(boardFile, next)
  }
  await io().mkdirp(poolDir)
  await io().mkdirp(viewsDir)

  // ── 5. Stamp schema 5, then tidy up ──
  await writeJson(markerPath, { phase: 'cleanup', assets: addedAssets, boards: boardIds } satisfies Marker)
  project.schemaVersion = 5
  project.views = treeOrder
  await writeJson(join(root, 'project.json'), project)
  await cleanup(root, boardIds)

  return { renames }
}
