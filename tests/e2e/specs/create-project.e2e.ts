import { browser, expect } from '@wdio/globals'
import { clickButton, command, freshStart, readVaultFile, zyxErrors } from '../helpers'

/** A new project made in Obsidian gets StoryLine's folder layout and opens on its board. */
describe('Create project', function () {
  before(async function () {
    await freshStart()
  })

  it('creates the project from the folder menu prompt', async function () {
    // Same path as right-click a folder → "New Zyx Plot project here…".
    await browser.executeObsidian(({ app, plugins }) => {
      ;(plugins.zyxPlot as unknown as { promptCreate(f: unknown): void }).promptCreate(app.vault.getRoot())
    })
    const input = browser.$('.modal-container input[type="text"]')
    await input.waitForDisplayed()
    await input.setValue('New Story')
    await browser.keys('Enter')

    await browser.waitUntil(async () => (await readVaultFile('New Story/project.json')) !== null, {
      timeoutMsg: 'project.json was not written'
    })
    const project = JSON.parse((await readVaultFile('New Story/project.json'))!)
    expect(project.schemaVersion).toBe(5)
    // No structure chosen: none, and nothing written for it (#143).
    expect(project).not.toHaveProperty('defaultStructure')
  })

  it('opens the new project on its board', async function () {
    await browser.waitUntil(
      async () => (await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root ?? null)) === 'New Story',
      { timeoutMsg: 'the new project did not open' }
    )
    await expect(browser.$('.workspace-leaf.mod-active .zyx-plot')).toExist()
  })

  it('starts a project with a story structure: its board shows it, and it is the project’s default (#143)', async function () {
    await browser.executeObsidian(({ app, plugins }) => {
      ;(plugins.zyxPlot as unknown as { promptCreate(f: unknown): void }).promptCreate(app.vault.getRoot())
    })
    const input = browser.$('.modal-container input[type="text"]')
    await input.waitForDisplayed()
    await input.setValue('Cat Story')
    await browser.$('.modal-container .zyx-prompt-choice').selectByAttribute('value', 'save-the-cat')
    await clickButton('Create')

    await browser.waitUntil(async () => (await readVaultFile('Cat Story/project.json')) !== null, { timeoutMsg: 'project.json was not written' })
    await browser.waitUntil(async () => JSON.parse((await readVaultFile('Cat Story/project.json'))!).defaultStructure === 'save-the-cat', {
      timeoutMsg: 'no default structure'
    })
    const board = JSON.parse((await readVaultFile('Cat Story/boards/main/board.json'))!) as { structure?: string; structures?: { beats: { colStart?: string }[] }[] }
    expect(board.structure).toBe('save-the-cat')
    // No columns yet, so every beat waits for Spread beats.
    expect(board.structures![0].beats.every((b) => b.colStart === undefined)).toBe(true)
  })

  it('the command asks for a folder when the vault has some, and only then (#207)', async function () {
    await command('create-project')
    await browser.$('.prompt input').waitForDisplayed()
    expect(await browser.$('.prompt input').getAttribute('placeholder')).toBe('Choose a folder for the project…')
    await browser.keys('Escape')
    await browser.$('.prompt').waitForExist({ reverse: true })

    await browser.executeObsidian(async ({ app }) => {
      for (const folder of app.vault.getAllFolders(false)) if (folder.parent?.isRoot()) await app.vault.delete(folder, true)
    })
    await command('create-project')
    const input = browser.$('.modal-container input[type="text"]')
    await input.waitForDisplayed()
    await expect(browser.$('.prompt')).not.toExist()
    await input.setValue('First Story')
    await browser.keys('Enter')
    await browser.waitUntil(async () => (await readVaultFile('First Story/project.json')) !== null, { timeoutMsg: 'the project was not made at the top of the vault' })
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
