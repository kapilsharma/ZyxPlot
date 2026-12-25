/**
 * Finding outside changes Obsidian missed (#150).
 *
 * When many project files change at once outside Obsidian (a script, an AI
 * assistant, git, a sync tool), Obsidian's file watcher sometimes reports only
 * some of them. The ones it did report are the cue: the store then checks every
 * project file's size and modified time against what it last saw, and reloads
 * any that differ, appeared or went. Only metadata is read, so a check costs a
 * few milliseconds on a project of several hundred files.
 *
 * Only the files Zyx Plot reads are checked (the layout `classify` knows, plus
 * calendars.json): never a dot-folder such as a migration backup.
 */
import type { ChangeType } from '@shared/changes'
import { io, isEnoent } from '@main/data/io'
import { join } from '@main/data/paths'
import { CALENDARS_FILE } from '../core/calendars'

/** What a file looked like: enough to tell that it changed, without reading it. */
export interface Stamp {
  mtimeMs: number
  size: number
}

/** Project-relative path (`/`-separated) → its stamp. */
export type Stamps = Map<string, Stamp>

/** The files directly in `dir` with `ext`, skipping dot-files. None when the folder is missing. */
async function filesIn(dir: string, ext: string): Promise<string[]> {
  try {
    return (await io().list(dir)).files.filter((f) => f.endsWith(ext) && !f.startsWith('.'))
  } catch (err) {
    if (isEnoent(err)) return []
    throw err
  }
}

/** Board folders, skipping dot-folders. */
async function boardIds(root: string): Promise<string[]> {
  try {
    return (await io().list(join(root, 'boards'))).folders.filter((f) => !f.startsWith('.'))
  } catch (err) {
    if (isEnoent(err)) return []
    throw err
  }
}

/** Every file of the project Zyx Plot reads, relative to `root`. */
export async function projectFiles(root: string): Promise<string[]> {
  const out = ['project.json', CALENDARS_FILE]
  const folders: [string, string][] = [
    ['characters', '.md'],
    ['places', '.md'],
    ['views', '.json']
  ]
  for (const id of await boardIds(root)) {
    out.push(`boards/${id}/board.json`)
    for (const sub of ['timeline', 'colgroups', 'notes']) folders.push([`boards/${id}/${sub}`, '.md'])
  }
  const lists = await Promise.all(folders.map(async ([dir, ext]) => (await filesIn(join(root, dir), ext)).map((f) => `${dir}/${f}`)))
  return [...out, ...lists.flat()]
}

/** Stamp every project file. Files that don't exist (no calendars.json, say) are left out. */
export async function stampProject(root: string): Promise<Stamps> {
  const files = await projectFiles(root)
  const stats = await Promise.all(files.map((rel) => io().stat(join(root, rel)).catch(() => null)))
  const stamps: Stamps = new Map()
  files.forEach((rel, i) => {
    const s = stats[i]
    if (s && !s.isDirectory) stamps.set(rel, { mtimeMs: s.mtimeMs, size: s.size ?? -1 })
  })
  return stamps
}

/** What changed between two stamps of the project, as the vault events would have said it. */
export function stampChanges(before: Stamps, after: Stamps): { rel: string; type: ChangeType }[] {
  const out: { rel: string; type: ChangeType }[] = []
  for (const [rel, s] of after) {
    const old = before.get(rel)
    if (!old) out.push({ rel, type: 'add' })
    else if (old.mtimeMs !== s.mtimeMs || old.size !== s.size) out.push({ rel, type: 'change' })
  }
  for (const rel of before.keys()) if (!after.has(rel)) out.push({ rel, type: 'unlink' })
  return out
}
