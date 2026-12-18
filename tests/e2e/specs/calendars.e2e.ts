import { browser, expect } from '@wdio/globals'
import { PROJECT, command, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const FILE = `${PROJECT}/calendars.json`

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

/** The text of the "Convert a date" result after typing `year`. */
async function convert(year: string): Promise<string> {
  await command('convert-date')
  const input = browser.$('.modal-container input[type="text"]')
  await input.waitForDisplayed()
  await input.setValue(year)
  const result = browser.$('.modal-container .zyx-convert-result')
  await browser.waitUntil(async () => (await result.getText()).trim() !== '', { timeoutMsg: 'no conversion shown' })
  const text = await result.getText()
  await browser.keys('Escape')
  await browser.$('.modal-container').waitForExist({ reverse: true })
  return text
}

/** Fictional calendars (#58): Project settings → Calendars, calendars.json and "Convert a date". */
describe('Calendars', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('refuses to save a calendar with no name', async function () {
    await command('project-settings')
    await clickButton('+ Calendar')
    await browser.$('.modal-container .zyx-calendar-row').waitForDisplayed()
    await clickButton('Save project settings')
    const problem = browser.$('.modal-container .zyx-calendar-problem')
    await browser.waitUntil(async () => (await problem.getText()).includes('needs a name'), { timeoutMsg: 'no problem shown' })
    expect(await readVaultFile(FILE)).toBeNull()
    await clickButton('Cancel')
    await browser.$('.modal-container').waitForExist({ reverse: true })
  })

  it('adds a calendar in Project settings and saves calendars.json', async function () {
    await command('project-settings')
    await clickButton('+ Calendar')
    const inputs = browser.$$('.modal-container .zyx-calendar-row input[type="text"]')
    await browser.waitUntil(async () => (await inputs.length) === 4, { timeoutMsg: 'no calendar row' })
    const values = ['Visok', 'VC', '376640 BC', '20']
    for (const [i, value] of values.entries()) await inputs[i].setValue(value)
    await clickButton('Save project settings')
    await browser.$('.modal-container').waitForExist({ reverse: true })
    await browser.waitUntil(async () => (await readVaultFile(FILE)) !== null, { timeoutMsg: 'calendars.json was not written' })
    expect(JSON.parse((await readVaultFile(FILE))!)).toEqual({ calendars: [{ name: 'Visok', short: 'VC', start: '376640 BC', yearLength: 20 }] })
  })

  it('converts a date into every calendar, both ways', async function () {
    const fromGregorian = await convert('85000 BC')
    expect(fromGregorian).toContain('85,000 BC')
    expect(fromGregorian).toContain('14,583 VC')
    expect(fromGregorian).toContain('Saved in a note as: 85000 BC')

    const fromVisok = await convert('~15225.15 VC')
    expect(fromVisok).toContain('~72,157 BC')
    expect(fromVisok).toContain('Saved in a note as: ~72157 BC')
  })

  it('copies a year, as its row shows it (#91)', async function () {
    // The clipboard is caught, not read, so the test needs no permission.
    await browser.execute(() => {
      const w = window as unknown as { __copied?: string }
      w.__copied = undefined
      navigator.clipboard.writeText = async (t: string) => {
        w.__copied = t
      }
    })
    await command('convert-date')
    const input = browser.$('.modal-container input[type="text"]')
    await input.waitForDisplayed()
    await input.setValue('85000 BC')
    const buttons = browser.$$('.modal-container .zyx-convert-copy button')
    await browser.waitUntil(async () => (await buttons.length) === 2, { timeoutMsg: 'no copy buttons' })
    await buttons[1].click()
    await browser.waitUntil(
      async () => (await browser.execute(() => (window as unknown as { __copied?: string }).__copied)) === '14,583 VC',
      { timeoutMsg: 'the Visok year was not copied' }
    )
    await browser.keys('Escape')
    await browser.$('.modal-container').waitForExist({ reverse: true })
  })

  it('falls back to Gregorian, with a notice, when calendars.json is broken', async function () {
    // A change within 2.5 s of Zyx Plot's own save of a file is taken as that
    // save coming back (OWN_WRITE_MS in main.ts), so wait as a person would.
    await browser.pause(3000)
    await browser.executeObsidian(async ({ app }, path) => app.vault.adapter.write(path, '{ not json'), FILE)
    await browser.waitUntil(
      () => browser.execute(() => [...document.querySelectorAll<HTMLElement>('.notice')].some((n) => n.innerText.includes('not valid JSON'))),
      { timeoutMsg: 'no notice about the broken file' }
    )
    const text = await convert('14583 VC')
    expect(text).toContain('No calendar called')
  })

  it('reads the calendars again when calendars.json is fixed by hand', async function () {
    const fixed = JSON.stringify({ calendars: [{ name: 'Elder', short: 'EC', start: '78157 BC', yearLength: 20 }] })
    await browser.executeObsidian(async ({ app }, path, text) => app.vault.adapter.write(path, text), FILE, fixed)
    await browser.waitUntil(async () => (await convert('2024')).includes('4010 EC'), { timeoutMsg: 'the fixed calendars were not read' })
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
