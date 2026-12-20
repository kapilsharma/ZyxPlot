import { browser, expect } from '@wdio/globals'
import { command, freshStart, openBoard, zyxErrors } from '../helpers'

const SHOTS = process.env.E2E_SHOTS
const TUTORIAL = 'https://github.com/kapilsharma/ZyxPlot/blob/main/docs/tutorial/HOME.md'

/** Catch window.open instead of opening a browser; read what it was given with {@link opened}. */
async function catchOpen(): Promise<void> {
  await browser.execute(() => {
    const w = window as unknown as { __opened?: string[]; __realOpen?: typeof window.open }
    w.__opened = []
    w.__realOpen ??= window.open
    window.open = ((url?: string | URL) => {
      w.__opened!.push(String(url))
      return null
    }) as typeof window.open
  })
}

const opened = (): Promise<string[]> => browser.execute(() => (window as unknown as { __opened?: string[] }).__opened ?? [])

async function releaseOpen(): Promise<void> {
  await browser.execute(() => {
    const w = window as unknown as { __realOpen?: typeof window.open }
    if (w.__realOpen) window.open = w.__realOpen
  })
}

/** Help (#112): the ? button, the welcome tab's link, the command and the settings rows. */
describe('Help', function () {
  before(async function () {
    await freshStart()
    await catchOpen()
    await openBoard()
  })

  after(async function () {
    await releaseOpen()
  })

  it('is the last button of the board toolbar: a ? in a circle, "Help"', async function () {
    const last = await browser.execute(() => {
      const b = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-toolbar > *')].pop()!
      return { help: b.classList.contains('zyx-help'), title: b.getAttribute('title'), icon: !!b.querySelector('svg.svg-icon.lucide-circle-help, svg.svg-icon.lucide-help-circle'), width: b.getBoundingClientRect().width }
    })
    expect(last).toMatchObject({ help: true, title: 'Help', icon: true })
    expect(last.width).toBeGreaterThan(16)
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/help-button.png`)
  })

  it('shows a menu, and its Tutorial opens the tutorial in the browser', async function () {
    await browser.$('.workspace-leaf.mod-active .board-toolbar .zyx-help').click()
    await browser.$('.menu').waitForExist()
    const titles = await browser.execute(() => [...document.querySelectorAll('.menu .menu-item-title')].map((e) => e.textContent?.trim() ?? ''))
    expect(titles).toEqual(['Tutorial', 'README', 'Report a problem or ask for a feature'])
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/help-menu.png`)
    await browser.execute(() => [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((e) => e.textContent?.trim() === 'Tutorial')!.click())
    await browser.waitUntil(async () => (await opened()).length === 1, { timeoutMsg: 'nothing was opened' })
    expect(await opened()).toEqual([TUTORIAL])
  })

  it('is on the calendar view’s toolbar too', async function () {
    await browser.execute(() => [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .board-toolbar button')].find((b) => b.title.startsWith('Calendar view'))!.click())
    await browser.$('.workspace-leaf.mod-active .zyx-cal').waitForDisplayed()
    const lastIsHelp = await browser.execute(() => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-toolbar > *')].pop()!.classList.contains('zyx-help'))
    expect(lastIsHelp).toBe(true)
    await browser.execute(() => [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .board-toolbar button')].find((b) => b.title === 'Back to the grid')!.click())
  })

  it('opens the tutorial from the command', async function () {
    await catchOpen()
    await command('open-tutorial')
    await browser.waitUntil(async () => (await opened()).length === 1, { timeoutMsg: 'nothing was opened' })
    expect(await opened()).toEqual([TUTORIAL])
  })

  it('opens the tutorial from the Tutorial row in the plugin’s settings', async function () {
    await catchOpen()
    // Through the API: the sandboxed Obsidian does not show the settings window to WebDriver.
    await browser.executeObsidian(({ app }) => {
      type Item = { name?: string; action?: (el: HTMLElement, i: number) => void; items?: Item[] }
      const tab = (app as unknown as { setting: { pluginTabs: { id: string; getSettingDefinitions(): Item[] }[] } }).setting.pluginTabs.find((t) => t.id === 'zyx-plot')!
      const all = tab.getSettingDefinitions().flatMap((g) => g.items ?? [g])
      all.find((i) => i.name === 'Tutorial')!.action!(document.createElement('div'), 0)
    })
    expect(await opened()).toEqual([TUTORIAL])
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})

describe('Help on the welcome tab', function () {
  before(async function () {
    await freshStart()
    await browser.executeObsidian(async ({ app }) => {
      const folder = app.vault.getFolderByPath('Dracula')
      if (folder) await app.vault.delete(folder, true)
    })
  })

  it('links to the tutorial, opened outside Obsidian', async function () {
    await command('open-project')
    const link = browser.$('.workspace-leaf.mod-active .zyx-no-project .zyx-no-project-help a')
    await link.waitForExist()
    expect(await link.getText()).toBe('tutorial')
    expect(await link.getAttribute('href')).toBe(TUTORIAL)
    expect(await link.getAttribute('target')).toBe('_blank')
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
