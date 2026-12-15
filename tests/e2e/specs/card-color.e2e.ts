import { browser, expect } from '@wdio/globals'
import { PROJECT, command, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const CARD = 'Leaves the West behind'
const NOTE = `${PROJECT}/boards/dracula/notes/leaves-the-west-behind.md`
const SHOTS = process.env.E2E_SHOTS

/**
 * Right-click the test card and pick menu items in turn (the second from the
 * menu the first opens). Done inside the page: the board redraws often.
 */
async function cardMenu(...items: string[]): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute((t) => {
        const card = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card')].find((c) => c.innerText.includes(t))
        if (!card) return false
        const r = card.getBoundingClientRect()
        card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }))
        return true
      }, CARD),
    { timeoutMsg: `no card "${CARD}"` }
  )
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

/** The test card's classes and computed colours. */
const look = (): Promise<{ classes: string; background: string; color: string } | null> =>
  browser.execute((t) => {
    const card = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card')].find((c) => c.innerText.includes(t))
    if (!card) return null
    const s = getComputedStyle(card)
    return { classes: card.className, background: s.backgroundColor, color: s.color }
  }, CARD)

/** A card's own background colour (#38): the note property `color:`. */
describe('Card colour', function () {
  let plain: { background: string; color: string }

  before(async function () {
    await freshStart()
    await openBoard()
    const l = (await look())!
    plain = { background: l.background, color: l.color }
  })

  it('sets a named colour from the card menu, as a note property', async function () {
    await cardMenu('Colour…', 'Blue')
    await browser.waitUntil(async () => (await readVaultFile(NOTE))?.includes('color: blue') ?? false, { timeoutMsg: 'color: blue was not saved' })
    await browser.waitUntil(async () => (await look())?.classes.includes('zyx-color-blue') ?? false, { timeoutMsg: 'the card did not turn blue' })
    const l = (await look())!
    // A tint: a different background, the theme's normal text.
    expect(l.background).not.toBe(plain.background)
    expect(l.color).toBe(plain.color)
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/card-color.png`)
  })

  it('sets any colour typed in, with text that reads on it', async function () {
    await cardMenu('Colour…', 'Custom colour…')
    const input = browser.$('.modal-container input[type="text"]')
    await input.waitForDisplayed()
    await input.setValue('1A237E')
    await browser.keys('Enter')
    await browser.waitUntil(async () => /color: ['"]#1a237e['"]/.test((await readVaultFile(NOTE)) ?? ''), { timeoutMsg: 'the hex colour was not saved' })
    await browser.waitUntil(async () => (await look())?.background === 'rgb(26, 35, 126)', { timeoutMsg: 'the card did not take the hex colour' })
    expect((await look())!.color).toBe('rgb(245, 245, 245)')
  })

  it('follows a colour set in Obsidian’s Properties', async function () {
    // A change within 2.5 s of Zyx Plot's own save of a file is taken as that
    // save's echo and skipped (main.ts, OWN_WRITE_MS). Wait it out, as a person would.
    await browser.pause(3000)
    await browser.executeObsidian(async ({ app }, path) => {
      await app.fileManager.processFrontMatter(app.vault.getFileByPath(path)!, (fm: Record<string, unknown>) => {
        fm.color = 'pink'
      })
    }, NOTE)
    await browser.waitUntil(async () => (await look())?.classes.includes('zyx-color-pink') ?? false, { timeoutMsg: 'the card did not follow the property' })
  })

  it('keeps the colour on a swapped board', async function () {
    await command('swap-rows-columns')
    await browser.$('.workspace-leaf.mod-active .board-grid.swapped').waitForExist()
    expect((await look())!.classes).toContain('zyx-color-pink')
    await command('swap-rows-columns')
    await browser.$('.workspace-leaf.mod-active .board-grid.swapped').waitForExist({ reverse: true })
  })

  it('clears it with No colour, leaving no property behind', async function () {
    await cardMenu('Colour…', 'No colour')
    await browser.waitUntil(async () => !((await readVaultFile(NOTE)) ?? '').includes('color:'), { timeoutMsg: 'color: was not removed' })
    await browser.waitUntil(async () => (await look())?.background === plain.background, { timeoutMsg: 'the card kept its colour' })
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
