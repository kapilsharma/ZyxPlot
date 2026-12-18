/** Filesystem change descriptors, shared between the watcher and the renderer. */

export type EntityKind = 'project' | 'character' | 'timeline' | 'colgroup' | 'note' | 'board' | 'view'
export type ChangeType = 'add' | 'change' | 'unlink'

export interface ProjectChange {
  kind: EntityKind
  /** Entity id (filename stem), or 'project' for project.json. */
  id: string
  /**
   * The board that owns the entity, for every per-board kind (note, timeline,
   * colgroup, and `board` itself). Absent for `project`, and since schema 5 for
   * `character` and `view`, which belong to the project (Zyx Plot #83, #86).
   * Carried so the renderer can reload just that board's slice (#131).
   */
  boardId?: string
  type: ChangeType
}
