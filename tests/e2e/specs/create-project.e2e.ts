import { browser, expect } from '@wdio/globals'
import { freshStart, readVaultFile, zyxErrors } from '../helpers'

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
    expect(project.schemaVersion).toBe(4)
  })

  it('opens the new project on its board', async function () {
    await browser.waitUntil(
      async () => (await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root ?? null)) === 'New Story',
      { timeoutMsg: 'the new project did not open' }
    )
    await expect(browser.$('.workspace-leaf.mod-active .zyx-plot')).toExist()
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
