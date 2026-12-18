import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { isEmptyEntityBody } from '@shared/entityBody'
import type { Board } from '@shared/types'
import { MANUSCRIPT_ROW_ID, ROW_HEADER_W_MIN, normalizeRowHeaderWidth } from '@shared/types'
import { promises as fs } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import {
  ensureBoardDirs,
  writeCharacter,
  readCharacter,
  listCharacters,
  writeNote,
  readNote,
  listNoteMetas,
  writeBoard,
  readBoard,
  listBoardIds,
  readEntityBody,
  writeEntityBody,
  readProject,
  writeTimelineUnit,
  readTimelineUnit
} from '@main/data/repository'

let root: string
const BID = 'main'

beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'zn-story-line-repo-'))
  await ensureBoardDirs(root, BID)
})
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

describe('character repository (the project pool, schema 5)', () => {
  it('round-trips fields and custom data', async () => {
    await writeCharacter(root, {
      id: 'rowan',
      type: 'character',
      name: 'Rowan',
      colour: '#E24B4A',
      age: 34,
      group: 'Humans',
      custom: { homeland: 'North' }
    })
    const { value } = await readCharacter(root, 'rowan')
    expect(value.name).toBe('Rowan')
    expect(value.age).toBe(34)
    expect(value.custom?.homeland).toBe('North')
    // A row's group is per board since schema 5 (#85): never in the file, never read from it.
    expect(value.group).toBeUndefined()
    expect(await fs.readFile(join(root, 'characters', 'rowan.md'), 'utf8')).not.toContain('group')
  })

  it('keeps characters in <project>/characters, not under a board', async () => {
    await writeCharacter(root, { id: 'k', type: 'character', name: 'K', colour: '#000' })
    await expect(fs.stat(join(root, 'characters', 'k.md'))).resolves.toBeTruthy()
    await expect(fs.stat(join(root, 'boards', BID, 'characters'))).rejects.toThrow()
  })

  it('preserves an externally-edited body across a frontmatter-only write', async () => {
    await writeCharacter(root, { id: 'k', type: 'character', name: 'K', colour: '#000' })
    const path = join(root, 'characters', 'k.md')
    const raw = (await fs.readFile(path, 'utf8')) + '\n## Notes\n\nExternally authored.\n'
    await fs.writeFile(path, raw)

    const { value } = await readCharacter(root, 'k')
    await writeCharacter(root, { ...value, age: 40 })
    const after = await fs.readFile(path, 'utf8')
    expect(after).toContain('Externally authored.')
    expect(after).toContain('age: 40')
  })

  // Issue #33: the Characters tab reads "has a body" as "a note was written",
  // so a new character must not be seeded with one. (gray-matter always ends the
  // file with a newline, hence `isEmptyEntityBody` rather than `toBe('')`.)
  it('creates a character with no body at all', async () => {
    await writeCharacter(root, { id: 'k', type: 'character', name: 'K', colour: '#000' })
    const body = await readEntityBody(root, BID, 'character', 'k')
    expect(body.trim()).toBe('')
    expect(isEmptyEntityBody(body)).toBe(true)
  })

  it('drops a skeleton-only body when the character is next written', async () => {
    await writeCharacter(root, { id: 'k', type: 'character', name: 'K', colour: '#000' })
    const path = join(root, 'characters', 'k.md')
    await fs.writeFile(path, (await fs.readFile(path, 'utf8')) + '\n## Notes\n\n\n## Research\n\n')

    const { value } = await readCharacter(root, 'k')
    await writeCharacter(root, { ...value, age: 40 })
    const after = await fs.readFile(path, 'utf8')
    expect(after).not.toContain('## Notes')
    expect(after).toContain('age: 40')
  })

  it('does not persist a skeleton-only body written from an editor', async () => {
    await writeCharacter(root, { id: 'k', type: 'character', name: 'K', colour: '#000' })
    await writeEntityBody(root, BID, 'character', 'k', '\n## Notes\n\n\n## Research\n\n')
    expect((await readEntityBody(root, BID, 'character', 'k')).trim()).toBe('')
  })

  // Issue #41: the board marks the rows worth clicking, so every character read
  // carries whether its file holds a note.
  it('flags whether a character has a note', async () => {
    await writeCharacter(root, { id: 'k', type: 'character', name: 'K', colour: '#000' })
    expect((await readCharacter(root, 'k')).value.hasNote).toBeUndefined()

    // The old skeleton is not a note, so it must not light the row up.
    await writeEntityBody(root, BID, 'character', 'k', '\n## Notes\n\n\n## Research\n\n')
    expect((await readCharacter(root, 'k')).value.hasNote).toBeUndefined()

    await writeEntityBody(root, BID, 'character', 'k', '\n## Notes\n\nQuiet, precise.\n')
    expect((await readCharacter(root, 'k')).value.hasNote).toBe(true)
  })

  it('keeps the derived hasNote flag out of the file', async () => {
    await writeCharacter(root, { id: 'k', type: 'character', name: 'K', colour: '#000' })
    await writeEntityBody(root, BID, 'character', 'k', 'Quiet, precise.\n')
    const { value } = await readCharacter(root, 'k')
    await writeCharacter(root, value)
    const raw = await fs.readFile(join(root, 'characters', 'k.md'), 'utf8')
    expect(raw).not.toContain('hasNote')
    expect(raw).toContain('Quiet, precise.')
  })

  it('lists the project’s characters', async () => {
    await writeCharacter(root, { id: 'a', type: 'character', name: 'A', colour: '#1' })
    await writeCharacter(root, { id: 'b', type: 'character', name: 'B', colour: '#2' })
    expect((await listCharacters(root)).length).toBe(2)
  })

  it('edits the body via writeEntityBody while preserving frontmatter', async () => {
    await writeCharacter(root, { id: 'k', type: 'character', name: 'Rowan', colour: '#E24B4A', age: 34 })
    await writeEntityBody(root, BID, 'character', 'k', '\n## Notes\n\nEdited in the dedicated editor.\n')
    expect(await readEntityBody(root, BID, 'character', 'k')).toContain('Edited in the dedicated editor.')
    // Frontmatter (form fields) untouched.
    const { value } = await readCharacter(root, 'k')
    expect(value.name).toBe('Rowan')
    expect(value.age).toBe(34)
  })
})

// Zyx Plot #25: scenes are no longer seeded with `## Notes` / `## Research`.
describe('timeline repository (per board)', () => {
  it('writes a new scene with no body', async () => {
    await writeTimelineUnit(root, BID, { id: 's1', label: 'Scene 1', order: 1 })
    expect((await readEntityBody(root, BID, 'timeline', 's1')).trim()).toBe('')
    const raw = await fs.readFile(join(root, 'boards', BID, 'timeline', 's1.md'), 'utf8')
    expect(raw).not.toContain('## Notes')
    expect(raw).not.toContain('## Research')
    expect((await readTimelineUnit(root, BID, 's1')).value.hasNote).toBeUndefined()
  })

  it('keeps the body of an existing scene when it is rewritten', async () => {
    await writeTimelineUnit(root, BID, { id: 's1', label: 'Scene 1', order: 1 })
    await writeEntityBody(root, BID, 'timeline', 's1', 'The storm breaks.\n')
    await writeTimelineUnit(root, BID, { id: 's1', label: 'Scene One', order: 1 })
    expect(await readEntityBody(root, BID, 'timeline', 's1')).toContain('The storm breaks.')
    expect((await readTimelineUnit(root, BID, 's1')).value.hasNote).toBe(true)
  })

  it('still reads an old seeded skeleton as no note', async () => {
    await writeTimelineUnit(root, BID, { id: 's1', label: 'Scene 1', order: 1 })
    await writeEntityBody(root, BID, 'timeline', 's1', '\n## Notes\n\n\n## Research\n\n')
    expect((await readTimelineUnit(root, BID, 's1')).value.hasNote).toBeUndefined()
  })
})

describe('note repository (per board)', () => {
  it('round-trips uid, title, related and body', async () => {
    await writeNote(root, BID, {
      id: 'hunt',
      uid: 'n_deadbeef',
      title: 'The Hunt',
      related: [{ file: 'x.md', comment: 'see also' }],
      created: '2026-06-16',
      body: 'Wolf tracks the pigs.\n'
    })
    const { value } = await readNote(root, BID, 'hunt')
    expect(value.uid).toBe('n_deadbeef')
    expect(value.title).toBe('The Hunt')
    expect(value.related?.[0]).toEqual({ file: 'x.md', comment: 'see also' })
    expect(value.body).toContain('Wolf tracks the pigs.')
  })

  // Issue #46: metas drop the body, so they have to carry whether there was one
  // — that is what puts the 📝 on a card.
  it('flags on the metas whether a note has a body', async () => {
    await writeNote(root, BID, { id: 'hunt', uid: 'n_1', title: 'The Hunt', body: 'Wolf tracks.\n' })
    // A card created in-app starts with a whitespace-only body: not a note yet.
    await writeNote(root, BID, { id: 'quiet', uid: 'n_2', title: 'Quiet', body: '\n' })

    const metas = await listNoteMetas(root, BID)
    const byId = Object.fromEntries(metas.map((n) => [n.id, n]))
    expect(byId.hunt.hasBody).toBe(true)
    expect(byId.hunt.body).toBe('')
    expect(byId.quiet.hasBody).toBeUndefined()
  })

  it('keeps the derived hasBody flag out of the file', async () => {
    await writeNote(root, BID, { id: 'hunt', uid: 'n_1', title: 'The Hunt', body: 'Wolf tracks.\n' })
    const [meta] = await listNoteMetas(root, BID)
    await writeNote(root, BID, { ...meta, body: 'Wolf tracks.\n' })
    const raw = await fs.readFile(join(root, 'boards', BID, 'notes', 'hunt.md'), 'utf8')
    expect(raw).not.toContain('hasBody')
    expect(raw).toContain('Wolf tracks.')
  })
})

describe('board repository', () => {
  it('round-trips a board (boards/<id>/board.json) with cards and zoom', async () => {
    await writeBoard(root, {
      id: BID,
      name: 'Main',
      cards: [{ id: 'c1', noteUid: 'n_x', rowId: 'wolf', colStart: 'ch1', colEnd: 'ch3' }],
      hiddenRows: [],
      hiddenCols: [],
      presets: [],
      rowOrder: ['wolf'],
      rowGroupOrder: [],
      colOrder: ['ch1', 'ch2', 'ch3'],
      collapsedRowGroups: [],
      collapsedColGroups: [],
      zoom: 1.5,
      members: null,
      views: []
    })
    const { value } = await readBoard(root, BID)
    expect(value.cards[0].colEnd).toBe('ch3')
    expect(value.zoom).toBe(1.5)
    expect(await listBoardIds(root)).toContain(BID)
  })

  it('backfills missing fields on an older board file', async () => {
    await fs.mkdir(join(root, 'boards', 'legacy'), { recursive: true })
    await fs.writeFile(
      join(root, 'boards', 'legacy', 'board.json'),
      JSON.stringify({ id: 'legacy', name: 'Legacy', cards: [] })
    )
    const { value } = await readBoard(root, 'legacy')
    expect(value.rowGroupOrder).toEqual([])
    expect(value.collapsedRowGroups).toEqual([])
    expect(value.zoom).toBe(1)
    // Absent means "the default width" (#80) — nothing to migrate.
    expect(value.rowHeaderWidth).toBeUndefined()
  })

  it('round-trips a dragged row-header width, clamped to the minimum', async () => {
    const base: Board = {
      id: 'wide',
      name: 'Wide',
      cards: [],
      hiddenRows: [],
      hiddenCols: [],
      presets: [],
      rowOrder: [],
      rowGroupOrder: [],
      colOrder: [],
      collapsedRowGroups: [],
      collapsedColGroups: [],
      zoom: 1,
      members: null,
      views: [],
      rowHeaderWidth: 320
    }
    await writeBoard(root, base)
    expect((await readBoard(root, 'wide')).value.rowHeaderWidth).toBe(320)

    // A width narrower than the minimum — hand-edited, or written by a build
    // with a lower floor — comes back at the floor rather than unusably narrow.
    await writeBoard(root, { ...base, rowHeaderWidth: 10 })
    expect((await readBoard(root, 'wide')).value.rowHeaderWidth).toBe(ROW_HEADER_W_MIN)
  })
})

describe('Manuscript row on disk (#204)', () => {
  const blank: Board = {
    id: BID,
    name: 'Main',
    cards: [],
    hiddenRows: [],
    hiddenCols: [],
    presets: [],
    rowOrder: [],
    rowGroupOrder: [],
    colOrder: [],
    collapsedRowGroups: [],
    collapsedColGroups: [],
    zoom: 1,
    members: null,
    views: []
  }

  it('round-trips a manuscript card with its cell, and the row toggle', async () => {
    const card = {
      id: 'm1',
      noteUid: 'n_ms',
      rowId: MANUSCRIPT_ROW_ID,
      colStart: 's1',
      colEnd: 's2',
      cell: { kind: 'node' as const, id: 'ch-1' }
    }
    await writeBoard(root, { ...blank, cards: [card], hideManuscriptRow: true })
    const { value } = await readBoard(root, BID)
    expect(value.cards[0]).toEqual(card)
    expect(value.hideManuscriptRow).toBe(true)
  })

  it('keeps a board that never hid the row free of the key', async () => {
    await writeBoard(root, blank)
    expect('hideManuscriptRow' in (await readBoard(root, BID)).value).toBe(false)
  })

  const projectWith = async (extra: Record<string, unknown>): Promise<void> =>
    fs.writeFile(
      join(root, 'project.json'),
      JSON.stringify({ schemaVersion: 4, name: 'P', boards: [BID], ...extra })
    )

  it('reads the level from project.json', async () => {
    await projectWith({ manuscriptLevel: 1 })
    expect((await readProject(root)).value.manuscriptLevel).toBe(1)
  })

  it('reads a missing or nonsense level as no Manuscript row', async () => {
    await projectWith({})
    expect('manuscriptLevel' in (await readProject(root)).value).toBe(false)
    await projectWith({ manuscriptLevel: 'chapter' })
    expect('manuscriptLevel' in (await readProject(root)).value).toBe(false)
  })
})

describe('normalizeRowHeaderWidth', () => {
  it('keeps a usable width and rounds it', () => {
    expect(normalizeRowHeaderWidth(240)).toBe(240)
    expect(normalizeRowHeaderWidth(240.6)).toBe(241)
  })

  it('drops anything that is not a usable number', () => {
    for (const bad of [undefined, null, '200', NaN, Infinity, {}]) {
      expect(normalizeRowHeaderWidth(bad)).toBeUndefined()
    }
  })

  it('raises a too-narrow width to the minimum', () => {
    expect(normalizeRowHeaderWidth(0)).toBe(ROW_HEADER_W_MIN)
    expect(normalizeRowHeaderWidth(-50)).toBe(ROW_HEADER_W_MIN)
  })
})
