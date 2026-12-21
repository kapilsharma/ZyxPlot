/**
 * Is a `project.json` ours? Other programs (Nx, older .NET projects…) use the
 * same file name, and opening theirs would offer to upgrade it: rewriting it and
 * moving the folder's `notes/` (#129). Pure, no Obsidian.
 */

/** `unreadable` is broken JSON: it may well be a damaged project of ours. */
export type ProjectFileKind = 'ours' | 'foreign' | 'unreadable'

/**
 * Every version of the format has a `timelineLabel`, a `schemaVersion` and a
 * `boards` list. One missing key is forgiven, for files written by hand.
 */
export function projectFileKind(text: string): ProjectFileKind {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return 'unreadable'
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'foreign'
  const p = raw as Record<string, unknown>
  return typeof p.timelineLabel === 'string' || (typeof p.schemaVersion === 'number' && Array.isArray(p.boards)) ? 'ours' : 'foreign'
}
