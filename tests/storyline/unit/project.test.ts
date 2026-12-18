import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { SCHEMA_VERSION } from '@shared/types'
import { createProject, loadSnapshot } from '@main/projectService'
import { isProject, writeCharacter } from '@main/data/repository'

let base: string
let root: string

beforeEach(async () => {
  base = await fs.mkdtemp(join(tmpdir(), 'zn-story-line-proj-'))
  root = join(base, 'my-novel')
  await fs.mkdir(root)
})
afterEach(async () => {
  await fs.rm(base, { recursive: true, force: true })
})

describe('createProject', () => {
  it('scaffolds a main board with its own entity folders', async () => {
    const snap = await createProject(root)
    expect(snap.project.name).toBe('my-novel')
    expect(snap.project.timelineLabel).toBe('Chapter')
    expect(snap.project.schemaVersion).toBe(SCHEMA_VERSION)
    expect(snap.boards).toHaveLength(1)
    expect(snap.boards[0].board.id).toBe('main')
    for (const dir of ['timeline', 'notes']) {
      expect(await fs.stat(join(root, 'boards', 'main', dir)).then(() => true)).toBe(true)
    }
    // Schema 5 (Zyx Plot #83, #86): the character pool and the trees are the project's.
    for (const dir of ['characters', 'views']) {
      expect(await fs.stat(join(root, dir)).then(() => true)).toBe(true)
    }
  })

  it('refuses to scaffold over an existing project', async () => {
    await createProject(root)
    await expect(createProject(root)).rejects.toThrow(/already contains/i)
  })
})

describe('loadSnapshot', () => {
  it('throws for a non-project folder', async () => {
    await expect(loadSnapshot(root)).rejects.toThrow(/not a ZN Story Line project/i)
  })

  it('gives every board the project’s characters, each with that board’s group', async () => {
    await createProject(root)
    await writeCharacter(root, { id: 'wolf', type: 'character', name: 'Wolf', colour: '#E24B4A' })
    await fs.writeFile(
      join(root, 'boards', 'main', 'board.json'),
      JSON.stringify({ id: 'main', name: 'Main', members: ['wolf'], rowGroups: { wolf: 'Pack' } })
    )
    await fs.mkdir(join(root, 'boards', 'b2'))
    await fs.writeFile(join(root, 'boards', 'b2', 'board.json'), JSON.stringify({ id: 'b2', name: 'B2', members: [] }))
    const snap = await loadSnapshot(root)
    expect(snap.characters.map((c) => c.id)).toEqual(['wolf'])
    const [main, b2] = ['main', 'b2'].map((id) => snap.boards.find((b) => b.board.id === id)!)
    expect(main.characters).toEqual([expect.objectContaining({ id: 'wolf', group: 'Pack' })])
    expect(b2.characters).toEqual([expect.objectContaining({ id: 'wolf' })])
    expect(b2.characters[0].group).toBeUndefined()
    expect(await isProject(root)).toBe(true)
  })
})
