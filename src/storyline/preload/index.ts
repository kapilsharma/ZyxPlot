import type { AppApi } from '@shared/ipc'
import type { ProjectChange } from '@shared/changes'
import type { MenuCommand } from '@shared/menu'
import { invoke } from '../main/electronShim'

/**
 * The bridge between the renderer and the main-process services. Implements
 * the `AppApi` contract over `ipcRenderer.invoke` / `.on`.
 *
 * Zyx Plot: `ipcRenderer.invoke` is the in-process `invoke` (electronShim.ts).
 * The calls that StoryLine answers with Electron itself (app config, recent
 * projects, OS dialogs, the menu bar, the file watcher, the static site) go to
 * a `host` the plugin installs instead.
 */
export interface ApiHost {
  getConfig: AppApi['getConfig']
  updateSettings: AppApi['updateSettings']
  createProject: AppApi['createProject']
  pickProject: AppApi['pickProject']
  removeRecent: AppApi['removeRecent']
  pickAsset: AppApi['pickAsset']
  onProjectChange(listener: (change: ProjectChange) => void): () => void
  setMenuState: AppApi['setMenuState']
  onMenuCommand(listener: (command: MenuCommand) => void): () => void
  exportStaticSite: AppApi['exportStaticSite']
}

let host: ApiHost | null = null
export function setApiHost(next: ApiHost): void {
  host = next
}
function h(): ApiHost {
  if (!host) throw new Error('Zyx Plot: no API host installed.')
  return host
}
const ipcRenderer = { invoke }

export const api: AppApi = {
  getConfig: () => h().getConfig(),
  updateSettings: (settings) => h().updateSettings(settings),

  createProject: () => h().createProject(),
  pickProject: () => h().pickProject(),
  openProject: (root) => ipcRenderer.invoke('project:open', root),
  reloadProject: (root) => ipcRenderer.invoke('project:reload', root),
  reloadChanges: (root, changes) => ipcRenderer.invoke('project:reloadChanges', root, changes),
  removeRecent: (root) => h().removeRecent(root),
  saveProjectMeta: (root, meta) => ipcRenderer.invoke('project:saveMeta', root, meta),
  saveFamilyColours: (root, families) => ipcRenderer.invoke('project:saveFamilies', root, families),

  saveCharacter: (root, boardId, character, addToBoard) =>
    ipcRenderer.invoke('character:save', root, boardId, character, addToBoard ?? false),
  addCharacters: (root, boardId, characters) =>
    ipcRenderer.invoke('character:addMany', root, boardId, characters),
  deleteCharacter: (root, boardId, id) => ipcRenderer.invoke('character:delete', root, boardId, id),
  mergeCharacters: (root, keepId, dropId) => ipcRenderer.invoke('character:merge', root, keepId, dropId),
  renameCharacter: (root, boardId, oldId, newName) =>
    ipcRenderer.invoke('character:rename', root, boardId, oldId, newName),
  setChildren: (root, boardId, parentId, childIds) =>
    ipcRenderer.invoke('character:setChildren', root, boardId, parentId, childIds),

  savePlace: (root, place) => ipcRenderer.invoke('place:save', root, place),
  deletePlace: (root, id) => ipcRenderer.invoke('place:delete', root, id),

  saveTimelineUnit: (root, boardId, unit) => ipcRenderer.invoke('timeline:save', root, boardId, unit),
  deleteTimelineUnit: (root, boardId, id) => ipcRenderer.invoke('timeline:delete', root, boardId, id),

  saveColumnGroup: (root, boardId, group) => ipcRenderer.invoke('colgroup:save', root, boardId, group),
  saveColumnGroupDates: (root, boardId, id, dates) => ipcRenderer.invoke('colgroup:dates', root, boardId, id, dates),
  deleteColumnGroup: (root, boardId, id) => ipcRenderer.invoke('colgroup:delete', root, boardId, id),
  reorderColumns: (root, boardId, parentId, order) =>
    ipcRenderer.invoke('columns:reorder', root, boardId, parentId, order),
  moveColumn: (root, boardId, ref, newParentId, index) =>
    ipcRenderer.invoke('columns:move', root, boardId, ref, newParentId, index),
  wrapColumnInGroup: (root, boardId, unitId, label, moveNote) =>
    ipcRenderer.invoke('colgroup:wrap', root, boardId, unitId, label, moveNote),
  addColumnOutline: (root, boardId, items) => ipcRenderer.invoke('columns:addOutline', root, boardId, items),

  saveNote: (root, boardId, note) => ipcRenderer.invoke('note:save', root, boardId, note),
  deleteNote: (root, boardId, id) => ipcRenderer.invoke('note:delete', root, boardId, id),
  getNote: (root, boardId, id) => ipcRenderer.invoke('note:get', root, boardId, id),
  renameNote: (root, boardId, oldId, newName) =>
    ipcRenderer.invoke('note:rename', root, boardId, oldId, newName),

  getEntityBody: (root, boardId, kind, id) => ipcRenderer.invoke('entity:getBody', root, boardId, kind, id),
  saveEntityBody: (root, boardId, kind, id, body) =>
    ipcRenderer.invoke('entity:saveBody', root, boardId, kind, id, body),

  saveBoard: (root, board) => ipcRenderer.invoke('board:save', root, board),
  createBoard: (root, name, description) => ipcRenderer.invoke('board:create', root, name, description),
  renameBoard: (root, id, name, description) => ipcRenderer.invoke('board:rename', root, id, name, description),
  deleteBoard: (root, id) => ipcRenderer.invoke('board:delete', root, id),
  reorderBoards: (root, orderedIds) => ipcRenderer.invoke('board:reorder', root, orderedIds),

  saveView: (root, boardId, view) => ipcRenderer.invoke('view:save', root, boardId, view),
  createView: (root, boardId, name, rootCharacterId, mode) =>
    ipcRenderer.invoke('view:create', root, boardId, name, rootCharacterId ?? null, mode ?? 'freeflow'),
  duplicateView: (root, boardId, id, name) =>
    ipcRenderer.invoke('view:duplicate', root, boardId, id, name),
  renameView: (root, boardId, id, name) => ipcRenderer.invoke('view:rename', root, boardId, id, name),
  deleteView: (root, boardId, id) => ipcRenderer.invoke('view:delete', root, boardId, id),
  reorderViews: (root, boardId, orderedIds) =>
    ipcRenderer.invoke('view:reorder', root, boardId, orderedIds),

  searchNotes: (root, query, scope) => ipcRenderer.invoke('search:notes', root, query, scope),

  importAsset: (root, boardId, file) => ipcRenderer.invoke('asset:import', root, boardId, file),
  listImageAssets: (root, boardId) => ipcRenderer.invoke('asset:listImages', root, boardId),
  pickAsset: (root, boardId, imagesOnly) => h().pickAsset(root, boardId, imagesOnly),

  createCard: (root, input) => ipcRenderer.invoke('card:create', root, input),
  updateCard: (root, boardId, card) => ipcRenderer.invoke('card:update', root, boardId, card),
  deleteCard: (root, boardId, cardId) => ipcRenderer.invoke('card:delete', root, boardId, cardId),

  onProjectChange: (listener: (change: ProjectChange) => void) => h().onProjectChange(listener),

  setMenuState: (state) => h().setMenuState(state),
  onMenuCommand: (listener: (command: MenuCommand) => void) => h().onMenuCommand(listener),

  exportStaticSite: (root) => h().exportStaticSite(root),
  exportDocument: (root, boardId, options) =>
    ipcRenderer.invoke('doc:export', root, boardId, options)
}

export type Api = AppApi
