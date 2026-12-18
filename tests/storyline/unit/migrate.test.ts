import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { migrateIfNeeded, needsMigration } from '@main/data/migrate'
import { MIGRATION_MARKER } from '@main/data/migrateV5'
import { createProject, loadSnapshot } from '@main/projectService'
import { orderedLeaves } from '@shared/columns'
import { SCHEMA_VERSION } from '@shared/types'

let root: string
const exists = (p: string): Promise<boolean> => fs.access(p).then(() => true).catch(() => false)

/** Write a synthetic v1 (schema 1) project: global entity folders + flat board files. */
async function writeV1Project(): Promise<void> {
  await fs.mkdir(join(root, 'characters'), { recursive: true })
  await fs.mkdir(join(root, 'timeline'), { recursive: true })
  await fs.mkdir(join(root, 'notes'), { recursive: true })
  await fs.mkdir(join(root, 'boards'), { recursive: true })

  await fs.writeFile(join(root, 'characters', 'wolf.md'), '---\nid: wolf\nname: Wolf\ncolour: "#333"\n---\n')
  await fs.writeFile(join(root, 'characters', 'lonely.md'), '---\nid: lonely\nname: Lonely\ncolour: "#111"\n---\n')
  await fs.writeFile(join(root, 'timeline', 'ch1.md'), '---\nid: ch1\ntype: chapter\nlabel: Ch1\norder: 1\n---\n')
  await fs.writeFile(join(root, 'notes', 'hunt.md'), '---\ntitle: The Hunt\n---\n\nBody\n')

  await fs.writeFile(
    join(root, 'boards', 'main.json'),
    JSON.stringify({
      id: 'main',
      name: 'Main Board',
      cards: [{ id: 'c1', noteFile: 'notes/hunt.md', rowId: 'wolf', colStart: 'ch1', colEnd: 'ch1' }],
      rowOrder: ['wolf'],
      colOrder: ['ch1']
    })
  )
  await fs.writeFile(join(root, 'boards', 'thettana.json'), JSON.stringify({ id: 'thettana', name: 'Thettana', cards: [] }))
  await fs.writeFile(
    join(root, 'project.json'),
    JSON.stringify({ schemaVersion: 1, name: 'Story', timelineLabel: 'Chapter', boards: ['main', 'thettana'] })
  )
}

beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'zn-story-line-migrate-'))
})
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

describe('v1 → v2 migration', () => {
  it('moves shared entities into per-board folders and stamps v2', async () => {
    await writeV1Project()
    await migrateIfNeeded(root)

    // Board files moved into folders.
    expect(await exists(join(root, 'boards', 'main', 'board.json'))).toBe(true)
    expect(await exists(join(root, 'boards', 'thettana', 'board.json'))).toBe(true)

    // main got the entities its card references.
    expect(await exists(join(root, 'boards', 'main', 'timeline', 'ch1.md'))).toBe(true)
    expect(await exists(join(root, 'boards', 'main', 'notes', 'hunt.md'))).toBe(true)

    // The chain ends at schema 5, where characters are the project's again —
    // the referenced one and the unreferenced one alike, none lost.
    expect(await exists(join(root, 'characters', 'wolf.md'))).toBe(true)
    expect(await exists(join(root, 'characters', 'lonely.md'))).toBe(true)
    expect(await exists(join(root, 'boards', 'main', 'characters'))).toBe(false)

    // Old flat board files are gone.
    expect(await exists(join(root, 'boards', 'main.json'))).toBe(false)

    // Backups + version stamp (chains v1→v2→v3→v4→v5).
    expect(await exists(join(root, '.zn-story-line-backup-v1'))).toBe(true)
    expect(await exists(join(root, '.zn-story-line-backup-v2'))).toBe(true)
    expect(await exists(join(root, '.zn-story-line-backup-v3'))).toBe(true)
    expect(await exists(join(root, '.zn-story-line-backup-v4'))).toBe(true)
    const project = JSON.parse(await fs.readFile(join(root, 'project.json'), 'utf8'))
    expect(project.schemaVersion).toBe(SCHEMA_VERSION)

    // v3: notes got uids and the card links by uid, not filename.
    const huntRaw = await fs.readFile(join(root, 'boards', 'main', 'notes', 'hunt.md'), 'utf8')
    const uidMatch = huntRaw.match(/uid:\s*(\S+)/)
    expect(uidMatch).not.toBeNull()
    const board = JSON.parse(await fs.readFile(join(root, 'boards', 'main', 'board.json'), 'utf8'))
    expect(board.cards[0].noteFile).toBeUndefined()
    expect(board.cards[0].noteUid).toBe(uidMatch![1])
  })

  it('is idempotent (a second run is a no-op)', async () => {
    await writeV1Project()
    await migrateIfNeeded(root)
    await migrateIfNeeded(root) // should early-return on v2
    const snap = await loadSnapshot(root)
    expect(snap.boards.map((b) => b.board.id).sort()).toEqual(['main', 'thettana'])
    const main = snap.boards.find((b) => b.board.id === 'main')!
    expect(main.characters.map((c) => c.id).sort()).toEqual(['lonely', 'wolf'])
    expect(main.board.cards).toHaveLength(1)
  })
})

// ── v3 → v4: groups become entities (Issue #104) ───────────────────────────────

/** A unit file as schema v3 wrote it: a `group` string, a *global* `order`. */
const v3Unit = (id: string, order: number, group?: string, body = '\n## Notes\n\n\n## Research\n\n'): string =>
  `---\nid: ${id}\nlabel: ${id.toUpperCase()}\norder: ${order}\n${group ? `group: ${group}\n` : ''}---\n${body}`

async function writeV3Project(opts: {
  units: Array<[id: string, order: number, group?: string, body?: string]>
  collapsed?: string[]
  extraProject?: Record<string, unknown>
}): Promise<void> {
  const boardDir = join(root, 'boards', 'main')
  await fs.mkdir(join(boardDir, 'timeline'), { recursive: true })
  for (const [id, order, group, body] of opts.units) {
    await fs.writeFile(join(boardDir, 'timeline', `${id}.md`), v3Unit(id, order, group, body))
  }
  await fs.writeFile(
    join(boardDir, 'board.json'),
    JSON.stringify({ id: 'main', name: 'Main', cards: [], collapsedColGroups: opts.collapsed ?? [] })
  )
  await fs.writeFile(
    join(root, 'project.json'),
    JSON.stringify({
      schemaVersion: 3,
      name: 'Story',
      timelineLabel: 'Chapter',
      boards: ['main'],
      ...opts.extraProject
    })
  )
}

const readProject = async (): Promise<Record<string, unknown>> =>
  JSON.parse(await fs.readFile(join(root, 'project.json'), 'utf8'))

describe('v3 → v4 migration', () => {
  it('turns each distinct group label into a group entity with an empty note', async () => {
    await writeV3Project({
      units: [['s1', 1, 'Act 1'], ['s2', 2, 'Act 1'], ['s3', 3, 'Act 2']]
    })
    await migrateIfNeeded(root)

    const snap = await loadSnapshot(root)
    const main = snap.boards[0]
    expect(main.colGroups.map((g) => [g.id, g.label])).toEqual([
      ['act-1', 'Act 1'],
      ['act-2', 'Act 2']
    ])
    expect(main.colGroups.every((g) => !g.hasNote)).toBe(true)
    expect(main.timeline.find((t) => t.id === 's1')?.parent).toBe('act-1')
    expect(main.timeline.find((t) => t.id === 's3')?.parent).toBe('act-2')
  })

  it('removes `group` from every unit file and keeps the rest of it (body included)', async () => {
    await writeV3Project({ units: [['s1', 1, 'Act 1', '\nWhat happens here.\n']] })
    await migrateIfNeeded(root)

    const raw = await fs.readFile(join(root, 'boards', 'main', 'timeline', 's1.md'), 'utf8')
    expect(raw).not.toMatch(/^group:/m)
    expect(raw).toMatch(/^parent: act-1$/m)
    expect(raw).toContain('What happens here.')
    expect(raw).toMatch(/^label: S1$/m)
  })

  it('draws the same columns in the same order as the old layout did', async () => {
    // The old layout gathered every unit sharing a label into one block, at the
    // position of the first — so "Act 1" below pulls s4 up beside s1 and s2.
    await writeV3Project({
      units: [
        ['s1', 1, 'Act 1'],
        ['s2', 2],
        ['s3', 3, 'Act 2'],
        ['s4', 4, 'Act 1'],
        ['s5', 5]
      ]
    })
    await migrateIfNeeded(root)

    const main = (await loadSnapshot(root)).boards[0]
    expect(orderedLeaves(main.colGroups, main.timeline).map((u) => u.id)).toEqual([
      's1',
      's4', // gathered into Act 1
      's2',
      's3',
      's5'
    ])
  })

  it('numbers `order` among siblings rather than globally', async () => {
    await writeV3Project({ units: [['s1', 10, 'A'], ['s2', 20, 'A'], ['s3', 30]] })
    await migrateIfNeeded(root)

    const main = (await loadSnapshot(root)).boards[0]
    const order = Object.fromEntries(main.timeline.map((t) => [t.id, t.order]))
    expect(order).toMatchObject({ s1: 1, s2: 2 }) // within the group
    expect(order.s3).toBe(2) // after the group, which is 1st at the top
    expect(main.colGroups[0].order).toBe(1)
  })

  it('carries collapsed groups from labels to ids, dropping labels that match nothing', async () => {
    await writeV3Project({
      units: [['s1', 1, 'Act 1']],
      collapsed: ['Act 1', 'No Such Group']
    })
    await migrateIfNeeded(root)

    const board = JSON.parse(await fs.readFile(join(root, 'boards', 'main', 'board.json'), 'utf8'))
    expect(board.collapsedColGroups).toEqual(['act-1'])
  })

  it('names the two levels it produced, keeping the existing label for the deepest', async () => {
    await writeV3Project({ units: [['s1', 1, 'Act 1']], extraProject: { timelineLabel: 'Scene' } })
    await migrateIfNeeded(root)

    const project = await readProject()
    expect(project.timelineLevelLabels).toEqual(['Group', 'Scene'])
    expect(project.timelineLabel).toBe('Scene')
    expect(project.schemaVersion).toBe(SCHEMA_VERSION)
  })

  it('leaves a project that never used groups flat — no levels, no group files', async () => {
    await writeV3Project({ units: [['s1', 1], ['s2', 2]] })
    await migrateIfNeeded(root)

    expect((await readProject()).timelineLevelLabels).toBeUndefined()
    expect(await exists(join(root, 'boards', 'main', 'colgroups'))).toBe(false)
    const main = (await loadSnapshot(root)).boards[0]
    expect(main.colGroups).toEqual([])
    expect(main.timeline.every((t) => t.parent === undefined)).toBe(true)
  })

  it('does not overwrite level labels that already exist', async () => {
    await writeV3Project({
      units: [['s1', 1, 'Act 1']],
      extraProject: { timelineLevelLabels: ['Part', 'Chapter'] }
    })
    await migrateIfNeeded(root)
    expect((await readProject()).timelineLevelLabels).toEqual(['Part', 'Chapter'])
  })

  it('backs the project up first', async () => {
    await writeV3Project({ units: [['s1', 1, 'Act 1']] })
    await migrateIfNeeded(root)

    const backed = await fs.readFile(join(root, '.zn-story-line-backup-v3', 'boards', 'main', 'timeline', 's1.md'), 'utf8')
    expect(backed).toMatch(/^group: Act 1$/m) // the original, untouched
    const oldProject = JSON.parse(await fs.readFile(join(root, '.zn-story-line-backup-v3', 'project.json'), 'utf8'))
    expect(oldProject.schemaVersion).toBe(3)
  })

  it('is a no-op the second time', async () => {
    await writeV3Project({ units: [['s1', 1, 'Act 1'], ['s2', 2]] })
    await migrateIfNeeded(root)
    const first = await loadSnapshot(root)
    await migrateIfNeeded(root)
    const second = await loadSnapshot(root)
    expect(second.boards[0].colGroups).toEqual(first.boards[0].colGroups)
    expect(second.boards[0].timeline).toEqual(first.boards[0].timeline)
  })

  it('migrates every board of a project, each with its own groups', async () => {
    await writeV3Project({ units: [['s1', 1, 'Act 1']] })
    const second = join(root, 'boards', 'second')
    await fs.mkdir(join(second, 'timeline'), { recursive: true })
    await fs.writeFile(join(second, 'timeline', 'x1.md'), v3Unit('x1', 1, 'Act 1'))
    await fs.writeFile(join(second, 'board.json'), JSON.stringify({ id: 'second', name: 'Second', cards: [] }))
    await migrateIfNeeded(root)

    const snap = await loadSnapshot(root)
    expect(snap.boards.map((b) => b.colGroups.map((g) => g.id))).toEqual([['act-1'], ['act-1']])
  })
})

describe('needsMigration', () => {
  it('is false for a project already on the current schema', async () => {
    await createProject(root)
    expect(await needsMigration(root)).toBe(false)
  })

  it('is true for a project stamped with an older schema version, without migrating it', async () => {
    await writeV1Project()
    expect(await needsMigration(root)).toBe(true)
    // Read-only: the on-disk layout is untouched.
    expect(await exists(join(root, 'boards', 'main.json'))).toBe(true)
    expect(await exists(join(root, 'boards', 'main'))).toBe(false)
  })

  it('is false when project.json is missing or unreadable — a different failure to surface elsewhere', async () => {
    expect(await needsMigration(root)).toBe(false)
  })
})

// ── v4 → v5: characters, trees and assets move to the project (Zyx Plot #82) ──

const PNG_A = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1])
const PNG_B = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 2])

const v4Char = (id: string, name: string, extra = ''): string =>
  `---\nid: ${id}\ntype: character\nname: ${name}\ncolour: '#333333'\n${extra}---\n`

/** Two v4 boards. Both have a character `mina`; `book2` lists no members (pre-v0.6.0). */
async function writeV4Project(): Promise<void> {
  const b1 = join(root, 'boards', 'book1')
  const b2 = join(root, 'boards', 'book2')
  for (const b of [b1, b2]) {
    for (const sub of ['characters', 'timeline', 'notes', 'views', 'assets']) await fs.mkdir(join(b, sub), { recursive: true })
  }
  await fs.writeFile(join(b1, 'characters', 'mina.md'), v4Char('mina', 'Mina Harker', 'group: Hunters\nspouse:\n  - jon\n'))
  await fs.writeFile(join(b1, 'characters', 'jon.md'), v4Char('jon', 'Jonathan Harker', 'spouse:\n  - mina\n'))
  await fs.writeFile(join(b2, 'characters', 'mina.md'), v4Char('mina', 'Mina Murray', 'group: Family\nfather: dad\n') + '\nHer note. ![](assets/map.png)\n')
  await fs.writeFile(join(b2, 'characters', 'dad.md'), v4Char('dad', 'Mr Murray'))

  await fs.writeFile(
    join(b1, 'board.json'),
    JSON.stringify({ id: 'book1', name: 'Book 1', cards: [], members: ['mina', 'jon'], rowOrder: ['jon', 'mina'], views: ['harkers'] })
  )
  await fs.writeFile(
    join(b2, 'board.json'),
    JSON.stringify({
      id: 'book2',
      name: 'Book 2',
      cards: [{ id: 'c1', noteUid: 'n_1', rowId: 'mina', colStart: 'x', colEnd: 'x' }],
      rowOrder: ['mina', 'dad'],
      rowGroupOrder: ['Family'],
      hiddenRows: ['mina'],
      presets: [{ name: 'Only dad', hiddenRows: ['mina'], hiddenCols: [] }],
      views: ['harkers', 'murrays']
    })
  )
  await fs.writeFile(join(b2, 'notes', 'n.md'), '---\nuid: n_1\ntitle: N\nimage: assets/map.png\n---\n\nSee ![](assets/map.png) and ![](assets/same.png).\n')

  await fs.writeFile(join(b1, 'views', 'harkers.json'), JSON.stringify({ id: 'harkers', name: 'Harkers', root: 'mina', members: ['mina', 'jon'] }))
  await fs.writeFile(join(b2, 'views', 'harkers.json'), JSON.stringify({ id: 'harkers', name: 'Harkers 2', root: 'mina', members: ['mina'], overrides: { mina: { x: 1, y: 2 } } }))
  await fs.writeFile(join(b2, 'views', 'murrays.json'), JSON.stringify({ id: 'murrays', name: 'Murrays', root: 'dad', members: ['dad', 'mina'] }))

  await fs.writeFile(join(b1, 'assets', 'map.png'), PNG_A)
  await fs.writeFile(join(b2, 'assets', 'map.png'), PNG_B)
  await fs.writeFile(join(b1, 'assets', 'same.png'), PNG_A)
  await fs.writeFile(join(b2, 'assets', 'same.png'), PNG_A)

  await fs.writeFile(
    join(root, 'project.json'),
    JSON.stringify({ schemaVersion: 4, name: 'Dracula', timelineLabel: 'Chapter', boards: ['book1', 'book2'], families: {} })
  )
}

const readJsonFile = async (...p: string[]): Promise<Record<string, any>> =>
  JSON.parse(await fs.readFile(join(root, ...p), 'utf8'))

describe('v4 → v5 migration (Zyx Plot #82)', () => {
  it('moves every character into the project pool, the later clash renamed, nothing merged', async () => {
    await writeV4Project()
    const report = await migrateIfNeeded(root)

    expect((await fs.readdir(join(root, 'characters'))).sort()).toEqual(['dad.md', 'jon.md', 'mina-2.md', 'mina.md'])
    expect(await fs.readFile(join(root, 'characters', 'mina.md'), 'utf8')).toContain('Mina Harker')
    const murray = await fs.readFile(join(root, 'characters', 'mina-2.md'), 'utf8')
    expect(murray).toContain('id: mina-2')
    expect(murray).toContain('Her note.')
    expect(report?.renames).toContainEqual({ kind: 'character', boardId: 'book2', from: 'mina', to: 'mina-2', name: 'Mina Murray' })
  })

  it('moves the group to the board, and keeps family links on their own board', async () => {
    await writeV4Project()
    await migrateIfNeeded(root)
    expect((await readJsonFile('boards', 'book1', 'board.json')).rowGroups).toEqual({ mina: 'Hunters' })
    expect((await readJsonFile('boards', 'book2', 'board.json')).rowGroups).toEqual({ 'mina-2': 'Family' })
    const murray = await fs.readFile(join(root, 'characters', 'mina-2.md'), 'utf8')
    expect(murray).not.toContain('group')
    expect(murray).toContain('father: dad')
    expect(await fs.readFile(join(root, 'characters', 'jon.md'), 'utf8')).toMatch(/spouse:\s*\n\s*- mina\n/)
  })

  it('points every reference on the later board at the renamed character', async () => {
    await writeV4Project()
    await migrateIfNeeded(root)
    const b2 = await readJsonFile('boards', 'book2', 'board.json')
    // members was absent (everyone was a row): it becomes the board's own cast.
    expect(b2.members.sort()).toEqual(['dad', 'mina-2'])
    expect(b2.cards[0].rowId).toBe('mina-2')
    expect(b2.rowOrder).toEqual(['mina-2', 'dad'])
    expect(b2.rowGroupOrder).toEqual(['Family'])
    expect(b2.hiddenRows).toEqual(['mina-2'])
    expect(b2.presets[0].hiddenRows).toEqual(['mina-2'])
    expect(b2.views).toEqual([])
    // The first board keeps its ids.
    expect((await readJsonFile('boards', 'book1', 'board.json')).members).toEqual(['mina', 'jon'])
  })

  it('moves the trees to the project, renaming a clash and following renamed characters', async () => {
    await writeV4Project()
    const report = await migrateIfNeeded(root)
    expect((await fs.readdir(join(root, 'views'))).sort()).toEqual(['harkers-2.json', 'harkers.json', 'murrays.json'])
    const second = await readJsonFile('views', 'harkers-2.json')
    expect(second).toMatchObject({ id: 'harkers-2', root: 'mina-2', members: ['mina-2'], overrides: { 'mina-2': { x: 1, y: 2 } } })
    expect((await readJsonFile('views', 'murrays.json')).members).toEqual(['dad', 'mina-2'])
    expect((await readProject()).views).toEqual(['harkers', 'harkers-2', 'murrays'])
    expect(report?.renames).toContainEqual({ kind: 'view', boardId: 'book2', from: 'harkers', to: 'harkers-2', name: 'Harkers 2' })
  })

  it('merges the asset folders: same bytes kept once, different bytes renamed and re-linked', async () => {
    await writeV4Project()
    const report = await migrateIfNeeded(root)
    expect((await fs.readdir(join(root, 'assets'))).sort()).toEqual(['map-2.png', 'map.png', 'same.png'])
    expect(new Uint8Array(await fs.readFile(join(root, 'assets', 'map-2.png')))).toEqual(PNG_B)
    const note = await fs.readFile(join(root, 'boards', 'book2', 'notes', 'n.md'), 'utf8')
    expect(note).toContain('image: assets/map-2.png')
    expect(note).toContain('![](assets/map-2.png)')
    expect(note).toContain('![](assets/same.png)')
    expect(await fs.readFile(join(root, 'characters', 'mina-2.md'), 'utf8')).toContain('![](assets/map-2.png)')
    expect(report?.renames).toContainEqual({ kind: 'asset', boardId: 'book2', from: 'map.png', to: 'map-2.png' })
    expect(report?.renames.filter((r) => r.kind === 'asset')).toHaveLength(1)
  })

  it('stamps schema 5, backs up first, removes the old folders and loads cleanly', async () => {
    await writeV4Project()
    await migrateIfNeeded(root)
    expect((await readProject()).schemaVersion).toBe(5)
    expect(await exists(join(root, '.zn-story-line-backup-v4', 'boards', 'book2', 'characters', 'mina.md'))).toBe(true)
    for (const b of ['book1', 'book2']) {
      for (const sub of ['characters', 'views', 'assets']) expect(await exists(join(root, 'boards', b, sub))).toBe(false)
    }
    expect(await exists(join(root, MIGRATION_MARKER))).toBe(false)

    const snap = await loadSnapshot(root)
    expect(snap.characters.map((c) => c.id)).toEqual(['dad', 'jon', 'mina', 'mina-2'])
    const book2 = snap.boards.find((b) => b.board.id === 'book2')!
    expect(book2.characters.find((c) => c.id === 'mina-2')?.group).toBe('Family')
    expect(book2.characters.find((c) => c.id === 'mina')?.group).toBeUndefined()
    expect(snap.views.map((v) => v.id)).toEqual(['harkers', 'harkers-2', 'murrays'])
  })

  it('refuses to mix in a "characters" folder it did not make, and changes nothing', async () => {
    await writeV4Project()
    await fs.mkdir(join(root, 'characters'))
    await fs.writeFile(join(root, 'characters', 'my-own-note.md'), 'mine')
    await expect(migrateIfNeeded(root)).rejects.toThrow(/did not make/)
    expect((await readProject()).schemaVersion).toBe(4)
    expect(await exists(join(root, 'boards', 'book1', 'characters', 'mina.md'))).toBe(true)
  })

  it('starts again cleanly after a run that stopped while copying', async () => {
    await writeV4Project()
    // What an interrupted run leaves: a marker, and half a pool.
    await fs.mkdir(join(root, 'characters'))
    await fs.writeFile(join(root, 'characters', 'mina.md'), 'half written')
    await fs.writeFile(join(root, MIGRATION_MARKER), JSON.stringify({ phase: 'copy', assets: [], boards: ['book1', 'book2'] }))
    await migrateIfNeeded(root)
    expect((await fs.readdir(join(root, 'characters'))).sort()).toEqual(['dad.md', 'jon.md', 'mina-2.md', 'mina.md'])
    expect(await fs.readFile(join(root, 'characters', 'mina.md'), 'utf8')).toContain('Mina Harker')
  })

  it('finishes the tidy-up of a run that stopped after stamping schema 5', async () => {
    await writeV4Project()
    await migrateIfNeeded(root)
    // Put an old folder back, as if the run had stopped before removing it.
    await fs.mkdir(join(root, 'boards', 'book1', 'characters'))
    await fs.writeFile(join(root, MIGRATION_MARKER), JSON.stringify({ phase: 'cleanup', assets: [], boards: ['book1'] }))
    await migrateIfNeeded(root)
    expect(await exists(join(root, 'boards', 'book1', 'characters'))).toBe(false)
    expect(await exists(join(root, MIGRATION_MARKER))).toBe(false)
  })

  it('is a no-op the second time', async () => {
    await writeV4Project()
    await migrateIfNeeded(root)
    const before = await fs.readFile(join(root, 'characters', 'mina-2.md'), 'utf8')
    expect(await migrateIfNeeded(root)).toBeNull()
    expect(await fs.readFile(join(root, 'characters', 'mina-2.md'), 'utf8')).toBe(before)
  })
})
