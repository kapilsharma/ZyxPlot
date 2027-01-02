import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadSnapshot } from '@main/projectService'
import { disposeIpc, registerIpc } from '@main/ipc'
import { familiesIn } from '@shared/families'
import { ProjectStore } from '../../src/plugin/store'
import { MANUSCRIPT_ROW_ID, SCHEMA_VERSION } from '@shared/types'
import { lifeLabel } from '../../src/core/treeTimeline'
import { EXAMPLE_FILES, EXAMPLE_NAME, exampleFiles, exampleRoot, writeExample } from '../../src/plugin/example/example'

// #80: the built-in example project, bundled into main.js and written into the vault.

beforeAll(() => registerIpc())
afterAll(() => disposeIpc())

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

  it('keeps its families as written (#108): Olwen Drask is not of a "Drask" family', async () => {
    // The public vault runs 2.3.0, which drops familiesFromNames when it saves project.json,
    // so it was set by hand in examples/zyx-stories/. A sync from a 2.3.0 vault loses it: this catches that.
    const project = JSON.parse(EXAMPLE_FILES['project.json'])
    expect(project.familiesFromNames).toBe(true)
    expect(Object.keys(project.families)).toEqual(['Seer'])
    const root = await written()
    const store = new ProjectStore(root, false)
    await store.open()
    const olwen = store.snapshot!.characters.find((c) => c.name === 'Olwen Drask')
    expect(olwen).toBeDefined()
    expect(olwen!.family).toBeUndefined()
    expect(familiesIn(store.snapshot!.characters)).toEqual(['Seer'])
    store.dispose()
    // Opening wrote nothing of #108 into the characters.
    expect(readFileSync(join(root, 'characters', 'olwen-drask.md'), 'utf8')).not.toMatch(/^family:/m)
  })

  it('has Senkor born in 7929 VC, not AD 7929 (#186)', async () => {
    const store = new ProjectStore(await written(), false)
    await store.open()
    await store.loadCalendars()
    const senkor = store.snapshot!.characters.find((c) => c.id === 'senkor')!
    expect(lifeLabel(senkor.birthday, senkor.died, store.calendars)).toBe('b. 7929 VC')
    store.dispose()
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
