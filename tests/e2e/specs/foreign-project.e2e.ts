import { browser, expect } from '@wdio/globals'
import { PROJECT, command, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const NX = '{ "name": "web", "projectType": "application", "targets": {} }'

/** Zyx Plot's items in the right-click menu of a folder of the vault. */
const folderMenu = (path: string): Promise<string[]> =>
  browser.executeObsidian(({ app, obsidian }, p) => {
    const menu = new obsidian.Menu()
    app.workspace.trigger('file-menu', menu, app.vault.getFolderByPath(p)!, 'file-explorer-context-menu')
    return (menu as unknown as { items: Array<{ titleEl?: HTMLElement }> }).items.map((i) => i.titleEl?.textContent ?? '').filter((t) => t.includes('Zyx Plot'))
  }, path)

/** A `project.json` of another program (#129) is left alone. */
describe('Another program’s project.json', function () {
  before(async function () {
    await freshStart()
    await browser.executeObsidian(async ({ app }, text) => {
      await app.vault.createFolder('Web app/notes')
      await app.vault.create('Web app/notes/mine.md', 'Mine.')
      await app.vault.create('Web app/project.json', text)
    }, NX)
  })

  it('offers a new project in its folder, not to open it', async function () {
    await browser.waitUntil(async () => (await folderMenu('Web app')).join() === 'New Zyx Plot project here…', { timeoutMsg: 'the folder still counts as a project' })
    expect(await folderMenu(PROJECT)).toContain('Open as Zyx Plot project')
  })

  it('is not listed: the only project opens straight away', async function () {
    await openBoard()
    expect(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root ?? null)).toBe(PROJECT)
    expect(await browser.$('.prompt').isExisting()).toBe(false)
    await command('open-project')
  })

  it('is refused when opened anyway, and nothing changes', async function () {
    await browser.executeObsidian(({ plugins }) => (plugins.zyxPlot as unknown as { open(root: string): Promise<void> }).open('Web app'))
    expect(await browser.$('.modal-container').isExisting()).toBe(false)
    expect(await readVaultFile('Web app/project.json')).toBe(NX)
    expect(await readVaultFile('Web app/notes/mine.md')).toBe('Mine.')
    expect(await browser.executeObsidian(({ app }) => app.vault.adapter.exists('Web app/boards'))).toBe(false)
  })

  it('logged only the refusal', async function () {
    const errors = await zyxErrors()
    expect(errors.length).toBe(1)
    expect(errors[0]).toContain('Could not open "Web app"')
  })
})
