import { browser, expect } from '@wdio/globals'
import { ACTIVE, PROJECT, clickButton, command, contextMenu, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const LEVEL = '.modal-container .zyx-manuscript-level'

/** The saved Manuscript level: 0 = Group, 1 = Chapter, undefined = Off. */
const savedLevel = async (): Promise<number | undefined> =>
  (JSON.parse((await readVaultFile(`${PROJECT}/project.json`))!) as { manuscriptLevel?: number }).manuscriptLevel

/** Project settings → Manuscript row → `value` ('' = Off) → Save. */
async function chooseLevel(value: string): Promise<void> {
  await command('project-settings')
  await browser.$(LEVEL).waitForDisplayed()
  await browser.$(LEVEL).selectByAttribute('value', value)
  await clickButton('Save project settings')
}

const dialogsClosed = (): Promise<unknown> => browser.$('.modal-container').waitForExist({ reverse: true })
const manuscriptCards = async (): Promise<number> => browser.$$(`${ACTIVE} .board-card.manuscript-card`).length

/** Changing the Manuscript level warns when it would hide cards (#121). */
describe('Manuscript level', function () {
  before(async function () {
    await freshStart()
    // A manuscript card at Group level, written before the project is opened.
    await browser.executeObsidian(async ({ app }, root) => {
      const edit = async (path: string, change: (o: Record<string, unknown>) => void): Promise<void> => {
        const o = JSON.parse(await app.vault.adapter.read(path)) as Record<string, unknown>
        change(o)
        await app.vault.adapter.write(path, JSON.stringify(o, null, 2))
      }
      await edit(`${root}/project.json`, (p) => (p.manuscriptLevel = 0))
      await edit(`${root}/boards/dracula/board.json`, (b) => {
        const cards = b.cards as Record<string, unknown>[]
        cards.push({ ...cards[0], id: 'card-ms', rowId: '@manuscript', cell: { kind: 'node', id: 'part-one-castle-dracula' } })
      })
    }, PROJECT)
    await openBoard()
    await browser.waitUntil(async () => (await manuscriptCards()) === 1, { timeoutMsg: 'no manuscript card on the board' })
  })

  it('offers a note, not writing, on an empty cell', async function () {
    const title = await browser.execute(
      () => document.querySelector('.workspace-leaf.mod-active .manuscript-cell:not(.read-only)')?.getAttribute('title') ?? ''
    )
    expect(title).toMatch(/^Add a note on /)
  })

  it('warns, and Cancel keeps the old level', async function () {
    await chooseLevel('1')
    const message = browser.$('.zyx-confirm-message')
    await message.waitForDisplayed()
    expect(await message.getText()).toBe('1 manuscript card is at Group level. It will be hidden until you switch back. Nothing is deleted.')
    await browser.execute(() => {
      const modal = document.querySelector('.zyx-confirm-message')?.closest('.modal')
      const buttons = [...(modal?.querySelectorAll('button') ?? [])]
      buttons.find((b) => b.textContent === 'Cancel')?.click()
    })
    await message.waitForExist({ reverse: true })
    // Back in the settings, on the saved level.
    expect(await browser.$(LEVEL).getValue()).toBe('0')
    expect(await savedLevel()).toBe(0)
    await clickButton('Cancel')
    await dialogsClosed()
    expect(await manuscriptCards()).toBe(1)
  })

  it('hides the cards when confirmed, and shows them again on switching back', async function () {
    await chooseLevel('')
    await browser.$('.zyx-confirm-message').waitForDisplayed()
    await clickButton('Hide and save')
    await dialogsClosed()
    expect(await savedLevel()).toBeUndefined()
    await browser.waitUntil(async () => (await manuscriptCards()) === 0, { timeoutMsg: 'the card is still shown' })

    // Nothing to hide this time: no warning.
    await chooseLevel('0')
    await dialogsClosed()
    expect(await savedLevel()).toBe(0)
    await browser.waitUntil(async () => (await manuscriptCards()) === 1, { timeoutMsg: 'the card did not come back' })
  })

  // #106: a board's own level, from Edit board….
  const BOARD_LEVEL = '.modal-container .zyx-board-manuscript-level'
  const boardLevel = async (): Promise<number | undefined> =>
    (JSON.parse((await readVaultFile(`${PROJECT}/boards/dracula/board.json`))!) as { manuscriptLevel?: number }).manuscriptLevel
  const cellLabels = (): Promise<string[]> =>
    browser.execute(() => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .manuscript-cell[data-cell]')].map((c) => c.getAttribute('title') ?? ''))

  async function editBoardLevel(value: string): Promise<void> {
    await contextMenu('.board-tab', 'Dracula', 'Edit board…')
    await browser.$(BOARD_LEVEL).waitForDisplayed()
    await browser.$(BOARD_LEVEL).selectByAttribute('value', value)
    await clickButton('Save')
  }

  it('gives a board its own level, after the same warning', async function () {
    await contextMenu('.board-tab', 'Dracula', 'Edit board…')
    await browser.$(BOARD_LEVEL).waitForDisplayed()
    expect(await browser.$(BOARD_LEVEL).getValue()).toBe('')
    expect(await browser.execute(() => document.querySelector('.modal-container .zyx-board-manuscript-level option')?.textContent)).toBe('Same as project (Group)')
    await browser.$(BOARD_LEVEL).selectByAttribute('value', '1')
    await clickButton('Save')
    const message = browser.$('.zyx-confirm-message')
    await message.waitForDisplayed()
    expect(await message.getText()).toContain('1 manuscript card is at Group level')
    await clickButton('Hide and save')
    await dialogsClosed()
    await browser.waitUntil(async () => (await boardLevel()) === 1, { timeoutMsg: 'the board level was not saved' })
    expect(await savedLevel()).toBe(0)
    await browser.waitUntil(async () => (await manuscriptCards()) === 0, { timeoutMsg: 'the Group card is still shown' })
    // The empty cells are chapters now, not parts.
    await browser.waitUntil(async () => (await cellLabels()).includes('Add a note on 1 — The Borgo Pass'), { timeoutMsg: 'no chapter cells' })
  })

  it('keeps the board’s level when the project’s changes, without a warning for it', async function () {
    await chooseLevel('')
    // The Group card is on a board with its own level: nothing to warn about.
    await dialogsClosed()
    expect(await savedLevel()).toBeUndefined()
    expect(await boardLevel()).toBe(1)
    expect((await cellLabels()).length).toBeGreaterThan(0)
  })

  it('goes back to the project’s level with Same as project', async function () {
    await chooseLevel('0')
    await dialogsClosed()
    await editBoardLevel('')
    await dialogsClosed()
    await browser.waitUntil(async () => !(await readVaultFile(`${PROJECT}/boards/dracula/board.json`))!.includes('manuscriptLevel'), { timeoutMsg: 'the key is still in board.json' })
    await browser.waitUntil(async () => (await manuscriptCards()) === 1, { timeoutMsg: 'the Group card did not come back' })
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
