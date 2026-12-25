// Zyx Plot: `io` and `paths` replace Node's `fs` and `path` (see io.ts).
import { io, isEnoent } from './io'
import { basename, join } from './paths'
import type { Board, Character, ColumnGroup, Note, Place, Project, TimelineUnit, View } from '@shared/types'
import { normalizeRowHeaderWidth } from '@shared/types'
import { isEmptyEntityBody, normalizeEntityBody } from '@shared/entityBody'
import { normalizeCardStatuses } from '@shared/cardStatus'
import { normalizeProgress } from '@shared/cardProgress'
import { manuscriptLevel } from '@shared/manuscript'
import { withStructures } from '@shared/structure'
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
  frontmatterToPlace,
  frontmatterToTimelineUnit,
  noteToFrontmatter,
  normalizeView,
  placeToFrontmatter,
  timelineUnitToFrontmatter
} from './mappers'
import { withoutGroup } from '@shared/pool'

/**
 * High-level read/write over a project folder.
 *
 * Since schema v2, timeline units, column groups and notes are **per board** and
 * live under `boards/<boardId>/{timeline,colgroups,notes}/`; the board file is
 * `boards/<boardId>/board.json`. Since schema 5 (Zyx Plot #66) characters,
 * family trees and assets belong to the **project**: `<project>/characters/`,
 * `<project>/views/`, `<project>/assets/`. Markdown entities round-trip
 * frontmatter while preserving the body; boards and project metadata are plain JSON.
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
/** The project's one pool of characters (schema 5, Zyx Plot #83). */
const charsDir = (root: string): string => join(root, 'characters')
const timelineDir = (root: string, boardId: string): string => join(boardDir(root, boardId), 'timeline')
/** The groups the columns hang under — Parts, Novels… (Issue #104). */
const colGroupsDir = (root: string, boardId: string): string => join(boardDir(root, boardId), 'colgroups')
const notesDir = (root: string, boardId: string): string => join(boardDir(root, boardId), 'notes')
/**
 * Family trees belong to the project (schema 5, Zyx Plot #86): a tree is about a
 * family, not one book, and every character is in the one pool.
 */
const viewsDir = (root: string): string => join(root, 'views')
/** Where cards happen (Zyx Plot #115): the project's. Made with the first place. */
const placesDir = (root: string): string => join(root, 'places')
/**
 * Images and other files referenced from the project's markdown (Issue #61).
 * One folder for the whole project since schema 5 (Zyx Plot #87), so a
 * character note and every board can use the same picture.
 */
export const assetsDir = (root: string): string => join(root, ASSETS_DIR)

const charPath = (root: string, id: string): string => join(charsDir(root), `${id}.md`)
const placePath = (root: string, id: string): string => join(placesDir(root), `${id}.md`)
const viewPath = (root: string, id: string): string => join(viewsDir(root), `${id}.json`)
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
    io().mkdirp(timelineDir(root, boardId)),
    io().mkdirp(colGroupsDir(root, boardId)),
    io().mkdirp(notesDir(root, boardId))
  ])
}

/** Create the project-level folders (schema 5): the character pool and the trees. */
export async function ensureProjectDirs(root: string): Promise<void> {
  await Promise.all([io().mkdirp(charsDir(root)), io().mkdirp(viewsDir(root))])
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
    ...withManuscriptLevel(manuscriptLevel(raw)),
    // Schema 5 (Zyx Plot #86): the trees' tab order. Absent = none listed.
    ...(Array.isArray(raw.views) ? { views: raw.views.filter((v): v is string => typeof v === 'string') } : {}),
    // Zyx Plot #108: additive; absent = families not yet written down from names.
    ...(raw.familiesFromNames === true ? { familiesFromNames: true } : {}),
    // Zyx Plot #139: additive; absent = new boards start with no structure.
    ...(typeof raw.defaultStructure === 'string' && raw.defaultStructure.trim()
      ? { defaultStructure: raw.defaultStructure }
      : {})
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

// ── Characters (the project's pool, schema 5) ──────────────────────────────────

export function listCharacterIds(root: string): Promise<string[]> {
  return listStems(charsDir(root), '.md')
}

/**
 * One character from the pool. `group` is per board (`board.rowGroups`, #85),
 * so a `group:` key in the file — typed by hand, say — is not read.
 */
export async function readCharacter(root: string, id: string): Promise<Loaded<Character>> {
  const path = charPath(root, id)
  const { text, mtimeMs } = await readText(path)
  const { data, body } = parseFrontmatter(text)
  const value = withoutGroup(frontmatterToCharacter(data, id))
  // The file is read whole anyway, so "does this character have a note?" is free
  // here — and the board (issue #41) needs it for every row at once.
  if (!isEmptyEntityBody(body)) value.hasNote = true
  return { value, mtimeMs, path }
}

/** Every character in the project, in id order. */
export async function listCharacters(root: string): Promise<Character[]> {
  const ids = await listCharacterIds(root)
  return Promise.all(ids.map(async (id) => (await readCharacter(root, id)).value))
}

/** Write a character to the pool. Its `group`, if any, is the caller's to put on a board. */
export async function writeCharacter(root: string, char: Character, expectedMtimeMs?: number): Promise<number> {
  const path = charPath(root, char.id)
  // New characters start with no body at all, and a file still carrying the old
  // empty skeleton sheds it here — the one place a character file is rewritten.
  let body = ''
  if (await exists(path)) {
    body = normalizeEntityBody(parseFrontmatter((await readText(path)).text).body)
  }
  await io().mkdirp(charsDir(root))
  return writeTextGuarded(
    path,
    serializeFrontmatter(characterToFrontmatter(withoutGroup(char)), body),
    expectedMtimeMs
  )
}

export function deleteCharacter(root: string, id: string): Promise<void> {
  return removeFile(charPath(root, id))
}

/** True when a character file with this id exists in the pool. */
export function characterExists(root: string, id: string): Promise<boolean> {
  return exists(charPath(root, id))
}

/**
 * Move a character's file to a new id. Only the explicit "rename file" action
 * does this — ids are otherwise frozen at creation, because every relation
 * (`father`, `mother`, `spouse`, and every board's `rowOrder`/cards) points at one.
 */
export async function renameCharacterFile(root: string, oldId: string, newId: string): Promise<void> {
  await moveFile(charPath(root, oldId), charPath(root, newId))
}

// ── Places (the project's, Zyx Plot #115) ───────────────────────────────────────

export async function readPlace(root: string, id: string): Promise<Loaded<Place>> {
  const path = placePath(root, id)
  const { text, mtimeMs } = await readText(path)
  const { data, body } = parseFrontmatter(text)
  const value = frontmatterToPlace(data, id)
  if (!isEmptyEntityBody(body)) value.hasNote = true
  return { value, mtimeMs, path }
}

/** Every place in the project, in id order; none when there is no `places/` folder. */
export async function listPlaces(root: string): Promise<Place[]> {
  const ids = await listStems(placesDir(root), '.md')
  return Promise.all(ids.map(async (id) => (await readPlace(root, id)).value))
}

/**
 * Write a place's name and icon. Its description and any keys Zyx Plot doesn't
 * know come from the file on disk, the one copy that is always complete.
 */
export async function writePlace(root: string, place: Place): Promise<number> {
  const path = placePath(root, place.id)
  let body = ''
  let extra = place.extra
  if (await exists(path)) {
    const parsed = parseFrontmatter((await readText(path)).text)
    body = parsed.body
    extra = frontmatterToPlace(parsed.data, place.id).extra
  }
  await io().mkdirp(placesDir(root))
  return writeTextGuarded(path, serializeFrontmatter(placeToFrontmatter({ ...place, extra }), body))
}

/** To the trash where the file system has one, as a card's note (#97). */
export async function deletePlaceFile(root: string, id: string): Promise<void> {
  const fs = io()
  const path = placePath(root, id)
  if (!fs.trashFile) return removeFile(path)
  await fs.trashFile(path)
  recordTouch(path, 'unlink')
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

type BodyKind = 'character' | 'timeline' | 'colgroup' | 'place'
/** A character or a place is the project's whatever board asks; columns and groups are the board's. */
const entityPath = (root: string, boardId: string, kind: BodyKind, id: string): string =>
  kind === 'character'
    ? charPath(root, id)
    : kind === 'place'
      ? placePath(root, id)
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

/** Zyx Plot #97: to the trash where the file system has one, so it can be got back. */
export function deleteNote(root: string, boardId: string, id: string): Promise<void> {
  const fs = io()
  const path = notePath(root, boardId, id)
  return fs.trashFile ? fs.trashFile(path) : removeFile(path)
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
    // Zyx Plot #106: the board's own Manuscript level, only when it is one.
    ...withManuscriptLevel(manuscriptLevel(raw)),
    zoom: raw.zoom ?? 1,
    views: raw.views ?? [],
    rowHeaderWidth: normalizeRowHeaderWidth(raw.rowHeaderWidth),
    // Schema 5 (Zyx Plot #85): left out when no row has a group.
    ...withRowGroups(raw.rowGroups),
    // Zyx Plot #139: story structures, left out when the board never used one.
    ...withStructures(raw)
  }
}

/** A board's `rowGroups`, as a key to spread in: only string labels, none when empty. */
function withRowGroups(raw: unknown): { rowGroups?: Record<string, string> } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const groups: Record<string, string> = {}
  for (const [id, label] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof label === 'string' && label.trim()) groups[id] = label
  }
  return Object.keys(groups).length > 0 ? { rowGroups: groups } : {}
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
  // Zyx Plot #131: to the trash, notes, columns and all, so it can be got back.
  const fs = io()
  if (fs.trashDir) await fs.trashDir(boardDir(root, boardId))
  else await fs.removeDir(boardDir(root, boardId))
  // The whole folder went; its board.json stands for it in the journal, which is
  // enough for the index to see a board vanish and rebuild (#187).
  recordTouch(boardFile(root, boardId), 'unlink')
}

// ── Family-tree views (the project's, schema 5) ─────────────────────────────────

export function listViewIds(root: string): Promise<string[]> {
  return listStems(viewsDir(root), '.json')
}

export async function readView(root: string, id: string): Promise<Loaded<View>> {
  const path = viewPath(root, id)
  const { text, mtimeMs } = await readText(path)
  return { value: normalizeView(JSON.parse(text) as Partial<View>, id), mtimeMs, path }
}

/**
 * Every tree in the project, in `order` (`project.views`). A tree file not
 * listed there (added externally) is appended rather than hidden, mirroring how
 * `loadSnapshot` treats board folders missing from `project.boards`.
 */
export async function listViews(root: string, order: string[] = []): Promise<View[]> {
  const onDisk = await listViewIds(root)
  const ordered = order.filter((id) => onDisk.includes(id))
  const extra = onDisk.filter((id) => !ordered.includes(id))
  return Promise.all([...ordered, ...extra].map(async (id) => (await readView(root, id)).value))
}

export async function writeView(root: string, view: View, expectedMtimeMs?: number): Promise<number> {
  await io().mkdirp(viewsDir(root))
  return writeTextGuarded(viewPath(root, view.id), JSON.stringify(view, null, 2) + '\n', expectedMtimeMs)
}

export function deleteView(root: string, id: string): Promise<void> {
  return removeFile(viewPath(root, id))
}

// ── Assets (the project's, Issue #61; one folder since schema 5, Zyx Plot #87) ──

/** Filenames present in the project's assets folder. Empty when there is none. */
export async function listAssets(root: string): Promise<string[]> {
  try {
    const names = (await io().list(assetsDir(root))).files
    return names.filter((n) => !n.startsWith('.')).sort()
  } catch {
    return []
  }
}

/** Absolute path of one asset. Callers must have validated `file` is a bare name. */
export function assetPath(root: string, file: string): string {
  return join(assetsDir(root), file)
}

/**
 * Write an imported file into the project's assets folder. `boardId` is the
 * board the import came from; it is only echoed back in the reply.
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
  const taken = (await listAssets(root)).map((n) =>
    n.toLowerCase().endsWith(ext) ? n.slice(0, n.length - ext.length) : n
  )
  const name = uniqueSlug(stem, taken) + ext

  await io().writeBinary(assetPath(root, name), bytes)

  return {
    boardId,
    file: name,
    markdownPath: `${ASSETS_DIR}/${name}`,
    bytes: bytes.byteLength
  }
}
