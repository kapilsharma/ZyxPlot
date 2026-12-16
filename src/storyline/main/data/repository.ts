// Zyx Plot: `io` and `paths` replace Node's `fs` and `path` (see io.ts).
import { io, isEnoent } from './io'
import { basename, join } from './paths'
import type { Board, Character, ColumnGroup, Note, Project, TimelineUnit, View } from '@shared/types'
import { normalizeRowHeaderWidth } from '@shared/types'
import { isEmptyEntityBody, normalizeEntityBody } from '@shared/entityBody'
import { normalizeCardStatuses } from '@shared/cardStatus'
import { normalizeProgress } from '@shared/cardProgress'
import { manuscriptLevel } from '@shared/manuscript'
import {
  ASSETS_DIR,
  MAX_ASSET_BYTES,
  isAllowedAsset,
  type AssetImport,
  type AssetRef
} from '@shared/assets'
import { parseFrontmatter, serializeFrontmatter } from './frontmatter'
import { uniqueSlug } from './slug'
import { exists, readText, writeTextGuarded } from './fsutil'
import { recordTouch } from './journal'
import {
  characterToFrontmatter,
  columnGroupToFrontmatter,
  frontmatterToCharacter,
  frontmatterToColumnGroup,
  frontmatterToNote,
  frontmatterToTimelineUnit,
  noteToFrontmatter,
  normalizeView,
  timelineUnitToFrontmatter
} from './mappers'

/**
 * High-level read/write over a project folder.
 *
 * Since schema v2, characters, timeline units and notes are **per board** and
 * live under `boards/<boardId>/{characters,timeline,notes}/`; the board file is
 * `boards/<boardId>/board.json`. Markdown entities round-trip frontmatter while
 * preserving the body; boards and project metadata are plain JSON.
 */

/** A value loaded from disk together with its mtime (for guarded writes). */
export interface Loaded<T> {
  value: T
  /** Carry into the matching write to detect external edits. */
  mtimeMs: number
  path: string
}


// ── Path helpers ─────────────────────────────────────────────────────────────

const projectFile = (root: string): string => join(root, 'project.json')
const boardsDir = (root: string): string => join(root, 'boards')
const boardDir = (root: string, boardId: string): string => join(boardsDir(root), boardId)
const boardFile = (root: string, boardId: string): string => join(boardDir(root, boardId), 'board.json')
const charsDir = (root: string, boardId: string): string => join(boardDir(root, boardId), 'characters')
const timelineDir = (root: string, boardId: string): string => join(boardDir(root, boardId), 'timeline')
/** The groups the columns hang under — Parts, Novels… (Issue #104). */
const colGroupsDir = (root: string, boardId: string): string => join(boardDir(root, boardId), 'colgroups')
const notesDir = (root: string, boardId: string): string => join(boardDir(root, boardId), 'notes')
/**
 * Family-tree views live *under the board*, because a tree is drawn over one
 * board's cast — boards have been fully independent since v0.2.0 and a tree
 * spanning two of them would have no shared characters to draw.
 */
const viewsDir = (root: string, boardId: string): string => join(boardDir(root, boardId), 'views')
/** Images and other files referenced from this board's markdown (Issue #61). */
export const assetsDir = (root: string, boardId: string): string =>
  join(boardDir(root, boardId), ASSETS_DIR)

const charPath = (root: string, boardId: string, id: string): string =>
  join(charsDir(root, boardId), `${id}.md`)
const viewPath = (root: string, boardId: string, id: string): string =>
  join(viewsDir(root, boardId), `${id}.json`)
const timelinePath = (root: string, boardId: string, id: string): string =>
  join(timelineDir(root, boardId), `${id}.md`)
const colGroupPath = (root: string, boardId: string, id: string): string =>
  join(colGroupsDir(root, boardId), `${id}.md`)
const notePath = (root: string, boardId: string, id: string): string =>
  join(notesDir(root, boardId), `${id}.md`)

/** Delete a project file (gone already is fine) and tell the index (#187). */
async function removeFile(path: string): Promise<void> {
  await io().removeFile(path)
  recordTouch(path, 'unlink')
}

/** Rename a project file and tell the index: one path went, another appeared (#187). */
async function moveFile(from: string, to: string): Promise<void> {
  await io().rename(from, to)
  recordTouch(from, 'unlink')
  recordTouch(to, 'change')
}

/** True when a note file with this id exists on the board — the last word on whether an id is free. */
export function noteExists(root: string, boardId: string, id: string): Promise<boolean> {
  return exists(notePath(root, boardId, id))
}

/** List the `.md` filename stems in a directory (returns [] if absent). */
async function listStems(dir: string, ext: string): Promise<string[]> {
  let entries: string[]
  try {
    entries = (await io().list(dir)).files
  } catch (err) {
    if (isEnoent(err)) return []
    throw err
  }
  return entries
    .filter((f) => f.endsWith(ext) && !f.startsWith('.'))
    .map((f) => basename(f, ext))
    .sort()
}

/** Create the folder structure for a board (idempotent). */
export async function ensureBoardDirs(root: string, boardId: string): Promise<void> {
  await Promise.all([
    io().mkdirp(charsDir(root, boardId)),
    io().mkdirp(timelineDir(root, boardId)),
    io().mkdirp(colGroupsDir(root, boardId)),
    io().mkdirp(notesDir(root, boardId)),
    io().mkdirp(viewsDir(root, boardId))
  ])
}

// ── Project ──────────────────────────────────────────────────────────────────

/** Backfill defaults so older / partial project.json files load cleanly. */
function normalizeProject(raw: Partial<Project>): Project {
  return {
    schemaVersion: typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1,
    name: raw.name ?? 'Untitled',
    timelineLabel: raw.timelineLabel ?? 'Chapter',
    // Both optional and additive (#62, #63). Left `undefined` when absent rather
    // than defaulted here, so a project that never set them is written back
    // without the keys — see `applyMeta` in @shared/project.
    ...(typeof raw.rowLabel === 'string' && raw.rowLabel.trim() ? { rowLabel: raw.rowLabel } : {}),
    ...(raw.kind === 'general' ? { kind: 'general' as const } : {}),
    // Additive (#104): absent means one level, named by `timelineLabel`.
    ...(Array.isArray(raw.timelineLevelLabels) &&
    raw.timelineLevelLabels.some((l) => typeof l === 'string' && l.trim())
      ? { timelineLevelLabels: raw.timelineLevelLabels.filter((l): l is string => typeof l === 'string') }
      : {}),
    boards: raw.boards ?? [],
    created: raw.created ?? '',
    lastOpened: raw.lastOpened ?? '',
    families: raw.families && typeof raw.families === 'object' ? raw.families : {},
    // Additive (#108): absent means the built-in set; `[]` stays an explicit none.
    ...(Array.isArray(raw.cardStatuses)
      ? { cardStatuses: normalizeCardStatuses(raw.cardStatuses) }
      : {}),
    // Additive (#204): absent — or anything but a whole number ≥ 0 — means no Manuscript row.
    ...withManuscriptLevel(manuscriptLevel(raw))
  }
}

const withManuscriptLevel = (level: number | null): { manuscriptLevel?: number } =>
  level === null ? {} : { manuscriptLevel: level }

export async function readProject(root: string): Promise<Loaded<Project>> {
  const { text, mtimeMs } = await readText(projectFile(root))
  const value = normalizeProject(JSON.parse(text) as Partial<Project>)
  return { value, mtimeMs, path: projectFile(root) }
}

export async function writeProject(
  root: string,
  project: Project,
  expectedMtimeMs?: number
): Promise<number> {
  return writeTextGuarded(projectFile(root), JSON.stringify(project, null, 2) + '\n', expectedMtimeMs)
}

/** True if the folder looks like a ZN Story Line project (has project.json). */
export async function isProject(root: string): Promise<boolean> {
  return exists(projectFile(root))
}

// ── Characters (per board) ─────────────────────────────────────────────────────

export function listCharacterIds(root: string, boardId: string): Promise<string[]> {
  return listStems(charsDir(root, boardId), '.md')
}

export async function readCharacter(root: string, boardId: string, id: string): Promise<Loaded<Character>> {
  const path = charPath(root, boardId, id)
  const { text, mtimeMs } = await readText(path)
  const { data, body } = parseFrontmatter(text)
  const value = frontmatterToCharacter(data, id)
  // The file is read whole anyway, so "does this character have a note?" is free
  // here — and the board (issue #41) needs it for every row at once.
  if (!isEmptyEntityBody(body)) value.hasNote = true
  return { value, mtimeMs, path }
}

export async function listCharacters(root: string, boardId: string): Promise<Character[]> {
  const ids = await listCharacterIds(root, boardId)
  return Promise.all(ids.map(async (id) => (await readCharacter(root, boardId, id)).value))
}

export async function writeCharacter(
  root: string,
  boardId: string,
  char: Character,
  expectedMtimeMs?: number
): Promise<number> {
  const path = charPath(root, boardId, char.id)
  // New characters start with no body at all, and a file still carrying the old
  // empty skeleton sheds it here — the one place a character file is rewritten.
  let body = ''
  if (await exists(path)) {
    body = normalizeEntityBody(parseFrontmatter((await readText(path)).text).body)
  }
  await io().mkdirp(charsDir(root, boardId))
  return writeTextGuarded(path, serializeFrontmatter(characterToFrontmatter(char), body), expectedMtimeMs)
}

export function deleteCharacter(root: string, boardId: string, id: string): Promise<void> {
  return removeFile(charPath(root, boardId, id))
}

/**
 * Move a character's file to a new id. Only the explicit "rename file" action
 * does this — ids are otherwise frozen at creation, because every relation
 * (`father`, `mother`, `spouse`, and the board's `rowOrder`/cards) points at one.
 */
export async function renameCharacterFile(
  root: string,
  boardId: string,
  oldId: string,
  newId: string
): Promise<void> {
  await moveFile(charPath(root, boardId, oldId), charPath(root, boardId, newId))
}

// ── Timeline units (per board) ──────────────────────────────────────────────────

export function listTimelineIds(root: string, boardId: string): Promise<string[]> {
  return listStems(timelineDir(root, boardId), '.md')
}

export async function readTimelineUnit(
  root: string,
  boardId: string,
  id: string
): Promise<Loaded<TimelineUnit>> {
  const path = timelinePath(root, boardId, id)
  const { text, mtimeMs } = await readText(path)
  const { data, body } = parseFrontmatter(text)
  const value = frontmatterToTimelineUnit(data, id)
  // The file is read whole anyway, so the board can mark which columns have a note
  // (#104) without loading every body — as it does for characters (#41).
  if (!isEmptyEntityBody(body)) value.hasNote = true
  return { value, mtimeMs, path }
}

/** All timeline units on a board, sorted by their `order` field. */
export async function listTimeline(root: string, boardId: string): Promise<TimelineUnit[]> {
  const ids = await listTimelineIds(root, boardId)
  const units = await Promise.all(ids.map(async (id) => (await readTimelineUnit(root, boardId, id)).value))
  return units.sort((a, b) => a.order - b.order)
}

export async function writeTimelineUnit(
  root: string,
  boardId: string,
  unit: TimelineUnit,
  expectedMtimeMs?: number
): Promise<number> {
  const path = timelinePath(root, boardId, unit.id)
  // Zyx Plot #25: a new scene starts with no body, like characters, column
  // groups and card notes. (StoryLine seeds `## Notes` / `## Research` here;
  // files it made that way still read as "no note", see entityBody.ts.)
  let body = ''
  if (await exists(path)) body = parseFrontmatter((await readText(path)).text).body
  await io().mkdirp(timelineDir(root, boardId))
  return writeTextGuarded(path, serializeFrontmatter(timelineUnitToFrontmatter(unit), body), expectedMtimeMs)
}

export function deleteTimelineUnit(root: string, boardId: string, id: string): Promise<void> {
  return removeFile(timelinePath(root, boardId, id))
}

// ── Column groups (per board, Issue #104) ───────────────────────────────────────

export function listColumnGroupIds(root: string, boardId: string): Promise<string[]> {
  return listStems(colGroupsDir(root, boardId), '.md')
}

export async function readColumnGroup(
  root: string,
  boardId: string,
  id: string
): Promise<Loaded<ColumnGroup>> {
  const path = colGroupPath(root, boardId, id)
  const { text, mtimeMs } = await readText(path)
  const { data, body } = parseFrontmatter(text)
  const value = frontmatterToColumnGroup(data, id)
  if (!isEmptyEntityBody(body)) value.hasNote = true
  return { value, mtimeMs, path }
}

/** Every group on a board, in sibling order. Bodies stay on disk; `hasNote` says if there is one. */
export async function listColumnGroups(root: string, boardId: string): Promise<ColumnGroup[]> {
  const ids = await listColumnGroupIds(root, boardId)
  const groups = await Promise.all(ids.map(async (id) => (await readColumnGroup(root, boardId, id)).value))
  return groups.sort((a, b) => a.order - b.order)
}

/**
 * Write a group's fields, keeping whatever note is already in the file. Callers
 * only ever hold the metadata (the body is lazy), so the body has to come from
 * disk — as it does for a timeline unit.
 *
 * The frontmatter keys StoryLine doesn't know come from disk too (Issue #227).
 * Nothing in the app edits them, and callers such as the group form build a
 * fresh `ColumnGroup`, so the file is the one copy that is always complete.
 */
export async function writeColumnGroup(
  root: string,
  boardId: string,
  group: ColumnGroup,
  expectedMtimeMs?: number
): Promise<number> {
  const path = colGroupPath(root, boardId, group.id)
  let body = ''
  let toWrite = group
  if (await exists(path)) {
    const parsed = parseFrontmatter((await readText(path)).text)
    body = parsed.body
    const { extra: _stale, ...rest } = group
    const extra = frontmatterToColumnGroup(parsed.data, group.id).extra
    toWrite = extra ? { ...rest, extra } : rest
  }
  await io().mkdirp(colGroupsDir(root, boardId))
  return writeTextGuarded(path, serializeFrontmatter(columnGroupToFrontmatter(toWrite), body), expectedMtimeMs)
}

/**
 * Zyx Plot #73: set or clear a group's `date` / `end`. {@link writeColumnGroup}
 * takes a group's unknown keys from disk on purpose (the group form builds a
 * fresh group), so dates are written here: only those two keys change, every
 * other key and the note stay as they are.
 */
export async function writeColumnGroupDates(root: string, boardId: string, id: string, dates: { date?: string; end?: string }): Promise<void> {
  const path = colGroupPath(root, boardId, id)
  if (!(await exists(path))) throw new Error('That group no longer exists.')
  const parsed = parseFrontmatter((await readText(path)).text)
  const group = frontmatterToColumnGroup(parsed.data, id)
  const extra: Record<string, unknown> = { ...(group.extra ?? {}) }
  delete extra.date
  delete extra.end
  if (dates.date) extra.date = dates.date
  if (dates.date && dates.end) extra.end = dates.end
  const { extra: _old, ...rest } = group
  const toWrite: ColumnGroup = Object.keys(extra).length ? { ...rest, extra } : rest
  await writeTextGuarded(path, serializeFrontmatter(columnGroupToFrontmatter(toWrite), parsed.body))
}

export function deleteColumnGroup(root: string, boardId: string, id: string): Promise<void> {
  return removeFile(colGroupPath(root, boardId, id))
}

// ── Entity body (character / timeline / colgroup markdown body, for the editor) ──

type BodyKind = 'character' | 'timeline' | 'colgroup'
const entityPath = (root: string, boardId: string, kind: BodyKind, id: string): string =>
  kind === 'character'
    ? charPath(root, boardId, id)
    : kind === 'timeline'
      ? timelinePath(root, boardId, id)
      : colGroupPath(root, boardId, id)

/** Read the markdown body (prose after frontmatter) of a character/timeline file. */
export async function readEntityBody(
  root: string,
  boardId: string,
  kind: BodyKind,
  id: string
): Promise<string> {
  const { text } = await readText(entityPath(root, boardId, kind, id))
  return parseFrontmatter(text).body
}

/** Write a new body to a character/timeline file, preserving its frontmatter exactly. */
export async function writeEntityBody(
  root: string,
  boardId: string,
  kind: BodyKind,
  id: string,
  body: string
): Promise<void> {
  const path = entityPath(root, boardId, kind, id)
  const { data } = parseFrontmatter((await readText(path)).text)
  // A character body of nothing but empty `## Notes` / `## Research` headings is
  // "no note" to the Characters tab, so it is not worth keeping on disk either.
  await writeTextGuarded(
    path,
    serializeFrontmatter(data, kind === 'character' ? normalizeEntityBody(body) : body)
  )
}

// ── Notes (per board) ───────────────────────────────────────────────────────────

export function listNoteIds(root: string, boardId: string): Promise<string[]> {
  return listStems(notesDir(root, boardId), '.md')
}

export async function readNote(root: string, boardId: string, id: string): Promise<Loaded<Note>> {
  const path = notePath(root, boardId, id)
  const { text, mtimeMs } = await readText(path)
  const { data, body } = parseFrontmatter(text)
  return { value: frontmatterToNote(data, id, body), mtimeMs, path }
}

export async function listNotes(root: string, boardId: string): Promise<Note[]> {
  const ids = await listNoteIds(root, boardId)
  return Promise.all(ids.map(async (id) => (await readNote(root, boardId, id)).value))
}

export async function writeNote(
  root: string,
  boardId: string,
  note: Note,
  expectedMtimeMs?: number
): Promise<number> {
  await io().mkdirp(notesDir(root, boardId))
  const out = serializeFrontmatter(noteToFrontmatter(note), note.body)
  return writeTextGuarded(notePath(root, boardId, note.id), out, expectedMtimeMs)
}

/**
 * One note's metadata — everything except the body. The file is read whole (uid
 * and title live in the frontmatter) but the body is dropped, with `hasBody`
 * recording whether it held anything (issue #46). This is the per-note unit a
 * focused reload re-reads (#131); `listNoteMetas` is the whole-board sweep.
 */
export async function readNoteMeta(root: string, boardId: string, id: string): Promise<Note> {
  const { value } = await readNote(root, boardId, id)
  const meta: Note = { ...value, body: '' }
  if (value.body.trim() !== '') meta.hasBody = true
  return meta
}

/**
 * Note metadata for a board — everything except the body. Used for board/list
 * views (cards show only the title now); the body is fetched lazily when a note
 * popup opens.
 */
export async function listNoteMetas(root: string, boardId: string): Promise<Note[]> {
  const ids = await listNoteIds(root, boardId)
  return Promise.all(ids.map((id) => readNoteMeta(root, boardId, id)))
}

export function deleteNote(root: string, boardId: string, id: string): Promise<void> {
  return removeFile(notePath(root, boardId, id))
}

/** Rename a note's markdown file within a board (uid/frontmatter untouched). */
export async function renameNoteFile(
  root: string,
  boardId: string,
  oldId: string,
  newId: string
): Promise<void> {
  await moveFile(notePath(root, boardId, oldId), notePath(root, boardId, newId))
}

// ── Boards ───────────────────────────────────────────────────────────────────

/** Board ids = subfolders of boards/ that contain a board.json. */
export async function listBoardIds(root: string): Promise<string[]> {
  let folders: string[]
  try {
    folders = (await io().list(boardsDir(root))).folders
  } catch (err) {
    if (isEnoent(err)) return []
    throw err
  }
  const dirs = folders.filter((name) => !name.startsWith('.'))
  const withBoard = await Promise.all(dirs.map(async (d) => ((await exists(boardFile(root, d))) ? d : null)))
  return withBoard.filter((d): d is string => d !== null).sort()
}

/**
 * The board with `text` as its description (Zyx Plot #34): trimmed, and the key
 * left out when that leaves nothing. Kept right after `name`, so board.json
 * reads id, name, description.
 */
export function withDescription(board: Board, text: string | undefined): Board {
  const { id, name, description: _old, ...rest } = board
  const clean = text?.trim() ?? ''
  return clean ? { id, name, description: clean, ...rest } : { id, name, ...rest }
}

/** Backfill fields added in later versions so older board files stay valid. */
/** A board's % complete (Zyx Plot #63), as a key to spread in: none when it isn't set. */
const withBoardProgress = (p: number | undefined): { progress?: number } => (p === undefined ? {} : { progress: p })

function normalizeBoard(raw: Partial<Board> & { id: string; name: string }): Board {
  return {
    id: raw.id,
    name: raw.name,
    ...(typeof raw.description === 'string' && raw.description.trim() ? { description: raw.description } : {}),
    // Zyx Plot #63: kept only when it reads as a % (StoryLine drops it until StoryLine#248).
    ...withBoardProgress(normalizeProgress(raw.progress)),
    cards: raw.cards ?? [],
    hiddenRows: raw.hiddenRows ?? [],
    hiddenCols: raw.hiddenCols ?? [],
    presets: raw.presets ?? [],
    // Absent (pre-v0.6.0) must stay null, not become []: null means "every
    // character is a row", [] means "no character is". Collapsing them would
    // empty every existing board on upgrade.
    members: Array.isArray(raw.members)
      ? raw.members.filter((m): m is string => typeof m === 'string')
      : null,
    rowOrder: raw.rowOrder ?? [],
    rowGroupOrder: raw.rowGroupOrder ?? [],
    colOrder: raw.colOrder ?? [],
    collapsedRowGroups: raw.collapsedRowGroups ?? [],
    collapsedColGroups: raw.collapsedColGroups ?? [],
    // Kept out of the object unless true, so a board that never used the row-kind
    // toggles is written back without the keys (Issue #119).
    ...(raw.hidePlotRows ? { hidePlotRows: true } : {}),
    ...(raw.hideCharacterRows ? { hideCharacterRows: true } : {}),
    ...(raw.hideManuscriptRow ? { hideManuscriptRow: true } : {}),
    zoom: raw.zoom ?? 1,
    views: raw.views ?? [],
    rowHeaderWidth: normalizeRowHeaderWidth(raw.rowHeaderWidth)
  }
}

export async function readBoard(root: string, boardId: string): Promise<Loaded<Board>> {
  const path = boardFile(root, boardId)
  const { text, mtimeMs } = await readText(path)
  const value = normalizeBoard(JSON.parse(text) as Partial<Board> & { id: string; name: string })
  return { value, mtimeMs, path }
}

export async function listBoards(root: string): Promise<Board[]> {
  const ids = await listBoardIds(root)
  return Promise.all(ids.map(async (id) => (await readBoard(root, id)).value))
}

export async function writeBoard(
  root: string,
  board: Board,
  expectedMtimeMs?: number
): Promise<number> {
  await io().mkdirp(boardDir(root, board.id))
  return writeTextGuarded(boardFile(root, board.id), JSON.stringify(board, null, 2) + '\n', expectedMtimeMs)
}

export async function deleteBoard(root: string, boardId: string): Promise<void> {
  await io().removeDir(boardDir(root, boardId))
  // The whole folder went; its board.json stands for it in the journal, which is
  // enough for the index to see a board vanish and rebuild (#187).
  recordTouch(boardFile(root, boardId), 'unlink')
}

// ── Family-tree views (per board) ────────────────────────────────────────────

export function listViewIds(root: string, boardId: string): Promise<string[]> {
  return listStems(viewsDir(root, boardId), '.json')
}

export async function readView(root: string, boardId: string, id: string): Promise<Loaded<View>> {
  const path = viewPath(root, boardId, id)
  const { text, mtimeMs } = await readText(path)
  return { value: normalizeView(JSON.parse(text) as Partial<View>, id), mtimeMs, path }
}

/**
 * Every view on a board, in `board.views` order. A view file not listed there
 * (added externally) is appended rather than hidden, mirroring how `loadSnapshot`
 * treats board folders missing from `project.boards`.
 */
export async function listViews(root: string, boardId: string, order: string[] = []): Promise<View[]> {
  const onDisk = await listViewIds(root, boardId)
  const ordered = order.filter((id) => onDisk.includes(id))
  const extra = onDisk.filter((id) => !ordered.includes(id))
  return Promise.all([...ordered, ...extra].map(async (id) => (await readView(root, boardId, id)).value))
}

export async function writeView(
  root: string,
  boardId: string,
  view: View,
  expectedMtimeMs?: number
): Promise<number> {
  await io().mkdirp(viewsDir(root, boardId))
  return writeTextGuarded(
    viewPath(root, boardId, view.id),
    JSON.stringify(view, null, 2) + '\n',
    expectedMtimeMs
  )
}

export function deleteView(root: string, boardId: string, id: string): Promise<void> {
  return removeFile(viewPath(root, boardId, id))
}

// ── Assets (per board, Issue #61) ────────────────────────────────────────────

/** Filenames present in a board's assets folder. Empty when there is none. */
export async function listAssets(root: string, boardId: string): Promise<string[]> {
  try {
    const names = (await io().list(assetsDir(root, boardId))).files
    return names.filter((n) => !n.startsWith('.')).sort()
  } catch {
    return []
  }
}

/** Absolute path of one asset. Callers must have validated `file` is a bare name. */
export function assetPath(root: string, boardId: string, file: string): string {
  return join(assetsDir(root, boardId), file)
}

/**
 * Write an imported file into the board's assets folder.
 *
 * The name is slugified (keeping its extension) and de-duplicated against what
 * is already there, so importing `Screen Shot 2026.png` twice yields
 * `screen-shot-2026.png` and `screen-shot-2026-2.png` rather than an overwrite.
 */
export async function writeAsset(
  root: string,
  boardId: string,
  file: AssetImport
): Promise<AssetRef> {
  if (!isAllowedAsset(file.name)) {
    throw new Error(`Unsupported file type: ${basename(file.name)}`)
  }
  // Zyx Plot: `data` is already the bytes (see AssetImport), so no base64
  // decoding and no Node `Buffer` (works on desktop and mobile).
  const bytes = file.data
  const size = bytes.byteLength
  if (size > MAX_ASSET_BYTES) {
    throw new Error(
      `That file is ${(size / 1024 / 1024).toFixed(1)} MB — the limit is ` +
        `${MAX_ASSET_BYTES / 1024 / 1024} MB.`
    )
  }

  const dot = file.name.lastIndexOf('.')
  const stem = dot > 0 ? file.name.slice(0, dot) : file.name
  const ext = dot > 0 ? file.name.slice(dot).toLowerCase() : ''
  const taken = (await listAssets(root, boardId)).map((n) =>
    n.toLowerCase().endsWith(ext) ? n.slice(0, n.length - ext.length) : n
  )
  const name = uniqueSlug(stem, taken) + ext

  await io().writeBinary(assetPath(root, boardId, name), bytes)

  return {
    boardId,
    file: name,
    markdownPath: `${ASSETS_DIR}/${name}`,
    bytes: bytes.byteLength
  }
}
