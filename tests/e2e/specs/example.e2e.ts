import { browser, expect } from '@wdio/globals'
import { command, freshStart, readVaultFile, zyxErrors } from '../helpers'

/** Board tabs showing no project: welcome tabs (#80). */
const welcomeTabs = (): Promise<number> =>
  browser.executeObsidian(({ app }) => app.workspace.getLeavesOfType('zyx-plot-board').filter((l) => (l.view as unknown as { root?: string | null }).root === null).length)

const opened = (): Promise<string | null> => browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root ?? null)

/** The built-in example project (#80): one command writes it into the vault and opens it. */
describe('Example project', function () {
  before(async function () {
    await freshStart()
  })

  it('the command asks for a folder, writes the example there and opens it', async function () {
    await command('create-example-project')
    await browser.$('.prompt input').waitForDisplayed()
    // The vault root is listed as "/".
    await browser.waitUntil(
      () =>
        browser.execute(() => {
          const root = [...document.querySelectorAll<HTMLElement>('.prompt .suggestion-item')].find((e) => e.textContent?.trim() === '/')
          root?.click()
          return !!root
        }),
      { timeoutMsg: 'the folder picker does not list the vault root' }
    )

    await browser.waitUntil(async () => (await opened()) === 'Zyx Stories', { timeoutMsg: 'the example did not open' })
    const project = JSON.parse((await readVaultFile('Zyx Stories/project.json'))!)
    expect(project.schemaVersion).toBe(5)
    expect(project.created).toBe(new Date().toISOString().slice(0, 10))
    expect(await readVaultFile('Zyx Stories.zyxp')).not.toBeNull()
    await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
  })

  it('never writes over it: a second copy is "Zyx Stories (2)"', async function () {
    const root = await browser.executeObsidian(({ plugins }) =>
      (plugins.zyxPlot as unknown as { createExample(parent: string): Promise<string | null> }).createExample('')
    )
    expect(root).toBe('Zyx Stories (2)')
    expect(await readVaultFile('Zyx Stories (2).zyxp')).not.toBeNull()
    await browser.waitUntil(async () => (await opened()) === 'Zyx Stories (2)', { timeoutMsg: 'the second copy did not open' })
  })

  it('the project picker offers it as its last entry', async function () {
    // Two projects in the vault now (Dracula, Zyx Stories…), so Open project asks which.
    await command('open-project')
    await browser.$('.prompt input').waitForDisplayed()
    const items = await browser.execute(() => [...document.querySelectorAll<HTMLElement>('.prompt .suggestion-item')].map((e) => e.textContent?.trim() ?? ''))
    expect(items[items.length - 1]).toBe('Try the example project…')
    await browser.keys('Escape')
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})

/** With no project in the vault, Open project shows a welcome tab instead of a notice (#80). */
describe('Welcome tab', function () {
  before(async function () {
    await freshStart()
    // An empty vault: take the test project away.
    await browser.executeObsidian(async ({ app }) => {
      const folder = app.vault.getFolderByPath('Dracula')
      if (folder) await app.vault.delete(folder, true)
      const link = app.vault.getFileByPath('Dracula.zyxp')
      if (link) await app.vault.delete(link)
    })
  })

  it('opens with Create project… and Try the example project', async function () {
    await command('open-project')
    const tab = browser.$('.workspace-leaf.mod-active .zyx-no-project')
    await tab.waitForExist()
    expect(await tab.getText()).toContain('Welcome to Zyx Plot')
    const buttons = await browser.execute(() =>
      [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .zyx-no-project button')].map((b) => b.textContent)
    )
    expect(buttons).toEqual(['Create project…', 'Try the example project'])
  })

  it('a second Open project reuses the welcome tab', async function () {
    await command('open-project')
    expect(await welcomeTabs()).toBe(1)
  })

  it('Try the example project writes it and opens it in the same tab, without asking for a folder (#199)', async function () {
    // Nothing but the root to choose from.
    expect(await browser.executeObsidian(({ app }) => app.vault.getAllFolders(false).length)).toBe(0)
    // Pressed twice, as on a phone when nothing seems to happen: still one copy.
    const now = await browser.execute(() => {
      const button = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .zyx-no-project button.mod-cta')!
      button.click()
      button.click()
      return { asked: !!document.querySelector('.prompt'), notices: [...document.querySelectorAll('.notice')].map((n) => n.textContent ?? '').filter((t) => t.startsWith('Creating')) }
    })
    expect(now).toEqual({ asked: false, notices: ['Creating the example project "Zyx Stories"…'] })
    await browser.waitUntil(async () => (await opened()) === 'Zyx Stories', { timeoutMsg: 'the example did not open' })
    await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
    // The welcome tab became the example's board.
    expect(await welcomeTabs()).toBe(0)
    await browser.waitUntil(
      () =>
        browser.execute(() => {
          const notices = [...document.querySelectorAll('.notice')].map((n) => n.textContent ?? '')
          return notices.includes('Created the example project "Zyx Stories".') && !notices.some((t) => t.startsWith('Creating'))
        }),
      { timeoutMsg: 'the progress message did not give way to "Created…"' }
    )
    expect(await readVaultFile('Zyx Stories (2)/project.json')).toBeNull()
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
