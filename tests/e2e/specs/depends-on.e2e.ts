import { browser, expect } from '@wdio/globals'
import { PROJECT, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const BOARD = `${PROJECT}/boards/dracula`
const WOMEN = `${BOARD}/notes/three-women-in-the-disused-room.md`
const SHOTS = process.env.E2E_SHOTS

/** Add frontmatter lines after a character's `colour:`. */
async function addLines(path: string, lines: string): Promise<void> {
  await browser.executeObsidian(
    async ({ app }, p, extra) => {
      const text = await app.vault.adapter.read(p)
      await app.vault.adapter.write(p, text.replace(/^(colour: .*)$/m, `$1\n${extra}`))
    },
    path,
    lines
  )
}

/** Click a menu item by its title, once the menu is open. */
async function menuItem(title: string): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute((t) => {
        const e = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((x) => x.querySelector('.menu-item-title')?.textContent?.trim() === t)
        e?.click()
        return !!e
      }, title),
    { timeoutMsg: `no menu item "${title}"` }
  )
}

/** Open Depends on… on the three women's bar, tick (or untick) bars by title, and save. */
async function dependsOn(...titles: string[]): Promise<void> {
  await browser.execute(() => {
    const bar = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card.band-card')].find((b) => b.innerText.startsWith('Three'))!
    const r = bar.getBoundingClientRect()
    bar.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }))
  })
  await menuItem('Depends on…')
  await browser.waitUntil(() => browser.execute(() => !!document.querySelector('.modal.zyx-depends-form .zyx-depends-option')), { timeoutMsg: 'no Depends on form' })
  await browser.execute((ts) => {
    for (const t of ts) {
      const row = [...document.querySelectorAll<HTMLElement>('.modal.zyx-depends-form .zyx-depends-option')].find((o) => o.querySelector('.setting-item-name')?.textContent === t)!
      row.querySelector<HTMLElement>('.checkbox-container')!.click()
    }
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal.zyx-depends-form button')].find((b) => b.textContent === 'Save')!.click()
  }, titles)
}

const lines = (): Promise<{ late: boolean; from: string; to: string }[]> =>
  browser.execute(() =>
    [...document.querySelectorAll<SVGPathElement>('.workspace-leaf.mod-active svg.zyx-depends path.zyx-dep-line')].map((p) => ({
      late: p.classList.contains('late'),
      from: p.dataset.from ?? '',
      to: p.dataset.to ?? ''
    }))
  )

/** Depends-on lines between the bars of the timeline band (#75). */
describe('Depends-on lines', function () {
  before(async function () {
    await freshStart()
    await addLines(`${PROJECT}/characters/the-three-women.md`, 'rowKind: plot\ncalendarRow: true')
    await addLines(`${PROJECT}/characters/count-dracula.md`, 'rowKind: plot\ncalendarRow: true')
    await openBoard()
  })

  it('links a bar to an earlier one from Depends on…, saved as a link in its note', async function () {
    await browser.waitUntil(async () => (await browser.$$('.workspace-leaf.mod-active .board-card.band-card')).length > 2, { timeoutMsg: 'no bars' })
    await dependsOn('Sends his own coach')
    await browser.waitUntil(async () => /dependsOn:\s*\n\s*- "?\[\[[^\]]*sends-his-own-coach\|Sends his own coach\]\]"?/.test((await readVaultFile(WOMEN)) ?? ''), {
      timeoutMsg: 'dependsOn was not saved in the note'
    })
    await browser.waitUntil(async () => (await lines()).length === 1, { timeoutMsg: 'no line drawn' })
    expect((await lines())[0].late).toBe(false)
  })

  it('draws a line red when the bar starts before the one it depends on ends', async function () {
    await dependsOn('Sends his own coach', 'Gorged, in a box of earth')
    await browser.waitUntil(async () => (await lines()).length === 1 && (await lines())[0].late, { timeoutMsg: 'no late line' })
    expect(await readVaultFile(WOMEN)).toContain('gorged-in-a-box-of-earth')
    expect(await readVaultFile(WOMEN)).not.toContain('sends-his-own-coach')
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/depends-on.png`)
  })

  it('hides the lines from the show/hide menu, and shows them again', async function () {
    await browser.execute(() => [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .board-toolbar button')].find((b) => b.title.startsWith('Show or hide rows'))!.click())
    await menuItem('Depends-on lines')
    await browser.waitUntil(async () => (await lines()).length === 0, { timeoutMsg: 'the lines stayed' })
    await browser.execute(() => [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .board-toolbar button')].find((b) => b.title.startsWith('Show or hide rows'))!.click())
    await menuItem('Depends-on lines')
    await browser.waitUntil(async () => (await lines()).length === 1, { timeoutMsg: 'the lines did not come back' })
  })

  it('turns the lines sideways on a swapped board', async function () {
    await browser.execute(() => [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .board-toolbar button')].find((b) => b.title.startsWith('Swap rows and columns'))!.click())
    await browser.waitUntil(async () => (await browser.$('.workspace-leaf.mod-active .board-grid.swapped').isExisting()) && (await lines()).length === 1, { timeoutMsg: 'no line when swapped' })
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/depends-on-swapped.png`)
    await browser.execute(() => [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .board-toolbar button')].find((b) => b.title.startsWith('Show characters as rows again'))!.click())
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
