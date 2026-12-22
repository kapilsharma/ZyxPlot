/**
 * Zyx Plot: the file-system seam that replaces Node's `fs` in the data layer.
 *
 * StoryLine's data layer calls `fs` directly. Here it calls `io()` instead, so
 * the same code runs:
 *  - in Obsidian, over the vault adapter (`src/plugin/vaultIo.ts`);
 *  - in tests, over the real file system (`tests/nodeIo.ts`).
 *
 * The plugin is a single instance per vault, so one module-level instance is
 * enough (the same pattern StoryLine uses for its write journal).
 *
 * Contract:
 *  - Paths are `/`-joined (see `paths.ts`).
 *  - A read of a missing file throws an error whose `code` is `'ENOENT'`, as
 *    Node does. StoryLine code checks for that code, so keep it.
 *  - `writeText` / `writeBinary` create missing parent folders.
 */

export interface FileStat {
  mtimeMs: number
  isDirectory: boolean
  /** Size in bytes (files). */
  size?: number
}

export interface DirListing {
  /** Bare file names (not paths). */
  files: string[]
  /** Bare folder names (not paths). */
  folders: string[]
}

export interface Io {
  readText(path: string): Promise<string>
  readBinary(path: string): Promise<Uint8Array>
  /** `null` when nothing exists at `path`. */
  stat(path: string): Promise<FileStat | null>
  writeText(path: string, text: string): Promise<void>
  writeBinary(path: string, data: Uint8Array): Promise<void>
  /** Create a folder and its parents. Fine if it exists. */
  mkdirp(path: string): Promise<void>
  /** List a folder. Throws ENOENT when it does not exist. */
  list(path: string): Promise<DirListing>
  /** Delete a file. Fine if it is already gone. */
  removeFile(path: string): Promise<void>
  /**
   * Zyx Plot #97: move a file the author wrote to the trash, so a delete from
   * the board can be undone. Fine if it is already gone. Optional: without it,
   * {@link removeFile} is used.
   */
  trashFile?(path: string): Promise<void>
  /**
   * Zyx Plot #131: move a folder and everything in it to the trash, as
   * {@link trashFile} does a file. Optional: without it, {@link removeDir} is used.
   */
  trashDir?(path: string): Promise<void>
  /** Delete a folder and everything in it. Fine if it is already gone. */
  removeDir(path: string): Promise<void>
  rename(from: string, to: string): Promise<void>
  copyFile(from: string, to: string): Promise<void>
}

let current: Io | null = null

/** Install the file system the data layer uses. */
export function setIo(io: Io): void {
  current = io
}

/** The installed file system. Throws if none has been installed yet. */
export function io(): Io {
  if (!current) throw new Error('Zyx Plot: no file system installed (call setIo first).')
  return current
}

/** An error shaped like Node's "file not found", which StoryLine code checks for. */
export function enoent(path: string): Error {
  const err = new Error(`ENOENT: no such file or directory, '${path}'`) as Error & { code: string }
  err.code = 'ENOENT'
  return err
}

/** True for an error made by {@link enoent} (or Node's own). */
export function isEnoent(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === 'ENOENT'
}

/** True if anything exists at `path`. */
export async function exists(path: string): Promise<boolean> {
  return (await io().stat(path)) !== null
}

/** Copy a folder and everything in it (replaces `fs.cp(src, dest, { recursive: true })`). */
export async function copyDir(from: string, to: string): Promise<void> {
  const { files, folders } = await io().list(from)
  await io().mkdirp(to)
  for (const f of files) await io().copyFile(`${from}/${f}`, `${to}/${f}`)
  for (const d of folders) await copyDir(`${from}/${d}`, `${to}/${d}`)
}

/** Copy a file or a folder. */
export async function copyAny(from: string, to: string): Promise<void> {
  const s = await io().stat(from)
  if (!s) return
  if (s.isDirectory) await copyDir(from, to)
  else await io().copyFile(from, to)
}
