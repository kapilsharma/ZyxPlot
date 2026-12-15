/**
 * Zyx Plot: path helpers that replace Node's `path` module.
 *
 * Paths are always joined with `/`. Obsidian vault paths are `/`-separated and
 * relative to the vault root (`''` is the vault root itself). Node accepts `/`
 * on Windows too, so the tests' real temp folders work with the same helpers.
 */

/** Join path parts with `/`, skipping empty parts and collapsing duplicate slashes. */
export function join(...parts: string[]): string {
  const joined = parts.filter((p) => p !== '').join('/')
  // Keep a leading `//` (UNC) or `/` but collapse every other run of slashes.
  // No regex lookbehind (Zyx Plot #51): iOS before 16.4 can't parse one.
  const slashed = joined.replace(/\\/g, '/')
  const lead = /^\/*/.exec(slashed)![0]
  return (lead.length >= 2 ? '//' : lead) + slashed.slice(lead.length).replace(/\/{2,}/g, '/')
}

/** The last segment of a path, optionally without `ext`. */
export function basename(path: string, ext?: string): string {
  const trimmed = path.replace(/\\/g, '/').replace(/\/+$/, '')
  const base = trimmed.slice(trimmed.lastIndexOf('/') + 1)
  return ext && base.endsWith(ext) && base !== ext ? base.slice(0, -ext.length) : base
}

/** Everything before the last segment (`''` when there is none). */
export function dirname(path: string): string {
  const trimmed = path.replace(/\\/g, '/').replace(/\/+$/, '')
  const i = trimmed.lastIndexOf('/')
  return i <= 0 ? (i === 0 ? '/' : '') : trimmed.slice(0, i)
}

/** A canonical key for a path: `/` separators, no trailing slash. */
export function normalize(path: string): string {
  return join(path).replace(/\/+$/, '')
}
