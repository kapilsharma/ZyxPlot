import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { SCHEMA_VERSION } from '@shared/types'
import type { ProjectSnapshot } from '@shared/ipc'
import * as zyxRepo from '@main/data/repository'
import { describeProject, openProject } from '../../src/core/project'
import { STORYLINE_DIR, exampleProjects, hasStoryLine, storyLineSchema, walk } from './storyline-examples'

/**
 * Compatibility, both ways (guiding decision 1). StoryLine's own code is
 * imported straight from the StoryLine checkout (running on gray-matter and
 * Node's fs), and:
 *  - saving a project unchanged through Zyx Plot writes exactly the bytes that
 *    saving it through StoryLine writes;
 *  - what Zyx Plot saved loads in StoryLine's `loadSnapshot` to the same data.
 *
 * (Comparing against the files as checked out would not work: the checkout has
 * CRLF line endings from git's autocrlf, and StoryLine normalizes key order.)
 */

type Repo = typeof zyxRepo
const storyLineModule = async <T>(rel: string): Promise<T> =>
  (await import(pathToFileURL(join(STORYLINE_DIR, rel)).href)) as T

const temps: string[] = []
function tempCopy(src: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'zyx-rt-'))
  temps.push(dir)
  cpSync(src, dir, { recursive: true })
  return dir
}
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** Save every entity of a loaded project back through Zyx Plot's repository, unchanged. */
async function saveEverything(root: string, snap: ProjectSnapshot, repo: Repo = zyxRepo): Promise<void> {
  const { readNote, writeBoard, writeCharacter, writeColumnGroup, writeNote, writeProject, writeTimelineUnit, writeView } =
    repo
  await writeProject(root, snap.project)
  // Schema 5 (Zyx Plot #66): the character pool and the trees are the project's.
  for (const c of snap.characters) await writeCharacter(root, stripDerived(c))
  for (const v of snap.views) await writeView(root, v)
  for (const b of snap.boards) {
    const id = b.board.id
    await writeBoard(root, b.board)
    for (const u of b.timeline) await writeTimelineUnit(root, id, stripDerived(u))
    for (const g of b.colGroups) await writeColumnGroup(root, id, stripDerived(g))
    // Snapshot notes are metadata only; save the full note, as the editor would.
    for (const n of b.notes) await writeNote(root, id, (await readNote(root, id, n.id)).value)
  }
}

/** Drop the read-only flags the loader derives (`hasNote`), which are never written. */
function stripDerived<T extends { hasNote?: boolean }>(entity: T): T {
  const { hasNote: _derived, ...rest } = entity
  return rest as T
}

/**
 * Only meaningful when the StoryLine checkout reads the same schema. Zyx Plot
 * 2.0 writes schema 5; StoryLine reads it from 3.0 (StoryLine#253). Until then
 * this is skipped rather than failing on a difference that is expected.
 */
const sameSchema = hasStoryLine && storyLineSchema() === SCHEMA_VERSION

describe.skipIf(!sameSchema)('round-trip with StoryLine example projects', { timeout: 120_000 }, () => {
  for (const example of exampleProjects()) {
    const name = example.split(/[\\/]/).pop()

    it(`${name}: saving unchanged writes the same bytes StoryLine writes`, async () => {
      const ours = tempCopy(example)
      const theirs = tempCopy(example)
      const opened = await openProject(ours)
      expect(opened.readOnly).toBe(false)
      await saveEverything(ours, opened.snapshot)

      const slRepo = await storyLineModule<Repo>('src/main/data/repository.ts')
      const sl = await storyLineModule<{ loadSnapshot: (r: string) => Promise<ProjectSnapshot> }>(
        'src/main/projectService.ts'
      )
      await saveEverything(theirs, await sl.loadSnapshot(theirs), slRepo)

      const files = walk(theirs)
      expect(walk(ours)).toEqual(files)
      const changed = files.filter(
        (rel) => readFileSync(join(ours, rel), 'utf8') !== readFileSync(join(theirs, rel), 'utf8')
      )
      expect(changed).toEqual([])
    })

    it(`${name}: what Zyx Plot saved loads in StoryLine's own loadSnapshot`, async () => {
      const root = tempCopy(example)
      const opened = await openProject(root)
      await saveEverything(root, opened.snapshot)

      const storyLine = await storyLineModule<{ loadSnapshot: (root: string) => Promise<ProjectSnapshot> }>(
        'src/main/projectService.ts'
      )
      const theirs = await storyLine.loadSnapshot(root)
      const ours = (await openProject(root)).snapshot
      expect(theirs.project).toEqual(ours.project)
      expect(theirs.characters).toEqual(ours.characters)
      expect(theirs.views).toEqual(ours.views)
      expect(theirs.boards).toEqual(ours.boards)
    })
  }
})

describe('opening rules', () => {
  function makeProject(schemaVersion: number): string {
    const root = mkdtempSync(join(tmpdir(), 'zyx-open-'))
    temps.push(root)
    writeFileSync(
      join(root, 'project.json'),
      JSON.stringify({ schemaVersion, name: 'P', timelineLabel: 'Chapter', boards: [] }, null, 2) + '\n'
    )
    return root
  }

  it('opens a project newer than this build read-only and writes nothing', async () => {
    const root = makeProject(SCHEMA_VERSION + 1)
    const before = readFileSync(join(root, 'project.json'), 'utf8')
    const opened = await openProject(root, true)
    expect(opened.readOnly).toBe(true)
    expect(describeProject(opened)).toContain('read-only')
    // stampLastOpened was asked for but must be ignored.
    expect(readFileSync(join(root, 'project.json'), 'utf8')).toBe(before)
  })

  it('opens a current project writable and stamps lastOpened when asked', async () => {
    const root = makeProject(SCHEMA_VERSION)
    const opened = await openProject(root, true)
    expect(opened.readOnly).toBe(false)
    const today = new Date().toISOString().slice(0, 10)
    expect(JSON.parse(readFileSync(join(root, 'project.json'), 'utf8')).lastOpened).toBe(today)
  })

  it('refuses a folder that is not a project', async () => {
    const root = mkdtempSync(join(tmpdir(), 'zyx-none-'))
    temps.push(root)
    await expect(openProject(root)).rejects.toThrow(/not a Zyx Plot/)
  })
})
