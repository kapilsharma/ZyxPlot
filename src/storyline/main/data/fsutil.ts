import { recordTouch } from './journal'
import { exists as ioExists, io } from './io'

/**
 * Filesystem helpers with an mtime guard to avoid clobbering external edits.
 *
 * Decisions log: auto-save is mtime-guarded — re-read before write if the file
 * changed on disk, to avoid clobbering external (Obsidian/editor) edits.
 */

export interface ReadResult {
  text: string
  /** Modification time in ms; carry this back into a guarded write. */
  mtimeMs: number
}

/** Thrown by `writeTextGuarded` when the file changed on disk since it was read. */
export class StaleWriteError extends Error {
  constructor(public readonly filePath: string) {
    super(`Refusing to write ${filePath}: file changed on disk since last read`)
    this.name = 'StaleWriteError'
  }
}

/** Read a UTF-8 text file along with its current mtime. */
export async function readText(filePath: string): Promise<ReadResult> {
  const [text, stat] = await Promise.all([io().readText(filePath), io().stat(filePath)])
  return { text, mtimeMs: stat?.mtimeMs ?? 0 }
}

/**
 * Write `text` to `filePath`, creating parent directories as needed.
 *
 * When `expectedMtimeMs` is provided, the current on-disk mtime must match it
 * (within a 1ms tolerance) or `StaleWriteError` is thrown — the caller should
 * reload and re-apply its change. Pass `undefined` to write unconditionally
 * (e.g. for a brand-new file).
 *
 * Returns the mtime of the freshly written file.
 */
export async function writeTextGuarded(
  filePath: string,
  text: string,
  expectedMtimeMs?: number
): Promise<number> {
  if (expectedMtimeMs !== undefined) {
    // A missing file (stat null) means it is gone — fall through and recreate it.
    const stat = await io().stat(filePath)
    if (stat && Math.abs(stat.mtimeMs - expectedMtimeMs) > 1) {
      throw new StaleWriteError(filePath)
    }
  }

  await io().writeText(filePath, text)
  const stat = await io().stat(filePath)
  // Zyx Plot: StoryLine tags the write for its own file watcher here
  // (`markOwnWrite`, #130). Zyx Plot listens to vault events instead; own-write
  // suppression for those is added in M2.
  // And so the project index re-reads this one file instead of the project (#187).
  recordTouch(filePath, 'change')
  return stat?.mtimeMs ?? 0
}

/** True if a path exists. */
export function exists(filePath: string): Promise<boolean> {
  return ioExists(filePath)
}
