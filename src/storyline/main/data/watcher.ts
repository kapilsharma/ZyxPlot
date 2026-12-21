import type { ChangeType, ProjectChange } from '@shared/changes'
import { basename } from './paths'

/**
 * Zyx Plot: only the path classification is kept. StoryLine's `ProjectWatcher`
 * (a native recursive fs.watch) is replaced by Obsidian's vault events
 * (src/plugin/liveReload.ts), which feed the same `classify`. Paths are always
 * `/`-separated in the vault, so `sep` is `/`.
 */
const sep = '/'

/**
 * Map a changed file path (relative to root) to an entity change, if any.
 * Layout since schema 5 (Zyx Plot #66):
 *   project.json
 *   characters/<file>.md                   ← the project's pool of rows
 *   views/<file>.json                      ← family trees
 *   places/<file>.md                       ← where cards happen (Zyx Plot #115)
 *   boards/<id>/board.json
 *   boards/<id>/{timeline,colgroups,notes}/<file>.md
 */
export function classify(rel: string, type: ChangeType): ProjectChange | null {
  if (rel === 'project.json') return { kind: 'project', id: 'project', type }

  const parts = rel.split(sep)
  if (parts.length === 2) {
    const [sub, file] = parts
    if (sub === 'characters' && file.endsWith('.md')) return { kind: 'character', id: basename(file, '.md'), type }
    if (sub === 'places' && file.endsWith('.md')) return { kind: 'place', id: basename(file, '.md'), type }
    if (sub === 'views' && file.endsWith('.json')) return { kind: 'view', id: basename(file, '.json'), type }
  }
  // Everything else lives under boards/<boardId>/…
  if (parts[0] !== 'boards' || parts.length < 3) return null
  const boardId = parts[1]
  if (boardId.startsWith('.')) return null

  // boards/<id>/board.json
  if (parts.length === 3 && parts[2] === 'board.json') {
    return { kind: 'board', id: boardId, boardId, type }
  }

  // boards/<id>/<sub>/<file>.{md,json}
  if (parts.length === 4) {
    const sub = parts[2]
    const file = parts[3]
    const stem = (ext: string): string => basename(file, ext)
    if (sub === 'timeline' && file.endsWith('.md')) return { kind: 'timeline', id: stem('.md'), boardId, type }
    if (sub === 'colgroups' && file.endsWith('.md')) return { kind: 'colgroup', id: stem('.md'), boardId, type }
    if (sub === 'notes' && file.endsWith('.md')) return { kind: 'note', id: stem('.md'), boardId, type }
  }
  return null
}

/** Project-level folders of entities (schema 5). */
const PROJECT_FOLDERS = new Set(['characters', 'views', 'places'])

/** Dot-folders (`.git`, `.zn-story-line-backup-*`, …) are never project content. */
export const hidden = (rel: string): boolean => rel.split(sep).some((seg) => seg.startsWith('.') && seg.length > 1)

/**
 * A path that isn't an entity file but sits where whole folders of them live —
 * `boards/<id>` or `boards/<id>/<folder>`. A change there (a folder copied in,
 * deleted or renamed) can add or remove any number of entities at once, which
 * no focused reload can describe, so it is reported as its board going away:
 * `planReload` turns that into a full reload, which reads the board afresh if
 * it is in fact still there. Returns the board id, or null.
 */
export function folderBoard(rel: string): string | null {
  // The pool or the trees folder as a whole (schema 5): any board may be affected.
  if (PROJECT_FOLDERS.has(rel)) return '*'
  const parts = rel.split(sep)
  return parts[0] === 'boards' && (parts.length === 2 || parts.length === 3) && !parts[1].startsWith('.')
    ? parts[1]
    : null
}
