/**
 * The main-process search index (Issues #59, #60).
 *
 * Note bodies are deliberately *not* in the project snapshot — `listNoteMetas`
 * drops them so opening a project stays fast. Search still needs them, so they
 * are read here into a per-root cache and matched with the shared, pure matcher
 * in `@shared/search`.
 *
 * Cache lifetime: invalidated whenever the app writes (every mutating IPC call
 * funnels through `snap`) and whenever the filesystem watcher reports an
 * external edit. Both hooks live in `src/main/ipc.ts`.
 */
import { SEARCH_KINDS, searchEntries, type SearchEntry, type SearchHit, type SearchScope } from '@shared/search'
import { listBoardIds, listCharacters, listNotes, listTimeline, readBoard, readEntityBody } from './repository'
import { normalizeEntityBody } from '@shared/entityBody'
import { normalize } from './paths'

/** Normalized root → its entries (Zyx Plot #162: two spellings of one root are one entry). */
const cache = new Map<string, SearchEntry[]>()

/** Drop the cached index for `root`, or every root when called with nothing. */
export function invalidateSearchIndex(root?: string): void {
  if (root === undefined) cache.clear()
  else cache.delete(normalize(root))
}

/** Read every searchable body in the project. Cached; see the module comment. */
async function entriesFor(root: string): Promise<SearchEntry[]> {
  const key = normalize(root)
  const cached = cache.get(key)
  if (cached) return cached

  const entries: SearchEntry[] = []
  const boardIds = await listBoardIds(root)
  // Schema 5 (Zyx Plot #83): characters are the project's. Each is listed once,
  // under the first board it is a row on (or the first board, if none), so a hit
  // still opens somewhere.
  const boards = await Promise.all(boardIds.map(async (id) => (await readBoard(root, id)).value))
  const homeOf = (id: string): string =>
    boards.find((b) => b.members === null || b.members.includes(id))?.id ?? boardIds[0] ?? ''
  for (const character of await listCharacters(root)) {
    const raw = await readEntityBody(root, '', 'character', character.id)
    entries.push({
      boardId: homeOf(character.id),
      kind: 'character',
      id: character.id,
      title: character.name,
      tags: character.tags ?? [],
      body: normalizeEntityBody(raw)
    })
  }

  for (const boardId of boardIds) {
    const [notes, timeline] = await Promise.all([listNotes(root, boardId), listTimeline(root, boardId)])

    for (const note of notes) {
      entries.push({
        boardId,
        kind: 'note',
        id: note.id,
        title: note.title,
        tags: note.tags ?? [],
        body: note.body ?? ''
      })
    }

    // A timeline unit keeps its seed template, so it is searchable alongside notes
    // (as is a character's body, its note — #33 — above).
    for (const unit of timeline) {
      const raw = await readEntityBody(root, boardId, 'timeline', unit.id)
      entries.push({
        boardId,
        kind: 'timeline',
        id: unit.id,
        title: unit.label,
        tags: unit.tags ?? [],
        body: normalizeEntityBody(raw)
      })
    }
  }

  cache.set(key, entries)
  return entries
}

/** Run a search. `scope.boardIds` empty means "every board" (#60). */
export async function searchProject(
  root: string,
  query: string,
  scope: SearchScope = {}
): Promise<SearchHit[]> {
  const entries = await entriesFor(root)
  return searchEntries(entries, query, { kinds: SEARCH_KINDS, ...scope })
}
