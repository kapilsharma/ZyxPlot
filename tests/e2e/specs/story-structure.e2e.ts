import { browser, expect } from '@wdio/globals'
import { ACTIVE, PROJECT, clickButton, command, contextMenu, freshStart, menuItem, openBoard, readVaultFile, showMenu, zyxErrors } from '../helpers'

// #139: story structures on a board. Chosen in Edit board… (#143), drawn above
// the Manuscript row (#141), its beats edited from their menu (#142).

const STRUCTURE = '.modal-container .zyx-board-structure'
const RESET = '.modal-container .zyx-board-structure-reset'

interface SavedBoard {
  structure?: string
  structures?: { id: string; beats: { id: string; label: string; colStart?: string }[] }[]
}
const saved = async (): Promise<SavedBoard> => JSON.parse((await readVaultFile(`${PROJECT}/boards/dracula/board.json`))!) as SavedBoard
const savedBeat = async (structure: string, beat: string) => (await saved()).structures?.find((s) => s.id === structure)?.beats.find((b) => b.id === beat)

const dialogsClosed = (): Promise<unknown> => browser.$('.modal-container').waitForExist({ reverse: true })
const beatLabels = (): Promise<string[]> =>
  browser.execute((a) => [...document.querySelectorAll<HTMLElement>(`${a} .structure-beat`)].map((n) => n.innerText.trim()), ACTIVE)

/** Edit board… → Story structure → `value` ('' = None) → Save. */
async function chooseStructure(value: string): Promise<void> {
  await contextMenu('.board-tab', 'Dracula', 'Edit board…')
  await browser.$(STRUCTURE).waitForDisplayed()
  await browser.$(STRUCTURE).selectByAttribute('value', value)
  await clickButton('Save')
  await dialogsClosed()
}

describe('Story structure', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('starts with none, and no structure rows', async function () {
    expect((await saved()).structure).toBeUndefined()
    expect(await browser.$(`${ACTIVE} .structure-head`).isExisting()).toBe(false)
  })

  it('draws Save the Cat above the Manuscript row once chosen', async function () {
    await chooseStructure('save-the-cat')
    await browser.waitUntil(async () => (await saved()).structure === 'save-the-cat', { timeoutMsg: 'the structure was not saved' })
    expect((await saved()).structures![0].beats).toHaveLength(15)
    await browser.waitUntil(async () => (await beatLabels()).includes('Opening Image'), { timeoutMsg: 'no beats on the board' })
    expect(await browser.$(`${ACTIVE} .structure-acts-head`).getText()).toContain('Save the Cat')
    // Acts, then Beats, both above any Manuscript or character row.
    const order = await browser.execute((a) => {
      const top = (sel: string): number => document.querySelector(`${a} ${sel}`)?.getBoundingClientRect().top ?? -1
      return { acts: top('.structure-acts-head'), beats: top('.structure-beats-head'), rows: top('.row-head:not(.band-head)') }
    }, ACTIVE)
    expect(order.acts).toBeLessThan(order.beats)
    expect(order.beats).toBeLessThan(order.rows)
  })

  it('renames a beat from its menu', async function () {
    await contextMenu('.structure-beat', 'Catalyst', 'Rename…')
    const input = browser.$('.modal-container input[type="text"]')
    await input.waitForDisplayed()
    await input.setValue('Inciting incident')
    await clickButton('Rename')
    await browser.waitUntil(async () => (await savedBeat('save-the-cat', 'catalyst'))?.label === 'Inciting incident', { timeoutMsg: 'the rename was not saved' })
    await browser.waitUntil(async () => (await beatLabels()).includes('Inciting incident'), { timeoutMsg: 'the bar was not renamed' })
  })

  it('switching to Hero’s Journey and back keeps the Save the Cat changes', async function () {
    await chooseStructure('heros-journey')
    await browser.waitUntil(async () => (await saved()).structure === 'heros-journey', { timeoutMsg: 'not switched' })
    await browser.waitUntil(async () => (await beatLabels()).includes('Ordinary World'), { timeoutMsg: 'no Hero’s Journey beats' })

    await contextMenu('.board-tab', 'Dracula', 'Edit board…')
    await browser.$(STRUCTURE).waitForDisplayed()
    const options = await browser.execute((sel) => [...document.querySelectorAll<HTMLOptionElement>(`${sel} option`)].map((o) => o.textContent), STRUCTURE)
    expect(options).toContain('Save the Cat (15 beats) · your changes kept')
    await browser.$(STRUCTURE).selectByAttribute('value', 'save-the-cat')
    await clickButton('Save')
    await dialogsClosed()
    await browser.waitUntil(async () => (await beatLabels()).includes('Inciting incident'), { timeoutMsg: 'the rename did not come back' })
    expect((await saved()).structures!.map((s) => s.id)).toEqual(['save-the-cat', 'heros-journey'])
  })

  it('Reset forgets the changes, after asking', async function () {
    await contextMenu('.board-tab', 'Dracula', 'Edit board…')
    await browser.$(RESET).waitForDisplayed()
    await browser.$(RESET).click()
    await clickButton('Reset')
    await browser.waitUntil(async () => (await browser.$(RESET).getText()) === 'Will reset', { timeoutMsg: 'Reset was not taken' })
    await clickButton('Save')
    await dialogsClosed()
    await browser.waitUntil(async () => (await savedBeat('save-the-cat', 'catalyst'))?.label === 'Catalyst', { timeoutMsg: 'not reset' })
    expect((await saved()).structures!.map((s) => s.id)).toEqual(['save-the-cat', 'heros-journey'])
  })

  it('Remove from row takes a beat off; Place beat… brings it back', async function () {
    await contextMenu('.structure-beat', 'Catalyst', 'Remove from row')
    await browser.waitUntil(async () => (await savedBeat('save-the-cat', 'catalyst'))?.colStart === undefined, { timeoutMsg: 'still placed' })
    await contextMenu('.structure-beats-head', '', 'Place beat… (1)')
    await menuItem('Catalyst')
    await browser.waitUntil(async () => (await savedBeat('save-the-cat', 'catalyst'))?.colStart !== undefined, { timeoutMsg: 'not placed again' })
  })

  it('hides from 👀 and shows again', async function () {
    await showMenu('Story structure')
    await browser.$(`${ACTIVE} .structure-head`).waitForExist({ reverse: true })
    await showMenu('Story structure')
    await browser.$(`${ACTIVE} .structure-head`).waitForExist()
  })

  it('None hides the rows and keeps the saved structures', async function () {
    await chooseStructure('')
    await browser.waitUntil(async () => (await saved()).structure === undefined, { timeoutMsg: 'still shown' })
    expect((await saved()).structures).toHaveLength(2)
    await browser.$(`${ACTIVE} .structure-head`).waitForExist({ reverse: true })
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})

// #147: the default in project settings reaches the boards that have none, when the author says so.
describe('Default story structure', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('👀 on a board with no structure leads to Edit board…', async function () {
    await showMenu('Story structure…')
    await browser.$(STRUCTURE).waitForDisplayed()
    await clickButton('Cancel')
    await dialogsClosed()
  })

  it('setting the default offers it to the boards with none, and shows it there', async function () {
    await command('project-settings')
    const pick = browser.$('.modal-container .zyx-default-structure')
    await pick.waitForDisplayed()
    await pick.selectByAttribute('value', 'heros-journey')
    await clickButton('Save project settings')
    const message = browser.$('.zyx-confirm-message')
    await message.waitForDisplayed()
    expect(await message.getText()).toContain('Dracula')
    await clickButton('Show it')
    await dialogsClosed()
    await browser.waitUntil(async () => (await saved()).structure === 'heros-journey', { timeoutMsg: 'not shown on the board' })
    expect(JSON.parse((await readVaultFile(`${PROJECT}/project.json`))!).defaultStructure).toBe('heros-journey')
    await browser.waitUntil(async () => (await beatLabels()).includes('Ordinary World'), { timeoutMsg: 'no beats drawn' })
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
