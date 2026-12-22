import { browser, expect } from '@wdio/globals'
import { ACTIVE, clickButton, clickText, command, freshStart, readVaultFile, zyxErrors } from '../helpers'

const SHOTS = process.env.E2E_SHOTS

const fm = (o: Record<string, string>): string => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n`
const char = (id: string, name: string, extra: Record<string, string> = {}): string => fm({ id, type: 'character', name, colour: "'#333333'", ...extra })

/**
 * A project saved by Zyx Plot 1.x (schema 4): characters in each board. Both
 * boards have a `mina`, so the upgrade renames one and says so.
 */
const OLD: Record<string, string> = {
  'Old Saga/project.json': JSON.stringify({ schemaVersion: 4, name: 'Old Saga', timelineLabel: 'Chapter', boards: ['book1', 'book2'], families: {} }),
  'Old Saga/boards/book1/board.json': JSON.stringify({ id: 'book1', name: 'Book 1', cards: [{ id: 'c1', noteUid: 'n_1', rowId: 'mina', colStart: 't1', colEnd: 't1' }], members: ['mina'] }),
  'Old Saga/boards/book1/characters/mina.md': char('mina', 'Mina Harker'),
  'Old Saga/boards/book1/timeline/t1.md': fm({ id: 't1', label: 'Chapter one', order: '1' }),
  'Old Saga/boards/book1/notes/meets-jonathan.md': fm({ uid: 'n_1', title: 'Meets Jonathan' }),
  'Old Saga/boards/book2/board.json': JSON.stringify({ id: 'book2', name: 'Book 2', cards: [], members: ['mina'] }),
  'Old Saga/boards/book2/characters/mina.md': char('mina', 'Mina Murray'),
  'Old Saga/boards/book2/timeline/t1.md': fm({ id: 't1', label: 'Chapter one', order: '1' })
}

/** A project saved by a newer Zyx Plot (schema 6, in today's layout). */
const NEWER: Record<string, string> = {
  'Future Saga/project.json': JSON.stringify({ schemaVersion: 6, name: 'Future Saga', timelineLabel: 'Chapter', boards: ['main'], families: {} }),
  'Future Saga/characters/aria.md': char('aria', 'Aria'),
  'Future Saga/boards/main/board.json': JSON.stringify({ id: 'main', name: 'Main', cards: [{ id: 'c1', noteUid: 'n_1', rowId: 'aria', colStart: 't1', colEnd: 't1' }], members: ['aria'] }),
  'Future Saga/boards/main/timeline/t1.md': fm({ id: 't1', label: 'Chapter one', order: '1' }),
  'Future Saga/boards/main/notes/a-future-scene.md': fm({ uid: 'n_1', title: 'A future scene' })
}

/** Write files through the vault, so Obsidian lists them straight away. */
async function writeFiles(files: Record<string, string>): Promise<void> {
  await browser.executeObsidian(async ({ app }, all) => {
    for (const [path, text] of Object.entries(all)) {
      const parts = path.split('/')
      for (let i = 1; i < parts.length; i++) {
        const dir = parts.slice(0, i).join('/')
        if (!app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir)
      }
      await app.vault.create(path, text)
    }
  }, files)
}

/** The project picker's entries, as shown. */
const pickerItems = (): Promise<string[]> => browser.execute(() => [...document.querySelectorAll('.prompt .suggestion-item')].map((e) => e.textContent?.trim() ?? ''))

/** Open project → pick `name` in the picker. */
async function pick(name: string): Promise<void> {
  await command('open-project')
  await browser.waitUntil(async () => (await pickerItems()).includes(name), { timeoutMsg: `"${name}" is not in the picker` })
  await clickText('.prompt .suggestion-item', name)
}

const openRoot = (): Promise<string | null> => browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root ?? null)
const dialogClosed = (): Promise<unknown> => browser.$('.modal-container').waitForExist({ reverse: true })

/** Several projects in a vault, and projects from older and newer versions (#118). */
describe('Projects', function () {
  before(async function () {
    await freshStart()
    await writeFiles({ ...OLD, ...NEWER })
  })

  it('asks which project to open when the vault has several, and opens the one picked', async function () {
    await command('open-project')
    await browser.waitUntil(async () => (await pickerItems()).length === 4, { timeoutMsg: 'the picker does not list every project' })
    expect(await pickerItems()).toEqual(['Dracula', 'Future Saga', 'Old Saga', 'Try the example project…'])
    await clickText('.prompt .suggestion-item', 'Dracula')
    await browser.$(`${ACTIVE} .board-card`).waitForExist()
    expect(await openRoot()).toBe('Dracula')
  })

  it('opens a project saved by a newer version read-only, and writes nothing to it', async function () {
    const before = await readVaultFile('Future Saga/project.json')
    await pick('Future Saga')
    await browser.waitUntil(async () => (await openRoot()) === 'Future Saga', { timeoutMsg: 'the project did not open' })
    const banner = browser.$(`${ACTIVE} .zyx-banner`)
    await banner.waitForDisplayed()
    expect(await banner.getText()).toContain('Read-only: this project was saved by a newer version')
    await browser.$(`${ACTIVE} .board-card`).waitForExist()
    expect(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.readOnly)).toBe(true)
    // Opening it stamps nothing, not even when it was last opened.
    expect(await readVaultFile('Future Saga/project.json')).toBe(before)
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/read-only.png`)
  })

  it('asks before upgrading an older project, and Not now leaves it as it was', async function () {
    const before = await readVaultFile('Old Saga/project.json')
    await pick('Old Saga')
    await browser.$('.modal-container').waitForDisplayed()
    expect(await browser.$('.modal-container').getText()).toContain('Upgrade this project?')
    await clickButton('Not now')
    await dialogClosed()
    expect(await openRoot()).toBe('Future Saga')
    expect(await readVaultFile('Old Saga/project.json')).toBe(before)
    expect(await readVaultFile('Old Saga/characters/mina.md')).toBeNull()
  })

  it('upgrades it when asked: a backup first, the characters moved to the project, the clash renamed and listed', async function () {
    await pick('Old Saga')
    await browser.$('.modal-container').waitForDisplayed()
    await clickButton('Upgrade')
    // Two boards both had a "mina": the report lists the rename.
    await browser.waitUntil(async () => (await browser.$('.modal-container').getText().catch(() => '')).includes('Project upgraded'), { timeoutMsg: 'no upgrade report' })
    expect(await browser.$('.modal-container').getText()).toContain('is now mina-2')
    await browser.keys('Escape')
    await dialogClosed()
    await browser.waitUntil(async () => (await openRoot()) === 'Old Saga', { timeoutMsg: 'the project did not open after the upgrade' })
    expect(JSON.parse((await readVaultFile('Old Saga/project.json'))!).schemaVersion).toBe(5)
    expect(await readVaultFile('Old Saga/characters/mina.md')).toContain('Mina Harker')
    expect(await readVaultFile('Old Saga/characters/mina-2.md')).toContain('Mina Murray')
    expect(await readVaultFile('Old Saga/.zn-story-line-backup-v4/project.json')).toContain('"schemaVersion":4')
    await browser.$(`${ACTIVE} .board-card`).waitForExist()
    expect(await browser.$(`${ACTIVE} .board-card`).getText()).toContain('Meets Jonathan')
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
