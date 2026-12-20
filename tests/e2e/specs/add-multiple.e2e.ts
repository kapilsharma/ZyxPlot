import { browser, expect } from '@wdio/globals'
import { command, freshStart, openBoard, zyxErrors } from '../helpers'

/** Paste into the "Add multiple" dialog's textarea, as typing would. */
async function paste(text: string): Promise<void> {
  await browser.$('.modal-container textarea').waitForDisplayed()
  await browser.execute((t) => {
    const area = document.querySelector<HTMLTextAreaElement>('.modal-container textarea')!
    area.value = t
    area.dispatchEvent(new Event('input'))
  }, text)
}

/** The dialog's Add button, clicked as a user would. */
async function clickAdd(): Promise<void> {
  const buttons = await browser.$$('.modal-container button.mod-cta')
  await buttons[buttons.length - 1].click()
  await browser.$('.modal-container').waitForExist({ reverse: true, timeoutMsg: 'Add did nothing: the dialog is still open' })
}

/** Row and column names of the open board (the grid only draws what is on screen). */
const boardText = (): Promise<string> =>
  browser.executeObsidian(({ plugins }) => {
    const b = plugins.zyxPlot.store!.snapshot!.boards[0]
    // Dracula has column levels, so a pasted top-level line is a column group.
    return [...b.characters.map((c) => c.name), ...b.timeline.map((t) => t.label), ...(b.colGroups ?? []).map((g) => g.label)].join('|')
  })

/**
 * "Add multiple rows" and "Add multiple columns": Add starts disabled and is
 * enabled once the paste reads. It used to be enabled on the element only, so
 * Obsidian still took the button for disabled and Add did nothing.
 */
describe('Add multiple', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('adds the pasted rows', async function () {
    await command('add-characters')
    await paste('Name, Species\nMina Test, Human\nLucy Test, Human')
    await clickAdd()
    await browser.waitUntil(async () => (await boardText()).includes('Lucy Test'), { timeoutMsg: 'the rows were not added' })
  })

  it('adds the pasted columns', async function () {
    await command('add-outline')
    await paste('Pasted Chapter One\nPasted Chapter Two')
    await clickAdd()
    await browser.waitUntil(async () => (await boardText()).includes('Pasted Chapter Two'), { timeoutMsg: 'the columns were not added' })
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
