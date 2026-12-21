/**
 * Opening a StoryLine-format project, with Zyx Plot's compatibility rules on top
 * of StoryLine's `loadSnapshot` (see ZyxPlotDocs/Milestones.md, guiding decision 1):
 *
 *  - A project with a newer `schemaVersion` than this build understands was
 *    written by a newer StoryLine. It opens **read-only**: nothing is migrated,
 *    `lastOpened` is not stamped, and the plugin must not write to it.
 *  - An older project is migrated up (StoryLine's migrations, with backups).
 *
 * No Obsidian imports here: files go through `io`, so this is unit-tested on
 * the real file system.
 */
import { SCHEMA_VERSION } from '@shared/types'
import type { ProjectSnapshot } from '@shared/ipc'
import { loadSnapshot } from '@main/projectService'
import { isProject } from '@main/data/repository'
import { io } from '@main/data/io'
import { join } from '@main/data/paths'
import { projectFileKind } from './projectFile'

export interface OpenedProject {
  snapshot: ProjectSnapshot
  /** True when the project is newer than this build: show it, never write it. */
  readOnly: boolean
  /** The version on disk before any migration ran. */
  schemaVersionOnDisk: number
}

/** Refuse another program's `project.json` before anything is upgraded or written (#129). */
export async function refuseForeign(root: string): Promise<void> {
  if (projectFileKind(await io().readText(join(root, 'project.json'))) === 'foreign') {
    throw new Error('its project.json belongs to another program, not to Zyx Plot. Nothing was changed.')
  }
}

/** The `schemaVersion` stamped in `project.json` (1 when absent, as StoryLine reads it). */
export async function readSchemaVersion(root: string): Promise<number> {
  const raw = JSON.parse(await io().readText(join(root, 'project.json'))) as { schemaVersion?: unknown }
  return typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1
}

/**
 * Open the project at `root`. `stampLastOpened` should be true only when the
 * user actually opened it (it rewrites project.json), and is ignored for a
 * read-only project.
 */
export async function openProject(root: string, stampLastOpened = false): Promise<OpenedProject> {
  if (!(await isProject(root))) {
    throw new Error(`"${root || '/'}" is not a Zyx Plot project (no project.json).`)
  }
  await refuseForeign(root)
  const schemaVersionOnDisk = await readSchemaVersion(root)
  const readOnly = schemaVersionOnDisk > SCHEMA_VERSION
  // StoryLine's migrations only run for versions below SCHEMA_VERSION, so a
  // newer project is never touched by loadSnapshot itself.
  const snapshot = await loadSnapshot(root, stampLastOpened && !readOnly)
  return { snapshot, readOnly, schemaVersionOnDisk }
}

/** A one-line summary of a loaded project, for notices and logs. */
export function describeProject(opened: OpenedProject): string {
  const { project, boards } = opened.snapshot
  const count = (pick: (b: (typeof boards)[number]) => unknown[]): number =>
    boards.reduce((n, b) => n + pick(b).length, 0)
  const parts = [
    `${boards.length} board${boards.length === 1 ? '' : 's'}`,
    `${count((b) => b.characters)} rows`,
    `${count((b) => b.timeline)} columns`,
    `${count((b) => b.board.cards)} cards`,
    `${count((b) => b.notes)} notes`,
    `${count((b) => b.views)} family trees`
  ]
  const problems = count((b) => b.problems)
  if (problems) parts.push(`${problems} family-tree problems`)
  const flags = opened.readOnly
    ? ` (read-only: schema v${opened.schemaVersionOnDisk} is newer than v${SCHEMA_VERSION})`
    : opened.schemaVersionOnDisk < SCHEMA_VERSION
      ? ` (migrated from schema v${opened.schemaVersionOnDisk})`
      : ''
  return `${project.name}: ${parts.join(', ')}${flags}`
}
