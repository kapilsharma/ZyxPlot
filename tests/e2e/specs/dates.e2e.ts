import { browser, expect } from '@wdio/globals'
import { PROJECT, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const CARD = 'Leaves the West behind'
const NOTE = `${PROJECT}/boards/dracula/notes/leaves-the-west-behind.md`
const CALENDARS = `${PROJECT}/calendars.json`

/** Right-click `selector` (first match whose text has `text`) and pick menu items in turn. */
async function menu(selector: string, text: string, ...items: string[]): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute(
        (sel, t) => {
          const target = [...document.querySelectorAll<HTMLElement>(`.workspace-leaf.mod-active ${sel}`)].find((c) => c.innerText.includes(t))
          if (!target) return false
          const r = target.getBoundingClientRect()
          target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }))
          return true
        },
        selector,
        text
      ),
    { timeoutMsg: `nothing "${text}" to right-click` }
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

/** The test card's text, or null. */
const cardText = (): Promise<string | null> =>
  browser.execute((t) => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card')].find((c) => c.innerText.includes(t))?.innerText ?? null, CARD)

/** Click a button in the open modal by its text. */
async function clickButton(text: string): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute((t) => {
        const button = [...document.querySelectorAll<HTMLButtonElement>('.modal-container button')].find((b) => b.textContent?.trim() === t)
        button?.click()
        return !!button
      }, text),
    { timeoutMsg: `no button "${text}"` }
  )
}

/** Dates on cards (#59): the Date form, the date line, and a date typed in another calendar. */
describe('Dates on cards', function () {
  before(async function () {
    await freshStart()
    // A project calendar to type in and show (#58), before the project opens.
    await browser.executeObsidian(
      async ({ app }, path) => app.vault.adapter.write(path, JSON.stringify({ calendars: [{ name: 'Visok', short: 'VC', start: '376640 BC', yearLength: 20 }] })),
      CALENDARS
    )
    await openBoard()
  })

  it('sets a date typed in another calendar, and saves it as a Gregorian year', async function () {
    await menu('.board-card', CARD, 'Set date…')
    const inputs = browser.$$('.modal-container .zyx-date-form input[type="text"]')
    await browser.waitUntil(async () => (await inputs.length) === 2, { timeoutMsg: 'no Date form' })
    await inputs[0].setValue('14583 VC')
    await inputs[1].setValue('84750 BC')
    const preview = browser.$('.modal-container .zyx-convert-result')
    await browser.waitUntil(async () => (await preview.getText()).includes('85,000 BC – 84,750 BC'), { timeoutMsg: 'no preview' })
    expect(await preview.getText()).toContain('14,583 – 14,595.5 VC')
    await clickButton('Save date')
    await browser.$('.modal-container').waitForExist({ reverse: true })
    await browser.waitUntil(async () => /date: 85000 BC\nend: 84750 BC/.test((await readVaultFile(NOTE)) ?? ''), { timeoutMsg: 'the dates were not saved as Gregorian years' })
  })

  it('refuses an end before the date', async function () {
    await menu('.board-card', CARD, 'Date…')
    const inputs = browser.$$('.modal-container .zyx-date-form input[type="text"]')
    await browser.waitUntil(async () => (await inputs.length) === 2, { timeoutMsg: 'no Date form' })
    await inputs[1].setValue('90000 BC')
    const preview = browser.$('.modal-container .zyx-convert-result')
    await browser.waitUntil(async () => (await preview.getText()).includes('The end is before the date.'), { timeoutMsg: 'no error' })
    expect(await browser.$('.modal-container button.mod-cta').getAttribute('disabled')).not.toBeNull()
    await clickButton('Cancel')
    await browser.$('.modal-container').waitForExist({ reverse: true })
  })

  it('shows the date under the title in the calendars chosen for the board', async function () {
    expect(await cardText()).not.toContain('14,583')
    await menu('.board-tab', 'Dracula', 'Dates on cards…', 'Visok')
    await browser.waitUntil(async () => (await cardText())?.includes('14,583 – 14,595.5 VC') ?? false, { timeoutMsg: 'no date line' })
    await menu('.board-tab', 'Dracula', 'Dates on cards…', 'No dates on cards')
    await browser.waitUntil(async () => !((await cardText())?.includes('14,583') ?? true), { timeoutMsg: 'the date line stayed' })
  })

  it('flags a date typed into Properties in another calendar, and converts it', async function () {
    // A change within 2.5 s of Zyx Plot's own save of a file is taken as that save coming back.
    await browser.pause(3000)
    await browser.executeObsidian(
      async ({ app }, path) => {
        const text = await app.vault.adapter.read(path)
        await app.vault.adapter.write(path, text.replace(/date: 85000 BC\nend: 84750 BC\n/, 'date: 14583 VC\n'))
      },
      NOTE
    )
    await browser.waitUntil(async () => (await cardText())?.includes('⚠') ?? false, { timeoutMsg: 'no warning on the card' })
    await menu('.board-card', CARD, 'Date…')
    await clickButton('Convert to Gregorian')
    await browser.$('.modal-container').waitForExist({ reverse: true })
    await browser.waitUntil(async () => /date: 85000 BC\n/.test((await readVaultFile(NOTE)) ?? ''), { timeoutMsg: 'not converted' })
    await browser.waitUntil(async () => !((await cardText())?.includes('⚠') ?? true), { timeoutMsg: 'the warning stayed' })
  })

  it('clears the dates', async function () {
    await menu('.board-card', CARD, 'Date…')
    await clickButton('Clear dates')
    await browser.$('.modal-container').waitForExist({ reverse: true })
    await browser.waitUntil(async () => !/^date:/m.test((await readVaultFile(NOTE)) ?? 'date:'), { timeoutMsg: 'the date stayed' })
  })

  // #93: a month or a day, in Gregorian.
  it('refuses a day the month does not have (#93)', async function () {
    await menu('.board-card', CARD, 'Set date…')
    const inputs = browser.$$('.modal-container .zyx-date-form input[type="text"]')
    await browser.waitUntil(async () => (await inputs.length) === 2, { timeoutMsg: 'no Date form' })
    await inputs[0].setValue('1893-02-30')
    const preview = browser.$('.modal-container .zyx-convert-result')
    await browser.waitUntil(async () => (await preview.getText()).includes('1893-02 has no day 30.'), { timeoutMsg: 'no error' })
    expect(await browser.$('.modal-container button.mod-cta').getAttribute('disabled')).not.toBeNull()
    await clickButton('Cancel')
    await browser.$('.modal-container').waitForExist({ reverse: true })
  })

  it('saves days as typed and shows them on the card, a span within a month shortened (#93)', async function () {
    await menu('.board-card', CARD, 'Set date…')
    const inputs = browser.$$('.modal-container .zyx-date-form input[type="text"]')
    await browser.waitUntil(async () => (await inputs.length) === 2, { timeoutMsg: 'no Date form' })
    await inputs[0].setValue('1893-05-03')
    await inputs[1].setValue('1893-05-17')
    await clickButton('Save date')
    await browser.$('.modal-container').waitForExist({ reverse: true })
    await browser.waitUntil(async () => /^date: ["']?1893-05-03["']?\nend: ["']?1893-05-17["']?$/m.test((await readVaultFile(NOTE)) ?? ''), {
      timeoutMsg: 'the days were not saved as typed'
    })
    await menu('.board-tab', 'Dracula', 'Dates on cards…', 'Gregorian')
    await browser.waitUntil(async () => (await cardText())?.includes('3 – 17 May 1893') ?? false, { timeoutMsg: 'no date line with the days' })
    // Other calendars show the year only.
    await menu('.board-tab', 'Dracula', 'Dates on cards…', 'Visok')
    await browser.waitUntil(async () => (await cardText())?.includes('3 – 17 May 1893 · ') ?? false, { timeoutMsg: 'no Visok year after the days' })
    await menu('.board-tab', 'Dracula', 'Dates on cards…', 'No dates on cards')
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
