/**
 * Where a link clicked in a rendered note goes (Issue #3, StoryLine #219).
 * Pure, so it can be tested without Obsidian: the caller resolves the link to a
 * vault path first.
 */
export type LinkTarget =
  /** Another card note on the same board: opened the way card notes open (popup or side tab). */
  | { kind: 'card'; noteId: string }
  /** Any other file, or a card note with a heading to jump to: opened as a file. */
  | { kind: 'file'; path: string; subpath: string }
  /** The link points at nothing. */
  | { kind: 'missing' }

/**
 * @param resolvedPath vault path the link resolves to, or null when it resolves to nothing
 * @param subpath the `#heading` or `#^block` part of the link, or ''
 * @param notesFolder vault path of the board's `notes` folder
 * @param noteIds ids (file stems) of the board's notes
 */
export function classifyLink(
  resolvedPath: string | null,
  subpath: string,
  notesFolder: string,
  noteIds: readonly string[]
): LinkTarget {
  if (!resolvedPath) return { kind: 'missing' }
  const prefix = notesFolder.endsWith('/') ? notesFolder : `${notesFolder}/`
  if (!subpath && resolvedPath.startsWith(prefix) && resolvedPath.endsWith('.md')) {
    const id = resolvedPath.slice(prefix.length, -'.md'.length)
    if (!id.includes('/') && noteIds.includes(id)) return { kind: 'card', noteId: id }
  }
  return { kind: 'file', path: resolvedPath, subpath }
}
