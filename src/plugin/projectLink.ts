import { basename, dirname, join, normalize } from '@main/data/paths'
import { linkParams, type DeepLink } from './deepLink'

/**
 * Project link files and links (#28), as pure path logic (no Obsidian imports,
 * so it is unit-tested).
 *
 * A project folder `Novels/Thettana` gets a link file beside it,
 * `Novels/Thettana.zyxp`. Opening that file (a click, or `[[Thettana.zyxp]]`)
 * opens the project. Only the file's place and name matter; its content is a
 * marker. It sits outside the project folder, so StoryLine and the published
 * site never see it. A project at the vault root has no "beside": its file
 * goes inside the root, named after the vault.
 */

export const LINK_EXT = 'zyxp'
export const LINK_CONTENT = '{"zyxplot": 1}\n'
/** The `obsidian://` action: `obsidian://zyxplot?vault=…&project=…`. */
export const URI_ACTION = 'zyxplot'

const SUFFIX = '.' + LINK_EXT
const parentOf = (path: string): string => {
  const d = dirname(normalize(path))
  return d === '/' ? '' : d
}
const stemOf = (path: string): string => basename(normalize(path), SUFFIX)

export const isLinkPath = (path: string): boolean => normalize(path).toLowerCase().endsWith(SUFFIX)

/** Where a project's link file goes. */
export function linkPathFor(root: string, vaultName: string): string {
  const r = normalize(root)
  if (r === '') return `${vaultName}${SUFFIX}`
  return join(parentOf(r), `${basename(r)}${SUFFIX}`)
}

/**
 * The folders a link file may point at, in the order to try: the folder of the
 * same name beside it, then the folder it sits in (a vault-root project's file).
 */
export function linkTargets(linkPath: string): string[] {
  const parent = parentOf(linkPath)
  const sibling = join(parent, stemOf(linkPath))
  return sibling === parent ? [parent] : [sibling, parent]
}

export interface Move {
  from: string
  to: string
}

/**
 * A project folder was renamed or moved: where its link file must go so it
 * stays beside it. Null for the vault root, which never moves.
 */
export function linkFollowsFolder(oldRoot: string, newRoot: string, vaultName: string): Move | null {
  const from = normalize(oldRoot)
  const to = normalize(newRoot)
  if (from === '' || to === '' || from === to) return null
  return { from: linkPathFor(from, vaultName), to: linkPathFor(to, vaultName) }
}

/**
 * A link file was renamed in its folder: the project folder to rename with it.
 * Null when it was moved to another folder (the project does not follow), or
 * when the name did not change, or when it no longer is a link file.
 */
export function folderFollowsLink(oldPath: string, newPath: string): Move | null {
  if (!isLinkPath(oldPath) || !isLinkPath(newPath)) return null
  const parent = parentOf(oldPath)
  if (parent !== parentOf(newPath)) return null
  const oldStem = stemOf(oldPath)
  const newStem = stemOf(newPath)
  if (!oldStem || !newStem || oldStem === newStem) return null
  return { from: join(parent, oldStem), to: join(parent, newStem) }
}

/**
 * `obsidian://zyxplot?vault=…&project=…` for a project (`project=` empty is the
 * vault root), with `&board=…&item=…&heading=…` when the link goes further (#36).
 */
export function projectUri(vaultName: string, root: string, link?: DeepLink): string {
  const base = `obsidian://${URI_ACTION}?vault=${encodeURIComponent(vaultName)}&project=${encodeURIComponent(normalize(root))}`
  return link ? base + linkParams(link) : base
}

/**
 * The project root named by an `obsidian://zyxplot` link's parameters (already
 * decoded by Obsidian), or null when it names none. Leading and trailing
 * slashes are ignored, and a path to the project's `project.json` or link file
 * is taken as the project.
 */
export function projectFromUri(params: Record<string, string | undefined>): { root: string } | { linkPath: string } | null {
  const raw = params.project
  if (typeof raw !== 'string') return null
  const path = normalize(raw.trim().replace(/\\/g, '/')).replace(/^\/+/, '')
  if (isLinkPath(path)) return { linkPath: path }
  if (basename(path) === 'project.json') return { root: parentOf(path) }
  return { root: path }
}
