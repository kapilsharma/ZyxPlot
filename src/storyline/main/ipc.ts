/*
 * Zyx Plot: StoryLine's IPC handlers, run in-process. `electron` resolves to
 * src/storyline/main/electronShim.ts (an in-process `ipcMain`), so the handler
 * bodies — every mutation the app can make — stay StoryLine's own. Removed: the
 * file watcher (Obsidian vault events replace it), app config and recent
 * projects, OS dialogs, the static-site export and PDF rendering. Document
 * export hands its Markdown to the plugin (`documentSink`). Each change is
 * marked `Zyx Plot:`.
 */
import { ipcMain, documentSink } from 'electron'
import type { Card, Character, ColumnGroup, Note, Place, TimelineUnit, View } from '@shared/types'
import { withRowGroup } from '@shared/pool'
import { boardNames, mergeInView, mergeOnBoard, mergeReferences, mergedCharacter, mergedNote, viewNames } from '@shared/merge'
import { isEmptyEntityBody } from '@shared/entityBody'
import { defaultView } from '@shared/types'
import { isManuscriptCard } from '@shared/manuscript'
import { cleanPlaceName, placeNameProblem } from '@shared/places'
import type { DocExportOptions, EntityBodyKind, NewCardInput, SnapshotReply } from '@shared/ipc'
import type { ProjectChange } from '@shared/changes'
import type { ProjectMeta } from '@shared/project'
import { applyMeta } from '@shared/project'
import { buildMarkdownExport } from '@shared/exportMarkdown'
import type { SearchScope } from '@shared/search'
import type { AssetImport } from '@shared/assets'
import { isImageAsset } from '@shared/assets'
import { assignFamilyColours, familiesIn } from '@shared/families'
import { buildGraph } from '@shared/graph'
import { filterSelection } from '@shared/selection'
import {
  buildColumnTree,
  canMoveUnder,
  collectColumnDescendants,
  nextOrder,
  orderedLeaves,
  planMove,
  planReorder,
  type ColumnPlacement,
  type ColumnRef
} from '@shared/columns'
import { structuresAfterDelete } from '@shared/structure'
import { defaultBoard, loadSnapshot } from './projectService'
import { uniqueSlug } from './data/slug'
import type { OutlineItem } from '@shared/outline'
import { newRefIndex } from '@shared/characterImport'
import { applyChildren, clearReferencesTo, retargetReferences, syncSpouses } from './data/relations'
import {
  deleteBoard,
  deleteCharacter,
  deleteColumnGroup,
  deleteNote,
  deletePlaceFile,
  deleteTimelineUnit,
  deleteView,
  ensureBoardDirs,
  listBoardIds,
  listCharacters,
  listColumnGroups,
  noteExists,
  listNotes,
  listPlaces,
  listTimeline,
  listViewIds,
  listViews,
  readBoard,
  withDescription,
  readEntityBody,
  readNote,
  readProject,
  readView,
  renameCharacterFile,
  renameNoteFile,
  writeBoard,
  writeCharacter,
  writeColumnGroup,
  writeColumnGroupDates,
  writeEntityBody,
  writeNote,
  writePlace,
  writeProject,
  writeAsset,
  listAssets,
  writeTimelineUnit,
  writeView
} from './data/repository'
import { uniqueNoteUid } from './data/uid'
import { invalidateSearchIndex, searchProject } from './data/searchIndex'
import { applyChanges, dropIndex, indexReply, indexSnapshot, noteKeys, openIndex, rebuildIndex } from './projectIndex'

const today = (): string => new Date().toISOString().slice(0, 10)

// Zyx Plot: Web Crypto's randomUUID replaces Node's (works on desktop and mobile).
const randomUUID = (): string => crypto.randomUUID()

/**
 * Zyx Plot: called when an external edit arrives (a vault event). An external
 * edit is the other way project content changes, so the search index has to
 * drop here too (Issue #59). Replaces StoryLine's `pushChange`. Given the
 * project's root, only that project's cache goes (#162); given nothing, all.
 */
export function noteExternalChange(root?: string): void {
  invalidateSearchIndex(root)
}

// ── Cascade helpers ─────────────────────────────────────────────────────────────

/** Remove a deleted character's cards/refs from one board. */
async function purgeCharacterFromBoard(root: string, boardId: string, id: string): Promise<void> {
  const { value: board } = await readBoard(root, boardId)
  if (!boardNames(board, id)) return
  await writeBoard(root, {
    ...withRowGroup(board, id, undefined),
    members: board.members ? board.members.filter((m) => m !== id) : null,
    cards: board.cards.filter((c) => c.rowId !== id),
    rowOrder: board.rowOrder.filter((r) => r !== id),
    rowGroupOrder: board.rowGroupOrder.filter((k) => k !== id),
    hiddenRows: board.hiddenRows.filter((r) => r !== id),
    presets: board.presets.map((p) => ({ ...p, hiddenRows: p.hiddenRows.filter((r) => r !== id) }))
  })
}

/**
 * Drop a deleted character from every tree in the project — membership, stored
 * position and hidden list. `layoutTree` would ignore the stale ids anyway, but
 * leaving them means the view file slowly fills with references to people who no
 * longer exist, and "+ Add person" counts would drift.
 */
async function purgeCharacterFromViews(root: string, id: string): Promise<void> {
  for (const view of await listViews(root)) {
    const inMembers = view.members?.includes(id) ?? false
    const inOverrides = id in (view.overrides ?? {})
    const inHidden = view.hidden.includes(id)
    if (!inMembers && !inOverrides && !inHidden) continue

    const overrides = { ...view.overrides }
    delete overrides[id]
    await writeView(root, {
      ...view,
      members: view.members ? view.members.filter((m) => m !== id) : null,
      hidden: view.hidden.filter((h) => h !== id),
      overrides
    })
  }
}

/** Point every tree in the project at a renamed character id. */
async function retargetCharacterInViews(root: string, oldId: string, newId: string): Promise<void> {
  for (const view of await listViews(root)) {
    const touches =
      view.root === oldId ||
      (view.members?.includes(oldId) ?? false) ||
      view.hidden.includes(oldId) ||
      view.collapsed.includes(oldId) ||
      oldId in (view.overrides ?? {})
    if (!touches) continue

    const overrides = { ...view.overrides }
    if (oldId in overrides) {
      overrides[newId] = overrides[oldId]
      delete overrides[oldId]
    }
    const swap = (list: string[]): string[] => list.map((x) => (x === oldId ? newId : x))
    await writeView(root, {
      ...view,
      root: view.root === oldId ? newId : view.root,
      members: view.members ? swap(view.members) : null,
      hidden: swap(view.hidden),
      collapsed: swap(view.collapsed),
      overrides
    })
  }
}

/**
 * Remove deleted timeline units' columns/cards, and deleted groups' collapse state, from their board.
 * Zyx Plot #144: story-structure beats on them move instead; `order` is the column order before the delete.
 */
async function purgeTimelineFromBoard(
  root: string,
  boardId: string,
  unitIds: string[],
  order: string[],
  groupIds: string[] = []
): Promise<void> {
  const gone = new Set(unitIds)
  const goneGroups = new Set(groupIds)
  // A manuscript card (#204) belongs to its cell, not to the units it happened
  // to span when created: deleting a chapter's first scene must not take the
  // chapter's prose with it. It goes only when its own column does.
  const keep = (c: Card): boolean =>
    isManuscriptCard(c) && c.cell
      ? !(c.cell.kind === 'unit' ? gone : goneGroups).has(c.cell.id)
      : !gone.has(c.colStart) && !gone.has(c.colEnd)
  const { value: board } = await readBoard(root, boardId)
  const structures = structuresAfterDelete(board.structures, gone, order)
  await writeBoard(root, {
    ...board,
    cards: board.cards.filter(keep),
    colOrder: board.colOrder.filter((c) => !gone.has(c)),
    hiddenCols: board.hiddenCols.filter((c) => !gone.has(c)),
    collapsedColGroups: board.collapsedColGroups.filter((g) => !goneGroups.has(g)),
    ...(structures ? { structures } : {})
  })
}

/** The board's full column order as it stands: read before a delete, for {@link purgeTimelineFromBoard}. */
async function columnOrderOf(root: string, boardId: string): Promise<string[]> {
  const [groups, units] = await Promise.all([listColumnGroups(root, boardId), listTimeline(root, boardId)])
  return orderedLeaves(groups, units).map((u) => u.id)
}

/**
 * Apply a set of placements (from `planMove` / `planReorder`) to the files they
 * name. Each is a read-modify-write of one group or column; the body of each file
 * is preserved by the writers.
 */
async function applyPlacements(
  root: string,
  boardId: string,
  placements: ColumnPlacement[]
): Promise<void> {
  if (placements.length === 0) return
  const [groups, units] = await Promise.all([listColumnGroups(root, boardId), listTimeline(root, boardId)])
  for (const { ref, parent, order } of placements) {
    if (ref.kind === 'node') {
      const g = groups.find((x) => x.id === ref.id)
      if (!g) continue
      const { parent: _old, ...rest } = g
      await writeColumnGroup(root, boardId, { ...rest, order, ...(parent !== null ? { parent } : {}) })
    } else {
      const u = units.find((x) => x.id === ref.id)
      if (!u) continue
      const { parent: _old, ...rest } = u
      await writeTimelineUnit(root, boardId, { ...rest, order, ...(parent !== null ? { parent } : {}) })
    }
  }
}

/** Remove cards referencing a deleted note (by uid) from its board. */
async function purgeCardsByNoteUid(root: string, boardId: string, uid: string): Promise<void> {
  const { value: board } = await readBoard(root, boardId)
  const cards = board.cards.filter((c) => c.noteUid !== uid)
  if (cards.length !== board.cards.length) await writeBoard(root, { ...board, cards })
}

/**
 * Point a board's own character references at a renamed id. The board file
 * keys rows by character id in five places, and missing any of them silently
 * drops the row's cards, its position in the order, or its group.
 */
async function retargetCharacterOnBoard(
  root: string,
  boardId: string,
  oldId: string,
  newId: string
): Promise<void> {
  const { value: board } = await readBoard(root, boardId)
  if (!boardNames(board, oldId)) return
  const swap = (id: string): string => (id === oldId ? newId : id)
  const group = board.rowGroups?.[oldId]
  await writeBoard(root, {
    ...withRowGroup(withRowGroup(board, oldId, undefined), newId, group),
    members: board.members ? board.members.map(swap) : null,
    cards: board.cards.map((c) => (c.rowId === oldId ? { ...c, rowId: newId } : c)),
    rowOrder: board.rowOrder.map(swap),
    rowGroupOrder: board.rowGroupOrder.map(swap),
    hiddenRows: board.hiddenRows.map(swap),
    presets: board.presets.map((p) => ({ ...p, hiddenRows: p.hiddenRows.map(swap) }))
  })
}

// ── Family-tree helpers ───────────────────────────────────────────────────────

/** Write a batch of characters. Used by the relation-fixup helpers. */
async function writeAll(root: string, characters: Character[]): Promise<void> {
  for (const c of characters) await writeCharacter(root, c)
}

/**
 * Make the load-time family colour assignment durable. Loading must never write,
 * so the colour a new family picks up is committed on the next character save.
 */
async function persistFamilyColours(root: string, characters: Character[]): Promise<void> {
  const { value: project, mtimeMs } = await readProject(root)
  const families = assignFamilyColours(familiesIn(characters), project.families)
  const changed =
    Object.keys(families).length !== Object.keys(project.families).length ||
    Object.entries(families).some(([k, v]) => project.families[k] !== v)
  if (changed) await writeProject(root, { ...project, families }, mtimeMs)
}

/** Persist the trees' tab order: the project's since schema 5 (Zyx Plot #86). */
async function writeViewOrder(root: string, views: string[]): Promise<void> {
  const { value: project, mtimeMs } = await readProject(root)
  await writeProject(root, { ...project, views }, mtimeMs)
}

// Zyx Plot: the window argument is unused (kept so StoryLine's tests call it unchanged).
export function registerIpc(_window?: unknown): void {
  // A fresh start: no project is open yet, so nothing is held (#184).
  dropIndex()

  // Every mutating handler funnels through here, which makes it the one place
  // the search index (Issue #59) has to be invalidated after an in-app write.
  //
  // The snapshot comes from the in-memory project index (#184): it re-reads only
  // the files written since the last call, not the whole project.
  const snap = async (root: string): Promise<SnapshotReply> => {
    invalidateSearchIndex(root)
    try {
      return await indexReply(root)
    } catch {
      // Google Drive can transiently return an empty/partial file immediately
      // after a write while it syncs. Retry once after a short pause.
      // Zyx Plot: window.setTimeout (popout windows; tests/setup.ts gives Node a `window`).
      await new Promise<void>((r) => window.setTimeout(r, 500))
      return indexReply(root)
    }
  }

  /**
   * A note id on the board that nothing uses: unique among the indexed notes, and
   * — the index can lag an external add by the watcher's debounce — checked on
   * disk too, so a new note can never overwrite a file it didn't know about.
   */
  const freeNoteId = async (root: string, boardId: string, base: string, taken: string[]): Promise<string> => {
    const used = [...taken]
    for (;;) {
      const id = uniqueSlug(base, used)
      if (!(await noteExists(root, boardId, id))) return id
      used.push(id)
    }
  }

  // ── Project lifecycle ──
  // Zyx Plot: no app config, recent projects or folder dialogs; the plugin's
  // commands create and choose projects (src/plugin/main.ts).
  ipcMain.handle('project:open', async (_e, root: string) => {
    // Zyx Plot: no recent-projects list, and vault events replace the watcher.
    return openIndex(root)
  })

  // A full reload is the backstop for anything a focused one can't patch, so it
  // reads the project from disk afresh rather than trusting the index.
  ipcMain.handle('project:reload', (_e, root: string) => {
    invalidateSearchIndex(root)
    return rebuildIndex(root)
  })
  // Focused live-reload (#131): read only the changed entities. A pure read, so
  // no search-index invalidation here — `pushChange` already did that when the
  // watcher event arrived.
  ipcMain.handle('project:reloadChanges', (_e, root: string, changes: ProjectChange[]) =>
    applyChanges(root, changes)
  )

  ipcMain.handle('project:saveMeta', async (_e, root: string, meta: ProjectMeta) => {
    const { value: project, mtimeMs } = await readProject(root)
    await writeProject(root, applyMeta(project, meta), mtimeMs)
    return snap(root)
  })

  ipcMain.handle('project:saveFamilies', async (_e, root: string, families: Record<string, string>) => {
    const { value: project, mtimeMs } = await readProject(root)
    await writeProject(root, { ...project, families }, mtimeMs)
    return snap(root)
  })

  // ── Characters (the project's pool, schema 5 — Zyx Plot #83) ──
  //
  // Every handler still takes the board it was called from: a character's group
  // (#85) and whether it is a row are that board's. The file itself is the pool's.
  ipcMain.handle(
    'character:save',
    async (_e, root: string, boardId: string, character: Character, addToBoard = false) => {
      const all = await listCharacters(root)
      let toSave = character
      if (!character.id) {
        toSave = { ...character, id: uniqueSlug(character.name || 'character', all.map((c) => c.id)) }
      }
      // `spouse` is symmetric with no natural owner, so saving one side writes the
      // other. Parents need no such fixup — they live on the child.
      const partners = syncSpouses(all, toSave)
      await writeCharacter(root, toSave)
      await writeAll(root, partners)
      await persistFamilyColours(root, [...all.filter((c) => c.id !== toSave.id), toSave])

      // The group is this board's (#85). Creating a character does *not* put them
      // on the board — that is the whole point of opt-in membership. The board's
      // own "+ Row" passes addToBoard, because a character created there was
      // created to be a row.
      if (boardId) {
        const { value: board, mtimeMs } = await readBoard(root, boardId)
        let next = withRowGroup(board, toSave.id, character.group)
        if (addToBoard && !character.id && next.members && !next.members.includes(toSave.id)) {
          next = { ...next, members: [...next.members, toSave.id] }
        }
        if (JSON.stringify(next) !== JSON.stringify(board)) await writeBoard(root, next, mtimeMs)
      }
      return snap(root)
    }
  )

  // "Add multiple characters" (Issue #175): rows already validated by
  // parseCharacterCsv. Family links between them arrive as newRef(i) and get
  // their real ids here. All of them join the pool, and the board as rows.
  ipcMain.handle(
    'character:addMany',
    async (_e, root: string, boardId: string, incoming: Character[]) => {
      const all = await listCharacters(root)
      // Re-checked here: the list may have changed since the dialog validated it,
      // and the rule is all-or-nothing. Names are unique across the whole project.
      const names = new Set(all.map((c) => c.name.trim().toLowerCase()))
      for (const c of incoming) {
        if (!c.name.trim()) throw new Error('Every character needs a name.')
        if (names.has(c.name.trim().toLowerCase())) throw new Error(`"${c.name}" already exists.`)
        names.add(c.name.trim().toLowerCase())
      }

      const taken = all.map((c) => c.id)
      const ids = incoming.map((c) => {
        const id = uniqueSlug(c.name, taken)
        taken.push(id)
        return id
      })
      const real = (ref: string): string => {
        const i = newRefIndex(ref)
        return i === null ? ref : ids[i]
      }
      const created = incoming.map((c, i): Character => {
        const out: Character = { ...c, id: ids[i] }
        if (c.father) out.father = real(c.father)
        if (c.mother) out.mother = real(c.mother)
        if (c.spouse) out.spouse = c.spouse.map(real)
        return out
      })

      await writeAll(root, created)
      // A new character married to an existing one: the existing side gains them too.
      const current = new Map([...all, ...created].map((c) => [c.id, c]))
      for (const c of created) {
        // Compared against a list without `c`, so every spouse it names counts as new.
        const others = [...current.values()].filter((o) => o.id !== c.id)
        const partners = syncSpouses(others, current.get(c.id)!)
        await writeAll(root, partners)
        for (const p of partners) current.set(p.id, p)
      }
      await persistFamilyColours(root, [...current.values()])

      const { value: board, mtimeMs } = await readBoard(root, boardId)
      let next = board
      for (const c of created) if (c.group) next = withRowGroup(next, c.id, c.group)
      if (next.members) {
        const add = created.map((c) => c.id).filter((id) => !next.members!.includes(id))
        if (add.length) next = { ...next, members: [...next.members, ...add] }
      }
      if (next !== board) await writeBoard(root, next, mtimeMs)
      return snap(root)
    }
  )

  // Delete everywhere (Zyx Plot #84): the file, and the character's cards, rows
  // and groups on every board, and their place on every tree.
  ipcMain.handle('character:delete', async (_e, root: string, _boardId: string, id: string) => {
    const all = await listCharacters(root)
    await deleteCharacter(root, id)
    for (const boardId of await listBoardIds(root)) await purgeCharacterFromBoard(root, boardId, id)
    await purgeCharacterFromViews(root, id)
    // An intentional delete should not leave a ghost node on the tree, so inbound
    // family references are cleared rather than left dangling.
    await writeAll(root, clearReferencesTo(all, id))
    return snap(root)
  })

  ipcMain.handle(
    'character:rename',
    async (_e, root: string, _boardId: string, oldId: string, newName: string) => {
      const all = await listCharacters(root)
      const current = all.find((c) => c.id === oldId)
      if (!current) throw new Error(`No character "${oldId}" in this project`)

      const newId = uniqueSlug(newName, all.filter((c) => c.id !== oldId).map((c) => c.id))
      if (newId === oldId) {
        await writeCharacter(root, { ...current, name: newName })
        return snap(root)
      }

      await renameCharacterFile(root, oldId, newId)
      await writeCharacter(root, { ...current, id: newId, name: newName })
      await writeAll(root, retargetReferences(all, oldId, newId))
      for (const boardId of await listBoardIds(root)) await retargetCharacterOnBoard(root, boardId, oldId, newId)
      await retargetCharacterInViews(root, oldId, newId)
      return snap(root)
    }
  )

  // Merge duplicates (Zyx Plot #88): `drop` folds into `keep` everywhere, then goes.
  ipcMain.handle('character:merge', async (_e, root: string, keepId: string, dropId: string) => {
    if (keepId === dropId) throw new Error('Pick two different characters to merge.')
    const all = await listCharacters(root)
    const keep = all.find((c) => c.id === keepId)
    const drop = all.find((c) => c.id === dropId)
    if (!keep || !drop) throw new Error('One of those characters is no longer in this project.')
    const [keepBody, dropBody] = await Promise.all([
      readEntityBody(root, '', 'character', keepId),
      readEntityBody(root, '', 'character', dropId)
    ])
    const merged = mergedCharacter(keep, drop)
    await writeCharacter(root, merged)
    if (!isEmptyEntityBody(dropBody)) {
      await writeEntityBody(root, '', 'character', keepId, mergedNote(keepBody, dropBody, drop.name))
    }
    await writeAll(root, mergeReferences(all, keepId, dropId))
    for (const boardId of await listBoardIds(root)) {
      const { value: board } = await readBoard(root, boardId)
      if (boardNames(board, dropId)) await writeBoard(root, mergeOnBoard(board, keepId, dropId))
    }
    for (const view of await listViews(root)) {
      if (viewNames(view, dropId)) await writeView(root, mergeInView(view, keepId, dropId))
    }
    await deleteCharacter(root, dropId)
    await persistFamilyColours(root, [...all.filter((c) => c.id !== keepId && c.id !== dropId), merged])
    return snap(root)
  })

  ipcMain.handle(
    'character:setChildren',
    async (_e, root: string, _boardId: string, parentId: string, childIds: string[]) => {
      const all = await listCharacters(root)
      const parent = all.find((c) => c.id === parentId)
      if (!parent) throw new Error(`No character "${parentId}" in this project`)
      await writeAll(root, applyChildren(all, parent, childIds))
      return snap(root)
    }
  )

  // ── Timeline (per board) ──
  ipcMain.handle('timeline:save', async (_e, root: string, boardId: string, unit: TimelineUnit) => {
    const [units, groups] = await Promise.all([listTimeline(root, boardId), listColumnGroups(root, boardId)])
    const tree = buildColumnTree(groups, units)
    // A parent that does not exist is no parent; a column must never be saved
    // pointing at nothing.
    const parent = unit.parent && tree.node(unit.parent) ? unit.parent : null
    const { parent: _p, ...rest } = unit
    let toSave: TimelineUnit = { ...rest, ...(parent ? { parent } : {}) }
    if (!unit.id) {
      toSave = {
        ...toSave,
        id: uniqueSlug(unit.label || 'unit', units.map((u) => u.id)),
        order: unit.order || nextOrder(tree, parent)
      }
    } else if (tree.parentOf({ kind: 'unit', id: unit.id }) !== parent) {
      // Moved to another parent through the form: it lands last there.
      toSave = { ...toSave, order: nextOrder(tree, parent) }
    }
    await writeTimelineUnit(root, boardId, toSave)
    return snap(root)
  })

  ipcMain.handle('timeline:delete', async (_e, root: string, boardId: string, id: string) => {
    const order = await columnOrderOf(root, boardId)
    await deleteTimelineUnit(root, boardId, id)
    await purgeTimelineFromBoard(root, boardId, [id], order)
    return snap(root)
  })

  // ── Column hierarchy (per board, Issue #104) ──
  ipcMain.handle('colgroup:save', async (_e, root: string, boardId: string, group: ColumnGroup) => {
    const label = group.label.trim()
    if (!label) throw new Error('A group needs a name.')
    const [groups, units] = await Promise.all([listColumnGroups(root, boardId), listTimeline(root, boardId)])
    const tree = buildColumnTree(groups, units)
    const parent = group.parent && tree.node(group.parent) ? group.parent : null
    const { parent: _p, hasNote: _h, ...rest } = group
    let toSave: ColumnGroup = { ...rest, type: 'colgroup', label, ...(parent ? { parent } : {}) }

    if (!group.id) {
      toSave = {
        ...toSave,
        id: uniqueSlug(label, groups.map((g) => g.id)),
        order: group.order || nextOrder(tree, parent)
      }
    } else {
      if (!canMoveUnder(tree, { kind: 'node', id: group.id }, parent)) {
        throw new Error('A group cannot be moved inside itself.')
      }
      // The id never changes, so renaming here leaves the note exactly where it was.
      if (tree.parentOf({ kind: 'node', id: group.id }) !== parent) {
        toSave = { ...toSave, order: nextOrder(tree, parent) }
      }
    }
    await writeColumnGroup(root, boardId, toSave)
    return snap(root)
  })

  // Zyx Plot #73: a group's dates, without touching anything else in its file.
  ipcMain.handle('colgroup:dates', async (_e, root: string, boardId: string, id: string, dates: { date?: string; end?: string }) => {
    await writeColumnGroupDates(root, boardId, id, dates)
    return snap(root)
  })

  ipcMain.handle('colgroup:delete', async (_e, root: string, boardId: string, id: string) => {
    const [groups, units] = await Promise.all([listColumnGroups(root, boardId), listTimeline(root, boardId)])
    const below = collectColumnDescendants(groups, units, id)
    const unitIds = below.flatMap((d) => (d.kind === 'unit' ? [d.unit.id] : []))
    const groupIds = [id, ...below.flatMap((d) => (d.kind === 'node' ? [d.node.id] : []))]
    const order = orderedLeaves(groups, units).map((u) => u.id)
    for (const unitId of unitIds) await deleteTimelineUnit(root, boardId, unitId)
    for (const groupId of groupIds) await deleteColumnGroup(root, boardId, groupId)
    await purgeTimelineFromBoard(root, boardId, unitIds, order, groupIds)
    return snap(root)
  })

  ipcMain.handle(
    'columns:reorder',
    async (_e, root: string, boardId: string, parentId: string | null, order: ColumnRef[]) => {
      const [groups, units] = await Promise.all([listColumnGroups(root, boardId), listTimeline(root, boardId)])
      await applyPlacements(root, boardId, planReorder(buildColumnTree(groups, units), parentId, order))
      return snap(root)
    }
  )

  ipcMain.handle(
    'columns:move',
    async (
      _e,
      root: string,
      boardId: string,
      ref: ColumnRef,
      newParentId: string | null,
      index?: number
    ) => {
      const [groups, units] = await Promise.all([listColumnGroups(root, boardId), listTimeline(root, boardId)])
      const placements = planMove(buildColumnTree(groups, units), ref, newParentId, index)
      if (!placements) throw new Error('That move is not allowed — a group cannot go inside itself.')
      await applyPlacements(root, boardId, placements)
      return snap(root)
    }
  )

  ipcMain.handle(
    'colgroup:wrap',
    async (_e, root: string, boardId: string, unitId: string, label: string, moveNote: boolean) => {
      const [groups, units] = await Promise.all([listColumnGroups(root, boardId), listTimeline(root, boardId)])
      const unit = units.find((u) => u.id === unitId)
      if (!unit) throw new Error(`No column "${unitId}" on board "${boardId}"`)
      const tree = buildColumnTree(groups, units)
      const parent = tree.parentOf({ kind: 'unit', id: unitId })

      // The new group takes the column's slot, and the column becomes its first child.
      const name = label.trim() || unit.label
      const id = uniqueSlug(name, groups.map((g) => g.id))
      await writeColumnGroup(root, boardId, {
        id,
        type: 'colgroup',
        label: name,
        order: unit.order,
        ...(parent ? { parent } : {})
      })
      const { parent: _old, ...rest } = unit
      await writeTimelineUnit(root, boardId, { ...rest, order: 1, parent: id })

      if (moveNote && unit.hasNote) {
        const note = await readEntityBody(root, boardId, 'timeline', unitId)
        await writeEntityBody(root, boardId, 'colgroup', id, note)
        await writeEntityBody(root, boardId, 'timeline', unitId, '')
      }
      return snap(root)
    }
  )

  // "Add multiple chapters" (Issue #172): a whole pasted outline in one call, so
  // 29 chapters cost one snapshot, not 29. New items land after what is there.
  ipcMain.handle(
    'columns:addOutline',
    async (_e, root: string, boardId: string, items: OutlineItem[]) => {
      const [groups, units] = await Promise.all([listColumnGroups(root, boardId), listTimeline(root, boardId)])
      const tree = buildColumnTree(groups, units)
      const groupIds = groups.map((g) => g.id)
      const unitIds = units.map((u) => u.id)

      const add = async (list: OutlineItem[], parent: string | null, firstOrder: number): Promise<void> => {
        let order = firstOrder
        for (const item of list) {
          const label = item.label.trim()
          if (!label) continue
          const placed = { label, order: order++, ...(parent ? { parent } : {}) }
          if (item.kind === 'unit') {
            const id = uniqueSlug(label, unitIds)
            unitIds.push(id)
            await writeTimelineUnit(root, boardId, { id, ...placed })
          } else {
            const id = uniqueSlug(label, groupIds)
            groupIds.push(id)
            await writeColumnGroup(root, boardId, { id, type: 'colgroup', ...placed })
            await add(item.children ?? [], id, 1)
          }
        }
      }
      await add(items, null, nextOrder(tree, null))
      return snap(root)
    }
  )

  // ── Notes (per board) ──
  ipcMain.handle('note:save', async (_e, root: string, boardId: string, note: Note) => {
    let toSave = note
    // Only a new note, or one without a uid, needs to know what else is there —
    // an ordinary autosave goes straight to the write.
    if (!note.id || !note.uid) {
      const { ids, uids } = await noteKeys(root, boardId)
      if (!note.id) toSave = { ...toSave, id: await freeNoteId(root, boardId, note.title || 'note', ids) }
      // Lazy uid assignment (e.g. first in-app write of an externally-created note).
      if (!toSave.uid) toSave = { ...toSave, uid: uniqueNoteUid(uids) }
    }
    await writeNote(root, boardId, toSave)
    return snap(root)
  })

  ipcMain.handle('note:delete', async (_e, root: string, boardId: string, id: string) => {
    let uid: string | undefined
    try {
      uid = (await readNote(root, boardId, id)).value.uid
    } catch {
      // already gone
    }
    await deleteNote(root, boardId, id)
    if (uid) await purgeCardsByNoteUid(root, boardId, uid)
    return snap(root)
  })

  ipcMain.handle('note:get', async (_e, root: string, boardId: string, id: string) => {
    return (await readNote(root, boardId, id)).value
  })

  ipcMain.handle('note:rename', async (_e, root: string, boardId: string, oldId: string, newName: string) => {
    const metas = (await indexSnapshot(root)).boards.find((b) => b.board.id === boardId)?.notes ?? []
    const others = metas.map((n) => n.id).filter((nid) => nid !== oldId)
    const wanted = uniqueSlug(newName || oldId, others)
    const newId = wanted === oldId ? oldId : await freeNoteId(root, boardId, newName || oldId, others)
    if (newId !== oldId) {
      await renameNoteFile(root, boardId, oldId, newId)
      // Fix filename-based `related:` links in the board's other notes (§6). The
      // index holds every note's `related:`, so only the notes that link here
      // are read whole.
      for (const meta of metas) {
        if (meta.id === oldId || !meta.related?.some((r) => r.file === `${oldId}.md`)) continue
        const { value: n } = await readNote(root, boardId, meta.id)
        if (n.related?.some((r) => r.file === `${oldId}.md`)) {
          const related = n.related.map((r) => (r.file === `${oldId}.md` ? { ...r, file: `${newId}.md` } : r))
          await writeNote(root, boardId, { ...n, related })
        }
      }
    }
    return snap(root)
  })

  // ── Places (the project's, Zyx Plot #115) ──
  ipcMain.handle('place:save', async (_e, root: string, place: Place) => {
    // Read from disk: a place may have just been added outside Zyx Plot.
    const places = await listPlaces(root)
    const problem = placeNameProblem(places, place.name, place.id)
    if (problem) throw new Error(problem)
    const name = cleanPlaceName(place.name)
    const id = place.id || uniqueSlug(name, places.map((p) => p.id))
    await writePlace(root, { ...place, id, name })
    return snap(root)
  })

  // The cards stay and lose the place; only the place's own note goes. That goes
  // last, so a failure part-way never leaves cards naming a place that is gone.
  ipcMain.handle('place:delete', async (_e, root: string, id: string) => {
    for (const { board, notes } of (await indexSnapshot(root)).boards) {
      for (const meta of notes) {
        if (!meta.places?.includes(id)) continue
        const { value: note } = await readNote(root, board.id, meta.id)
        const { places, ...rest } = note
        const left = (places ?? []).filter((p) => p !== id)
        await writeNote(root, board.id, left.length > 0 ? { ...rest, places: left } : rest)
      }
    }
    await deletePlaceFile(root, id)
    return snap(root)
  })

  // ── Boards ──
  ipcMain.handle('board:save', async (_e, root: string, board) => {
    await writeBoard(root, board)
    return snap(root)
  })

  ipcMain.handle('board:create', async (_e, root: string, name: string, description?: string) => {
    const existing = await listBoardIds(root)
    const id = uniqueSlug(name || 'board', existing)
    await ensureBoardDirs(root, id)
    await writeBoard(root, withDescription(defaultBoard(id, name.trim() || 'New Board'), description))
    const { value: project, mtimeMs } = await readProject(root)
    await writeProject(root, { ...project, boards: [...project.boards, id] }, mtimeMs)
    return snap(root)
  })

  // `description` undefined keeps the board's own; '' clears it (Zyx Plot #34).
  ipcMain.handle('board:rename', async (_e, root: string, id: string, name: string, description?: string) => {
    const { value: board } = await readBoard(root, id)
    const renamed = { ...board, name }
    await writeBoard(root, description === undefined ? renamed : withDescription(renamed, description))
    return snap(root)
  })

  ipcMain.handle('board:delete', async (_e, root: string, id: string) => {
    await deleteBoard(root, id)
    const { value: project, mtimeMs } = await readProject(root)
    await writeProject(root, { ...project, boards: project.boards.filter((b) => b !== id) }, mtimeMs)
    return snap(root)
  })

  ipcMain.handle('board:reorder', async (_e, root: string, orderedIds: string[]) => {
    const { value: project, mtimeMs } = await readProject(root)
    const known = new Set(project.boards)
    // Keep only real board ids in the requested order, then append any the
    // caller omitted so no board is ever dropped from project.boards.
    const next = orderedIds.filter((id) => known.has(id))
    for (const id of project.boards) if (!next.includes(id)) next.push(id)
    await writeProject(root, { ...project, boards: next }, mtimeMs)
    return snap(root)
  })

  // ── Family trees (the project's, schema 5 — Zyx Plot #86) ──
  //
  // The handlers keep their board argument (the renderer passes the board it is
  // on), but a tree belongs to the project, its file is `<project>/views/<id>.json`
  // and its tab order is `project.views`.
  ipcMain.handle('view:save', async (_e, root: string, _boardId: string, view: View) => {
    await writeView(root, view)
    return snap(root)
  })

  ipcMain.handle(
    'view:create',
    async (
      _e,
      root: string,
      _boardId: string,
      name: string,
      rootCharacterId: string | null,
      mode?: 'freeflow' | 'timeline'
    ) => {
      const { value: project } = await readProject(root)
      const order = project.views ?? []
      const id = uniqueSlug(name || 'view', [...order, ...(await listViewIds(root))])
      const view: View = {
        ...defaultView(id, name),
        root: rootCharacterId ?? null,
        mode: mode === 'timeline' ? 'timeline' : 'freeflow'
      }
      // Seed membership from the filters, so a new tab opens with something on it
      // — but as a *stamped* list, so a character added later doesn't appear on
      // this tree uninvited. `defaultView` can't do this: it has no graph.
      const graph = buildGraph(await listCharacters(root))
      view.members = filterSelection(graph, view)
      await writeView(root, view)
      await writeViewOrder(root, [...order, id])
      return snap(root)
    }
  )

  // Duplicating copies the filters — that is the intended way to build a second
  // tree. The copy gets a fresh camera so it opens fitted to its own content
  // rather than inheriting a pan aimed at someone else's branch.
  ipcMain.handle(
    'view:duplicate',
    async (_e, root: string, _boardId: string, id: string, name: string) => {
      const { value: project } = await readProject(root)
      const order = project.views ?? []
      const existing = await listViews(root, order)
      const source = existing.find((v) => v.id === id)
      if (!source) throw new Error(`No family tree "${id}" in this project`)

      const newId = uniqueSlug(name || `${source.name} copy`, existing.map((v) => v.id))
      // Members come across too, not just the filters: duplicating a curated tree
      // should start from the same people. What is *not* copied is the camera and
      // the arrangement, so the copy opens fitted to itself.
      const graph = buildGraph(await listCharacters(root))
      await writeView(root, {
        ...defaultView(newId, name),
        members: source.members ? [...source.members] : filterSelection(graph, source),
        root: source.root,
        parentDepth: source.parentDepth,
        childDepth: source.childDepth,
        includeSpouseFamilies: source.includeSpouseFamilies,
        hidden: [...source.hidden],
        showGhosts: source.showGhosts
      })
      // The order the tabs show: the listed ones, then any others.
      const views = existing.map((v) => v.id)
      const at = views.indexOf(id)
      views.splice(at === -1 ? views.length : at + 1, 0, newId)
      await writeViewOrder(root, views)
      return snap(root)
    }
  )

  ipcMain.handle('view:rename', async (_e, root: string, _boardId: string, id: string, name: string) => {
    // The file keeps its id; only the label changes. Ids are references.
    const { value: view, mtimeMs } = await readView(root, id)
    await writeView(root, { ...view, name }, mtimeMs)
    return snap(root)
  })

  ipcMain.handle('view:delete', async (_e, root: string, _boardId: string, id: string) => {
    await deleteView(root, id)
    const { value: project } = await readProject(root)
    await writeViewOrder(root, (project.views ?? []).filter((v) => v !== id))
    return snap(root)
  })

  ipcMain.handle('view:reorder', async (_e, root: string, _boardId: string, orderedIds: string[]) => {
    const { value: project } = await readProject(root)
    const known = (await listViews(root, project.views ?? [])).map((v) => v.id)
    // Keep only real tree ids in the requested order, then append any the caller
    // omitted so no tree is ever dropped from the strip.
    const next = orderedIds.filter((v) => known.includes(v))
    for (const v of known) if (!next.includes(v)) next.push(v)
    await writeViewOrder(root, next)
    return snap(root)
  })

  // ── Cards ──
  ipcMain.handle('card:create', async (_e, root: string, input: NewCardInput) => {
    const { ids, uids } = await noteKeys(root, input.boardId)
    // A manuscript note says so in its filename (#204), so the prose is easy to
    // tell apart from planning notes in the folder: `manuscript-chapter-3.md`.
    const base = input.title || 'note'
    const noteId = await freeNoteId(root, input.boardId, input.cell ? `manuscript ${base}` : base, ids)
    const uid = uniqueNoteUid(uids)
    await writeNote(root, input.boardId, {
      id: noteId,
      uid,
      title: input.title.trim() || 'Untitled',
      boards: [input.boardId],
      created: today(),
      body: '\n'
    })

    const { value: board } = await readBoard(root, input.boardId)
    const card: Card = {
      id: `card-${randomUUID().slice(0, 8)}`,
      noteUid: uid,
      rowId: input.rowId,
      colStart: input.colStart,
      colEnd: input.colEnd,
      ...(input.cell ? { cell: { kind: input.cell.kind, id: input.cell.id } } : {})
    }
    await writeBoard(root, { ...board, cards: [...board.cards, card] })
    return snap(root)
  })

  ipcMain.handle('card:update', async (_e, root: string, boardId: string, card: Card) => {
    const { value: board } = await readBoard(root, boardId)
    await writeBoard(root, { ...board, cards: board.cards.map((c) => (c.id === card.id ? card : c)) })
    return snap(root)
  })

  ipcMain.handle('card:delete', async (_e, root: string, boardId: string, cardId: string) => {
    const { value: board } = await readBoard(root, boardId)
    await writeBoard(root, { ...board, cards: board.cards.filter((c) => c.id !== cardId) })
    return snap(root)
  })

  // ── Entity body (character / timeline markdown body) ──
  ipcMain.handle('entity:getBody', (_e, root: string, boardId: string, kind: EntityBodyKind, id: string) => {
    return readEntityBody(root, boardId, kind, id)
  })

  ipcMain.handle(
    'entity:saveBody',
    async (_e, root: string, boardId: string, kind: EntityBodyKind, id: string, body: string) => {
      await writeEntityBody(root, boardId, kind, id, body)
      return snap(root)
    }
  )

  // ── Search (Issues #59, #60) ──
  ipcMain.handle('search:notes', (_e, root: string, query: string, scope: SearchScope) => {
    return searchProject(root, query, scope)
  })

  // ── Assets (Issue #61) ──
  ipcMain.handle('asset:import', async (_e, root: string, boardId: string, file: AssetImport) => {
    const ref = await writeAsset(root, boardId, file)
    // Assets are not part of the snapshot, but a note that now references one
    // will re-render — and the watcher ignores the assets folder.
    return ref
  })

  // One assets folder for the whole project since schema 5 (Zyx Plot #87).
  ipcMain.handle('asset:listImages', async (_e, root: string, _boardId: string) =>
    (await listAssets(root)).filter(isImageAsset)
  )

  // Zyx Plot: `asset:pick` (an OS file dialog) and `static:export` are not
  // ported. The plugin picks files with Obsidian's UI and calls `asset:import`;
  // the static site stays a StoryLine-only feature.

  // ── Document export (Issue #125) ──
  // One board flattened to a single Markdown/PDF file for reading or printing.
  // Nothing to do with `static:export` above — that publishes the whole project
  // as an interactive site; this is a linear read-through of one board.
  ipcMain.handle('doc:export', async (_e, root: string, boardId: string, options: DocExportOptions) => {
    const snapshot = await loadSnapshot(root)
    const boardData = snapshot.boards.find((bd) => bd.board.id === boardId)
    if (!boardData) throw new Error(`Unknown board: ${boardId}`)

    // Snapshot notes are metadata-only (bodies are lazy); the export needs them
    // whole, plus each column tier's own note when the Scenes section is on.
    const notes = await listNotes(root, boardId)
    const groupBodies: Record<string, string> = {}
    const unitBodies: Record<string, string> = {}
    if (options.scenes) {
      for (const group of boardData.colGroups) {
        groupBodies[group.id] = await readEntityBody(root, boardId, 'colgroup', group.id)
      }
      for (const unit of boardData.timeline) {
        unitBodies[unit.id] = await readEntityBody(root, boardId, 'timeline', unit.id)
      }
    }

    const markdown = buildMarkdownExport(
      {
        boardName: boardData.board.name,
        colGroups: boardData.colGroups,
        timeline: boardData.timeline,
        characters: boardData.characters,
        cards: boardData.board.cards,
        notes,
        groupBodies,
        unitBodies,
        places: snapshot.places
      },
      options
    )

    const safeName =
      boardData.board.name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'export'
    // Zyx Plot: no save dialog or PDF renderer here. The plugin decides where
    // the Markdown goes (a note in the vault); PDF is Obsidian's "Export to PDF".
    return documentSink().save(markdown, safeName, options, root)
  })
}

/**
 * Zyx Plot #163: forget one project, its last tab closed: its held snapshot, its
 * pending touches and its search cache. Opening it again reads it from disk.
 */
export function forgetProject(root: string): void {
  dropIndex(root)
  invalidateSearchIndex(root)
}

/** Zyx Plot: forget the open project (replaces StoryLine's `disposeIpc`, which also stopped the watcher). */
export function disposeIpc(): void {
  dropIndex()
}
