import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { projectFiles, stampChanges, stampProject, type Stamps } from '../../src/plugin/sweep'

// #150: finding the outside changes Obsidian missed, by size and modified time.

const roots: string[] = []
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true })
})

/** A small project on disk, with a dot-folder backup that must never be checked. */
function project(): string {
  const root = mkdtempSync(join(tmpdir(), 'zyx-sweep-')).replace(/\\/g, '/')
  roots.push(root)
  const files: Record<string, string> = {
    'project.json': '{}',
    'characters/ana.md': '---\nid: ana\n---\n',
    'places/home.md': '---\nid: home\n---\n',
    'views/tree.json': '{}',
    'boards/main/board.json': '{}',
    'boards/main/timeline/ch-1.md': '---\nlabel: One\n---\n',
    'boards/main/colgroups/act-1.md': '---\nlabel: Act\n---\n',
    'boards/main/notes/card.md': '---\ntitle: Card\n---\n',
    'boards/main/notes/.hidden.md': 'x',
    'boards/main/timeline/readme.txt': 'not a column',
    '.zn-story-line-backup-v4/boards/main/board.json': '{}',
    'boards/.trash/board.json': '{}'
  }
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true })
    writeFileSync(join(root, rel), text)
  }
  return root
}

/** Rewrite a file with a modified time a few seconds later, as a later edit would have. */
function edit(root: string, rel: string, text: string): void {
  const path = join(root, rel)
  writeFileSync(path, text)
  const later = new Date(Date.now() + 5000)
  utimesSync(path, later, later)
}

describe('which files are checked', () => {
  it('every file Zyx Plot reads, and nothing in a dot-folder or of another kind', async () => {
    const root = project()
    expect((await projectFiles(root)).sort()).toEqual(
      [
        'boards/main/board.json',
        'boards/main/colgroups/act-1.md',
        'boards/main/notes/card.md',
        'boards/main/timeline/ch-1.md',
        'calendars.json',
        'characters/ana.md',
        'places/home.md',
        'project.json',
        'views/tree.json'
      ].sort()
    )
  })

  it('stamps only files that exist (no calendars.json here)', async () => {
    const stamps = await stampProject(project())
    expect(stamps.has('calendars.json')).toBe(false)
    expect(stamps.size).toBe(8)
  })

  it('copes with a project that has no boards or project folders yet', async () => {
    const root = mkdtempSync(join(tmpdir(), 'zyx-sweep-')).replace(/\\/g, '/')
    roots.push(root)
    writeFileSync(join(root, 'project.json'), '{}')
    expect([...(await stampProject(root)).keys()]).toEqual(['project.json'])
  })
})

describe('what changed since the last check', () => {
  it('finds edited, new and deleted files', async () => {
    const root = project()
    const before = await stampProject(root)
    edit(root, 'boards/main/timeline/ch-1.md', '---\nlabel: 1.1\n---\n')
    edit(root, 'boards/main/timeline/ch-2.md', '---\nlabel: 1.2\n---\n')
    rmSync(join(root, 'places/home.md'))
    expect(stampChanges(before, await stampProject(root))).toEqual([
      { rel: 'boards/main/timeline/ch-1.md', type: 'change' },
      { rel: 'boards/main/timeline/ch-2.md', type: 'add' },
      { rel: 'places/home.md', type: 'unlink' }
    ])
  })

  it('nothing, when nothing changed', async () => {
    const root = project()
    expect(stampChanges(await stampProject(root), await stampProject(root))).toEqual([])
  })

  it('a change of size alone counts, as does one of time alone', () => {
    const before: Stamps = new Map([['a.md', { mtimeMs: 1, size: 10 }], ['b.md', { mtimeMs: 1, size: 10 }]])
    const after: Stamps = new Map([['a.md', { mtimeMs: 1, size: 11 }], ['b.md', { mtimeMs: 2, size: 10 }]])
    expect(stampChanges(before, after).map((c) => c.rel)).toEqual(['a.md', 'b.md'])
  })
})
