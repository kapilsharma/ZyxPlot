import { browser, expect } from '@wdio/globals'
import { PROJECT, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const BOARD_FILE = `${PROJECT}/boards/dracula/board.json`
const SHOTS = process.env.E2E_SHOTS

/** Right-click the board tab and pick menu items in turn (the second from the menu the first opens). */
async function tabMenu(...items: string[]): Promise<void> {
  await browser.execute(() => {
    const tab = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-tab.active')!
    const r = tab.getBoundingClientRect()
    tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }))
  })
  for (const item of items) {
    await browser.waitUntil(
      () =>
        browser.execute((title) => {
          const entry = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((e) => e.querySelector('.menu-item-title')?.textContent?.trim() === title)
          entry?.click()
          return !!entry
        }, item),
      { timeoutMsg: `no menu item "${item}"` }
    )
  }
}

const tabText = (): Promise<string> => browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-tab.active')?.innerText ?? '')

/** A board's % complete (#63): set by hand from the tab menu, shown on the tab, saved in board.json. */
describe('Board % complete', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('sets it from the tab menu, shows it on the tab and saves it', async function () {
    expect(await tabText()).not.toContain('%')
    await tabMenu('% complete…', '40%')
    await browser.waitUntil(async () => JSON.parse((await readVaultFile(BOARD_FILE)) ?? '{}').progress === 40, { timeoutMsg: 'progress was not saved' })
    await browser.waitUntil(async () => (await tabText()).includes('40%'), { timeoutMsg: 'the tab does not show it' })
    const bar = await browser.execute(() => {
      const tab = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-tab.active')!
      return { cls: tab.className, width: getComputedStyle(tab, '::after').width, tabWidth: tab.getBoundingClientRect().width }
    })
    expect(bar.cls).toContain('has-progress')
    // 40% of the tab's inner width (its border is outside the bar).
    expect(Math.abs(parseFloat(bar.width) - bar.tabWidth * 0.4)).toBeLessThan(2)
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/board-progress.png`)
  })

  it('clears it', async function () {
    await tabMenu('% complete…', 'Not tracked')
    await browser.waitUntil(async () => !((await readVaultFile(BOARD_FILE)) ?? 'progress').includes('progress'), { timeoutMsg: 'progress stayed in board.json' })
    await browser.waitUntil(async () => !(await tabText()).includes('%'), { timeoutMsg: 'the tab still shows it' })
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
