import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createProject, loadSnapshot } from '@main/projectService'
import { SCHEMA_VERSION } from '@shared/types'

// #132: opening a project stamps lastOpened in project.json, but never one saved
// by a newer version, which opens read-only.

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'zyx-readonly-')).replace(/\\/g, '/')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const projectFile = (): string => join(root, 'project.json')

describe('opening a project', () => {
  it('stamps when it was last opened', async () => {
    await createProject(root)
    const raw = JSON.parse(readFileSync(projectFile(), 'utf8')) as Record<string, unknown>
    writeFileSync(projectFile(), JSON.stringify({ ...raw, lastOpened: '2000-01-01' }))
    await loadSnapshot(root, true)
    expect(JSON.parse(readFileSync(projectFile(), 'utf8')).lastOpened).not.toBe('2000-01-01')
  })

  it('writes nothing to a project saved by a newer version', async () => {
    await createProject(root)
    const raw = JSON.parse(readFileSync(projectFile(), 'utf8')) as Record<string, unknown>
    // As a newer Zyx Plot might write it: a newer schema and a key this one doesn't know.
    const newer = JSON.stringify({ ...raw, schemaVersion: SCHEMA_VERSION + 1, somethingNew: { kept: true } })
    writeFileSync(projectFile(), newer)
    const snap = await loadSnapshot(root, true)
    expect(snap.project.schemaVersion).toBe(SCHEMA_VERSION + 1)
    expect(readFileSync(projectFile(), 'utf8')).toBe(newer)
  })
})
