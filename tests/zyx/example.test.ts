import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadSnapshot } from '@main/projectService'
import { MANUSCRIPT_ROW_ID, SCHEMA_VERSION } from '@shared/types'
import { EXAMPLE_FILES, EXAMPLE_NAME, exampleFiles, exampleRoot, writeExample } from '../../src/plugin/example/example'

// #80: the built-in example project, bundled into main.js and written into the vault.

let dir = ''
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

async function written(): Promise<string> {
  dir = mkdtempSync(join(tmpdir(), 'zyx-example-'))
  const root = join(dir, EXAMPLE_NAME).replace(/\\/g, '/')
  await writeExample(root, '2027-01-02')
  return root
}

describe('the bundled example (#80)', () => {
  it('is the Zyx Stories project, text only and small', () => {
    expect(EXAMPLE_NAME).toBe('Zyx Stories')
    const paths = Object.keys(EXAMPLE_FILES)
    expect(paths).toContain('project.json')
    for (const path of paths) expect(path).toMatch(/\.(md|json)$/)
    expect(paths.some((p) => p.split('/').includes('assets'))).toBe(false)
    // No pictures linked from the notes either.
    for (const text of Object.values(EXAMPLE_FILES)) expect(text).not.toMatch(/!\[\[|!\[[^\]]*\]\(/)
    const bytes = Object.values(EXAMPLE_FILES).reduce((n, t) => n + Buffer.byteLength(t), 0)
    expect(bytes).toBeLessThan(40 * 1024)
  })

  it('has LF line endings and no lastOpened, as example:sync leaves it', () => {
    for (const text of Object.values(EXAMPLE_FILES)) expect(text).not.toContain('\r')
    expect(JSON.parse(EXAMPLE_FILES['project.json'])).not.toHaveProperty('lastOpened')
  })

  it('dates the copy today', () => {
    const project = JSON.parse(exampleFiles('2027-01-02')['project.json'])
    expect(project.created).toBe('2027-01-02')
    expect(project.lastOpened).toBe('2027-01-02')
  })

  it('loads with the real loader, in the current format, with no problems', async () => {
    const snap = await loadSnapshot(await written())
    expect(snap.project.schemaVersion).toBe(SCHEMA_VERSION)
    expect(snap.boards.map((b) => b.board.id).sort()).toEqual(['main', 'thettana'])
    for (const b of snap.boards) expect(b.problems).toEqual([])
  })

  it('has every card on a known row and column, with its note', async () => {
    const snap = await loadSnapshot(await written())
    const rows = new Set(snap.characters.map((c) => c.id))
    for (const b of snap.boards) {
      const columns = new Set(b.timeline.map((t) => t.id))
      const notes = new Set(b.notes.map((n) => n.uid))
      expect(b.board.cards.length).toBeGreaterThan(0)
      for (const card of b.board.cards) {
        const where = `${b.board.id}/${card.id}`
        if (card.rowId !== MANUSCRIPT_ROW_ID) expect(rows.has(card.rowId), `${where}: row ${card.rowId}`).toBe(true)
        expect(columns.has(card.colStart), `${where}: column ${card.colStart}`).toBe(true)
        expect(columns.has(card.colEnd), `${where}: column ${card.colEnd}`).toBe(true)
        expect(notes.has(card.noteUid), `${where}: note ${card.noteUid}`).toBe(true)
      }
    }
  })

  it('never writes over a folder that is there', async () => {
    const root = await written()
    await expect(writeExample(root, '2027-01-02')).rejects.toThrow(/already exists/)
    expect(JSON.parse(readFileSync(join(root, 'project.json'), 'utf8')).created).toBe('2027-01-02')
  })
})

describe('exampleRoot (#80)', () => {
  it('uses "Zyx Stories", then "(2)", "(3)"… when the folder or its link file is taken', () => {
    expect(exampleRoot('', () => false)).toBe('Zyx Stories')
    expect(exampleRoot('Plots', () => false)).toBe('Plots/Zyx Stories')
    const taken = new Set(['Plots/Zyx Stories', 'Plots/Zyx Stories (2)'])
    expect(exampleRoot('Plots', (r) => taken.has(r))).toBe('Plots/Zyx Stories (3)')
  })
})
