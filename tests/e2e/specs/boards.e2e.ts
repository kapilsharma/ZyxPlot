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

  it('deletes a board after a warning, sending its notes and columns to the trash (#131)', async function () {
    const before = await readVaultFile(`${PROJECT}/boards/dracula/board.json`)
    // A note on the board, and deleted files kept in the vault's .trash folder, to look in.
    await browser.executeObsidian(async ({ app }, dir) => {
      ;(app.vault as unknown as { setConfig(key: string, value: unknown): void }).setConfig('trashOption', 'local')
      if (!app.vault.getAbstractFileByPath(`${dir}/notes`)) await app.vault.createFolder(`${dir}/notes`)
      await app.vault.create(`${dir}/notes/a-draft.md`, '---\nuid: n_draft\ntitle: A draft\n---\nWritten before the board went.\n')
    }, `${PROJECT}/boards/second-book`)
    await contextMenu('.board-tab', 'Second book', 'Delete')
    const message = browser.$('.zyx-confirm-message')
    await message.waitForDisplayed()
    expect(await message.getText()).toContain('Delete board "Second book"? Its cards, notes, columns and column groups go to the trash')
    await clickButton('Delete')
    await dialogClosed()
    await browser.waitUntil(async () => JSON.stringify(await savedOrder()) === '["dracula"]', { timeoutMsg: 'the board is still in project.json' })
    expect(await readVaultFile(`${PROJECT}/boards/second-book/board.json`)).toBeNull()
    // In the trash, note and all, not gone for good.
    expect(await readVaultFile('.trash/second-book/notes/a-draft.md')).toContain('Written before the board went.')
    expect(await readVaultFile('.trash/second-book/board.json')).toContain('"name": "Second book"')
    await browser.waitUntil(async () => JSON.stringify(await tabs()) === '["Dracula"]', { timeoutMsg: 'the tab is still there' })
    expect(await readVaultFile(`${PROJECT}/boards/dracula/board.json`)).toBe(before)
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
