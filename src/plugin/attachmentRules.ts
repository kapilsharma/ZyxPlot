import { ASSETS_DIR, isImageAsset } from '@shared/assets'

/**
 * Rules for files pasted or dropped into a project note (Issue #4). Pure, so
 * they can be tested without Obsidian; `attachments.ts` does the wiring.
 */

/** The project and board a note file belongs to. `root` is '' for a project at the vault root. */
export interface BoardOf {
  root: string
  boardId: string
}

const BOARD_FILE = /^(?:(.+)\/)?boards\/([^/]+)\/(?:notes|timeline|colgroups)\/[^/]+\.md$/
/** A character (#83) or place (#115) file: the project's, so it has no board. */
const PROJECT_FILE = /^(?:(.+)\/)?(?:characters|places)\/[^/]+\.md$/

/**
 * The board a note sits in, from its vault path, or null when the path is not
 * a board's note, column or column group, or a project character or place. Those
 * have no board, so their `boardId` is ''. The caller still checks that
 * `<root>/project.json` exists. Pasted files go to the project's `assets/`
 * folder either way (#87).
 */
export function boardOfPath(path: string): BoardOf | null {
  const m = BOARD_FILE.exec(path)
  if (m) return { root: m[1] ?? '', boardId: m[2] }
  const c = PROJECT_FILE.exec(path)
  return c ? { root: c[1] ?? '', boardId: '' } : null
}

/**
 * The name to save a pasted file under. A screenshot pasted from the clipboard
 * is always called `image.png`; like Obsidian, give it a timestamp instead, so
 * two boards don't both get an `assets/image.png` (Obsidian resolves
 * `assets/image.png` by the end of its path, and could pick the other board's).
 * Any other name is kept: `writeAsset` slugifies it and avoids clashes.
 */
export function pastedFileName(name: string, now: Date): string {
  const m = /^image(\.[a-z0-9]+)$/i.exec(name)
  if (!m) return name
  const pad = (n: number): string => String(n).padStart(2, '0')
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `pasted-image-${stamp}${m[1].toLowerCase()}`
}

/**
 * The Markdown for a saved asset, in the form StoryLine reads: a picture is
 * embedded, any other file (a PDF) is linked.
 */
export function assetMarkdown(file: string): string {
  const path = `${ASSETS_DIR}/${file}`
  return isImageAsset(file) ? `![](${path})` : `[${file}](${path})`
}
