import { browser, expect } from '@wdio/globals'
import { ACTIVE, PROJECT, clickButton, clickText, contextMenu, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const SECOND = `${PROJECT}/boards/second-book/board.json`
const FIRST = `${PROJECT}/boards/dracula/board.json`
const board = async (path: string): Promise<{ members: string[]; rowGroups?: Record<string, string> }> => JSON.parse((await readVaultFile(path))!)

/** The Add character… dropdown: its first entry, and the names it offers. */
const addMenu = (): Promise<{ label: string; names: string[] } | null> =>
  browser.execute(() => {
    const sel = [...document.querySelectorAll<HTMLSelectElement>('.workspace-leaf.mod-active .board-toolbar select')].find((s) => s.title.startsWith('Put a'))
    if (!sel) return null
    const options = [...sel.options].map((o) => o.text)
    return { label: options[0], names: options.slice(1) }
  })

const rowNames = (): Promise<string[]> => browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active .row-head[data-rowid] .row-name-text')].map((e) => e.textContent ?? ''))

/** Every character is the project's; each board picks its rows and groups them its own way (#66, #84, #85; #118). */
describe('Characters on boards', function () {
  before(async function () {
    await freshStart()
    await openBoard()
    // A second board, empty: no character is a row on it yet.
    await clickText(`${ACTIVE} .board-tab.add`, '+')
    const name = browser.$('.modal-container input[type="text"]')
    await name.waitForDisplayed()
    await name.setValue('Second book')
    await clickButton('Create')
    await browser.waitUntil(async () => (await readVaultFile(SECOND)) !== null, { timeoutMsg: 'no second board' })
    await browser.waitUntil(async () => (await browser.$(`${ACTIVE} .board-tab.active`).getText()) === 'Second book', { timeoutMsg: 'the second board is not shown' })
    // A column, so the board draws its rows.
    await clickText(`${ACTIVE} .board-toolbar button`, '+ Column')
    await browser.$('.modal-container input[type="text"]').waitForDisplayed()
    await browser.$('.modal-container input[type="text"]').setValue('Chapter one')
    await clickButton('Create')
    await browser.$('.modal-container').waitForExist({ reverse: true })
  })

  it('offers every character in the project that is not on this board', async function () {
    await browser.waitUntil(async () => (await addMenu())?.label === 'Add character… (13)', { timeoutMsg: 'the dropdown does not list the project’s 13 characters' })
    expect((await addMenu())!.names).toContain('R. M. Renfield')
  })

  it('puts one on this board, and only this board', async function () {
    const first = await readVaultFile(FIRST)
    await browser.execute(() => {
      const sel = [...document.querySelectorAll<HTMLSelectElement>('.workspace-leaf.mod-active .board-toolbar select')].find((s) => s.title.startsWith('Put a'))!
      sel.value = 'renfield'
      sel.dispatchEvent(new Event('change'))
    })
    await browser.waitUntil(async () => (await board(SECOND)).members.includes('renfield'), { timeoutMsg: 'Renfield is not a member' })
    await browser.waitUntil(async () => (await rowNames()).includes('R. M. Renfield'), { timeoutMsg: 'no row for Renfield' })
    await browser.waitUntil(async () => (await addMenu())?.label === 'Add character… (12)', { timeoutMsg: 'the dropdown still offers him' })
    expect(await readVaultFile(FIRST)).toBe(first)
  })

  it('keeps a group for this board only, set in the Characters tab', async function () {
    await clickText(`${ACTIVE} nav.tabs .tab`, 'Characters')
    await clickText(`${ACTIVE} .entity-list .entity-row span`, 'R. M. Renfield')
    await browser.waitUntil(
      () =>
        browser.execute(() => {
          const row = [...document.querySelectorAll('.workspace-leaf.mod-active .entity-form .setting-item')].find((s) => s.querySelector('.setting-item-name')?.textContent === 'Group')
          return !!row?.querySelector('input')
        }),
      { timeoutMsg: 'no Group field' }
    )
    await browser.execute(() => {
      const row = [...document.querySelectorAll('.workspace-leaf.mod-active .entity-form .setting-item')].find((s) => s.querySelector('.setting-item-name')?.textContent === 'Group')!
      const input = row.querySelector<HTMLInputElement>('input')!
      input.value = 'Patients'
      input.dispatchEvent(new Event('input'))
    })
    await clickText(`${ACTIVE} .entity-form button`, 'Save')
    await browser.waitUntil(async () => (await board(SECOND)).rowGroups?.renfield === 'Patients', { timeoutMsg: 'the group was not saved on this board' })
    // The first board keeps its own group for him, and the character file has none.
    expect((await board(FIRST)).rowGroups?.renfield).toBe('Carfax Asylum')
    expect(await readVaultFile(`${PROJECT}/characters/renfield.md`)).not.toMatch(/^group:/m)
  })

  it('takes one off this board, keeping the character in the project', async function () {
    await clickText(`${ACTIVE} nav.tabs .tab`, 'Boards')
    await browser.waitUntil(async () => (await rowNames()).includes('R. M. Renfield'), { timeoutMsg: 'back on the board, no row for Renfield' })
    await contextMenu('.row-head', 'R. M. Renfield', 'Remove from this board')
    await browser.waitUntil(async () => !(await board(SECOND)).members.includes('renfield'), { timeoutMsg: 'Renfield is still a member' })
    expect(await readVaultFile(`${PROJECT}/characters/renfield.md`)).toContain('name: R. M. Renfield')
    expect((await board(FIRST)).members).toContain('renfield')
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
