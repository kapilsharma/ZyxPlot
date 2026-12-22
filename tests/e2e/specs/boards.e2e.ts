import { browser, expect } from '@wdio/globals'
import { ACTIVE, PROJECT, clickButton, clickText, contextMenu, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

/** The board ids in project.json, in tab order. */
const savedOrder = async (): Promise<string[]> => (JSON.parse((await readVaultFile(`${PROJECT}/project.json`))!) as { boards: string[] }).boards

/** The board tabs as shown, in order. */
const tabs = (): Promise<string[]> =>
  browser.execute(() => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-tab:not(.add)')].map((t) => t.firstChild?.textContent?.trim() ?? ''))

const dialogClosed = (): Promise<unknown> => browser.$('.modal-container').waitForExist({ reverse: true })

/** Adding, reordering and deleting boards (#118). */
describe('Boards', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('adds a board with +, opens it, and saves it in the project', async function () {
    await clickText(`${ACTIVE} .board-tab.add`, '+')
    const name = browser.$('.modal-container input[type="text"]')
    await name.waitForDisplayed()
    await name.setValue('Second book')
    await clickButton('Create')
    await dialogClosed()
    await browser.waitUntil(async () => (await savedOrder()).length === 2, { timeoutMsg: 'the board was not saved in project.json' })
    const id = (await savedOrder())[1]
    expect(id).toBe('second-book')
    expect(JSON.parse((await readVaultFile(`${PROJECT}/boards/second-book/board.json`))!)).toMatchObject({ id: 'second-book', name: 'Second book', cards: [] })
    await browser.waitUntil(async () => JSON.stringify(await tabs()) === '["Dracula","Second book"]', { timeoutMsg: 'no tab for the new board' })
    // The new board is the one shown.
    await browser.waitUntil(async () => (await browser.$(`${ACTIVE} .board-tab.active`).getText()) === 'Second book', { timeoutMsg: 'the new board is not shown' })
  })

  it('moves a board left and right from its tab menu, saving the order', async function () {
    await contextMenu('.board-tab', 'Second book', 'Move left')
    await browser.waitUntil(async () => (await savedOrder())[0] === 'second-book', { timeoutMsg: 'the order was not saved' })
    await browser.waitUntil(async () => (await tabs())[0] === 'Second book', { timeoutMsg: 'the tabs did not follow' })
    await contextMenu('.board-tab', 'Second book', 'Move right')
    await browser.waitUntil(async () => JSON.stringify(await savedOrder()) === '["dracula","second-book"]', { timeoutMsg: 'the order was not saved back' })
  })

  it('deletes a board after a warning, leaving the other as it was', async function () {
    const before = await readVaultFile(`${PROJECT}/boards/dracula/board.json`)
    await contextMenu('.board-tab', 'Second book', 'Delete')
    await browser.$('.modal-container').waitForDisplayed()
    expect(await browser.$('.modal-container').getText()).toContain('Delete board "Second book"?')
    await clickButton('Delete')
    await dialogClosed()
    await browser.waitUntil(async () => JSON.stringify(await savedOrder()) === '["dracula"]', { timeoutMsg: 'the board is still in project.json' })
    expect(await readVaultFile(`${PROJECT}/boards/second-book/board.json`)).toBeNull()
    await browser.waitUntil(async () => JSON.stringify(await tabs()) === '["Dracula"]', { timeoutMsg: 'the tab is still there' })
    expect(await readVaultFile(`${PROJECT}/boards/dracula/board.json`)).toBe(before)
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
