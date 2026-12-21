import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProject } from '@main/projectService'
import { projectFileKind } from '../../src/core/projectFile'
import { openProject } from '../../src/core/project'
import { EXAMPLE_FILES } from '../../src/plugin/example/example'

// #129: other programs call their file project.json too.

const NX = JSON.stringify({ name: 'web', $schema: '../schema.json', sourceRoot: 'src', projectType: 'application', targets: {}, tags: [] })
const DOTNET = JSON.stringify({ version: '1.0.0-*', dependencies: {}, frameworks: { 'netcoreapp1.0': {} } })

describe('projectFileKind (#129)', () => {
  it('knows our files, from the first version of the format on', () => {
    expect(projectFileKind(EXAMPLE_FILES['project.json'])).toBe('ours')
    expect(projectFileKind(JSON.stringify({ schemaVersion: 1, name: 'Story', timelineLabel: 'Chapter', boards: ['main'] }))).toBe('ours')
  })

  it('forgives a key missing from a file written by hand', () => {
    expect(projectFileKind(JSON.stringify({ name: 'Story', timelineLabel: 'Chapter' }))).toBe('ours')
    expect(projectFileKind(JSON.stringify({ schemaVersion: 5, name: 'Story', boards: ['main'] }))).toBe('ours')
  })

  it('knows files of other programs', () => {
    for (const text of [NX, DOTNET, '{}', '[]', 'null', '{"schemaVersion": 2, "name": "x"}']) expect(projectFileKind(text), text).toBe('foreign')
  })

  it('does not call broken JSON another program’s: it may be a damaged project', () => {
    expect(projectFileKind('')).toBe('unreadable')
    expect(projectFileKind('{"schemaVersion": 5,\n<<<<<<< HEAD')).toBe('unreadable')
  })
})

describe('opening another program’s folder (#129)', () => {
  let root = ''
  beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'zyx-foreign-'))))
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('is refused, and changes nothing', async () => {
    mkdirSync(join(root, 'notes'))
    writeFileSync(join(root, 'notes', 'mine.md'), 'Mine.\n')
    writeFileSync(join(root, 'project.json'), NX)
    const before = readdirSync(root, { recursive: true })
    await expect(openProject(root, true)).rejects.toThrow('belongs to another program')
    expect(readdirSync(root, { recursive: true })).toEqual(before)
    expect(readFileSync(join(root, 'project.json'), 'utf8')).toBe(NX)
  })

  it('still opens a new project of ours', async () => {
    const dir = join(root, 'Story')
    await createProject(dir)
    expect((await openProject(dir)).snapshot.project.name).toBe('Story')
  })
})
