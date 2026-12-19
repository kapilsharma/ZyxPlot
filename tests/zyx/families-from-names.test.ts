import { afterEach, beforeAll, afterAll, describe, expect, it } from 'vitest'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Character } from '@shared/types'
import { registerIpc, disposeIpc } from '@main/ipc'
import { createProject } from '@main/projectService'
import { readMeta } from '@shared/project'
import { listCharacters, readProject, writeCharacter, writeProject } from '@main/data/repository'
import { api } from '../../src/storyline/preload'
import { writeFamiliesFromNames } from '../../src/plugin/familiesFromNames'
import { ProjectStore } from '../../src/plugin/store'
import { EXAMPLES_DIR, hasStoryLine } from './storyline-examples'

// #108: families no longer come from names, so the ones that did are written down once.

beforeAll(() => registerIpc())
afterAll(() => disposeIpc())

let root = ''
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true })
  root = ''
})

const char = (id: string, name: string, extra: Partial<Character> = {}): Character => ({ id, type: 'character', name, colour: '#888888', ...extra })

/** A project as an older version left it: no marker, families still read from names. */
async function oldProject(): Promise<void> {
  root = mkdtempSync(join(tmpdir(), 'zyx-families-'))
  await createProject(root)
  const { value, mtimeMs } = await readProject(root)
  const { familiesFromNames: _done, ...older } = value
  await writeProject(root, older, mtimeMs)
  await writeCharacter(root, char('zoey-nyxx', 'Zoey Nyxx'))
  await writeCharacter(root, char('ines-calder', 'Ines Calder', { family: 'Ashvale' }))
  await writeCharacter(root, char('aeri', 'Aeri'))
  await writeCharacter(root, char('earth-calendar', 'Earth Calendar', { rowKind: 'plot', calendarRow: true }))
  await writeCharacter(root, char('main-plot', 'Main plot', { rowKind: 'plot' }))
}

const families = async (): Promise<Record<string, string | undefined>> =>
  Object.fromEntries((await listCharacters(root)).map((c) => [c.id, c.family]))

describe('writeFamiliesFromNames (#108)', () => {
  it('writes the name-based family of each person who has none, once', async () => {
    await oldProject()
    expect(await writeFamiliesFromNames(root)).toBe(1)
    expect(await families()).toEqual({
      'zoey-nyxx': 'Nyxx',
      'ines-calder': 'Ashvale', // her own family is kept
      aeri: undefined, // one word: there was no family
      'earth-calendar': undefined, // plot and calendar rows are skipped
      'main-plot': undefined
    })
    expect((await readProject(root)).value.familiesFromNames).toBe(true)
    // Never again, not even for someone added later.
    await writeCharacter(root, char('olwen-drask', 'Olwen Drask'))
    expect(await writeFamiliesFromNames(root)).toBe(0)
    expect((await families())['olwen-drask']).toBeUndefined()
  })

  it('keeps the rest of the character file', async () => {
    await oldProject()
    await writeCharacter(root, char('zoey-nyxx', 'Zoey Nyxx', { role: 'Lead', birthday: '2006-01-02', custom: { height: 170 } }))
    await writeFamiliesFromNames(root)
    const zoey = (await listCharacters(root)).find((c) => c.id === 'zoey-nyxx')!
    expect(zoey).toMatchObject({ name: 'Zoey Nyxx', role: 'Lead', birthday: '2006-01-02', family: 'Nyxx', custom: { height: 170 } })
  })

  it('a new project is marked done, so it never runs there', async () => {
    root = mkdtempSync(join(tmpdir(), 'zyx-families-'))
    await createProject(root)
    expect((await readProject(root)).value.familiesFromNames).toBe(true)
    await writeCharacter(root, char('olwen-drask', 'Olwen Drask'))
    expect(await writeFamiliesFromNames(root)).toBe(0)
  })

  it('the marker survives the project being saved', async () => {
    root = mkdtempSync(join(tmpdir(), 'zyx-families-'))
    await createProject(root)
    const { value } = await readProject(root)
    await api.saveProjectMeta(root, { ...readMeta(value), name: 'Renamed' })
    expect((await readProject(root)).value).toMatchObject({ name: 'Renamed', familiesFromNames: true })
  })
})

describe.skipIf(!hasStoryLine)('opening a project (#108)', () => {
  it('writes them down when it opens, so the tree keeps its families', async () => {
    root = mkdtempSync(join(tmpdir(), 'zyx-families-'))
    cpSync(join(EXAMPLES_DIR, 'thettana'), root, { recursive: true })
    const store = new ProjectStore(root, false)
    await store.open()
    const olwen = store.snapshot!.characters.find((c) => c.name === 'Olwen Drask')
    expect(olwen?.family).toBe('Drask')
    expect(JSON.parse(readFileSync(join(root, 'project.json'), 'utf8')).familiesFromNames).toBe(true)
  })

  it('never writes to a read-only project', async () => {
    root = mkdtempSync(join(tmpdir(), 'zyx-families-'))
    cpSync(join(EXAMPLES_DIR, 'thettana'), root, { recursive: true })
    const store = new ProjectStore(root, true)
    await store.open()
    // Opening may still rewrite project.json (StoryLine's own load), but nothing of #108.
    expect(store.snapshot!.characters.find((c) => c.name === 'Olwen Drask')?.family).toBeUndefined()
    expect(JSON.parse(readFileSync(join(root, 'project.json'), 'utf8')).familiesFromNames).toBeUndefined()
  })
})
