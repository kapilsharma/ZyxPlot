import { browser, expect } from '@wdio/globals'
import { PROJECT, clickCard, clickEmptyCell, command, freshStart, openBoard, readVaultFile, waitForText, zyxErrors } from '../helpers'

/** The board view: open a project, see the grid, make edits with the mouse and keyboard. */
describe('Board', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('opens the project with the "Open project" command', async function () {
    const root = await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root ?? null)
    expect(root).toBe(PROJECT)
    await expect(browser.$('.workspace-leaf.mod-active .board-tabs')).toExist()
  })

  it('draws rows, columns and cards', async function () {
    const grid = browser.$('.workspace-leaf.mod-active .board-grid')
    await expect(grid.$$('.row-head')).toBeElementsArrayOfSize({ gte: 3 })
    await expect(grid.$$('.col-head')).toBeElementsArrayOfSize({ gte: 3 })
    await expect(grid.$$('.board-card')).toBeElementsArrayOfSize({ gte: 3 })
    // Real Obsidian does layout (jsdom in the unit tests does not): cards have a size.
    const size = await grid.$('.board-card').getSize()
    expect(size.width).toBeGreaterThan(20)
    expect(size.height).toBeGreaterThan(10)
  })

  it('shows character names in the row headers', async function () {
    const names = await browser.$$('.workspace-leaf.mod-active .row-head .row-name-text').map((e) => e.getText())
    expect(names.join(' | ')).toContain('Jonathan Harker')
  })

  it('creates a card from an empty cell and writes its note file', async function () {
    const before = await browser.$$('.workspace-leaf.mod-active .board-card').length
    await clickEmptyCell()

    const input = browser.$('.modal-container input[type="text"]')
    await input.waitForDisplayed()
    await input.setValue('An e2e test card')
    await browser.keys('Enter')
    await browser.$('.modal-container').waitForExist({ reverse: true })

    await browser.waitUntil(async () => (await browser.$$('.workspace-leaf.mod-active .board-card').length) === before + 1, {
      timeoutMsg: 'the new card did not appear on the board'
    })
    await waitForText('.board-card', 'An e2e test card')

    const note = await readVaultFile(`${PROJECT}/boards/dracula/notes/an-e2e-test-card.md`)
    expect(note).not.toBeNull()
    expect(note).toContain('An e2e test card')
  })

  it('opens a note when a card is clicked', async function () {
    await clickCard('An e2e test card')
    // A new tab (the default since 1.7.0), a popup or a side tab, depending on
    // the setting: each shows the note's title somewhere outside the board grid.
    await browser.waitUntil(
      () =>
        browser.execute((t) =>
          [...document.querySelectorAll<HTMLElement>('.modal-container, .popover, .workspace-leaf')].some(
            (e) => !e.querySelector('.board-grid') && e.innerText.includes(t)
          ),
          'An e2e test card'
        ),
      { timeoutMsg: 'clicking the card did not open its note' }
    )
    await browser.keys('Escape')
  })

  it('picks up a change made to a character file outside the board', async function () {
    await browser.executeObsidian(async ({ app }, path) => {
      const file = app.vault.getFileByPath(path)!
      await app.vault.process(file, (text) => text.replace('name: Jonathan Harker', 'name: Jonathan Harker Renamed'))
    }, `${PROJECT}/characters/jonathan-harker.md`)
    await waitForText('.row-head', 'Jonathan Harker Renamed')
  })

  it('runs the board commands without errors', async function () {
    for (const id of ['zoom-in', 'zoom-out', 'zoom-reset', 'toggle-cards', 'toggle-cards', 'toggle-filters', 'toggle-filters', 'toggle-revision']) {
      await command(id)
    }
    // Revision mode is on: every card title is hidden.
    await expect(browser.$$('.workspace-leaf.mod-active .board-card.masked')).toBeElementsArrayOfSize({ gte: 1 })
    await command('toggle-revision')
    await expect(browser.$$('.workspace-leaf.mod-active .board-card.masked')).toBeElementsArrayOfSize(0)
  })

  it('shows a card’s hover text when the mouse rests on it, and hides it after (#51)', async function () {
    await browser.executeObsidian(async ({ app }) => {
      const note = app.vault.getFileByPath('Dracula/boards/dracula/notes/leaves-the-west-behind.md')!
      await app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
        fm.hover = 'Sets out for the castle.'
      })
    })
    // A real mouse resting on the card.
    await browser.waitUntil(
      () =>
        browser.execute(() => {
          document.querySelectorAll('[data-e2e]').forEach((e) => e.removeAttribute('data-e2e'))
          const card = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card')].find(
            (c) => c.innerText.includes('Leaves the West behind') && !!c.querySelector('.card-hover-icon')
          )
          card?.setAttribute('data-e2e', 'hover')
          return !!card
        }),
      { timeoutMsg: 'the card did not get its hover text' }
    )
    await browser.$('[data-e2e="hover"]').moveTo()
    const tip = browser.$('.zyx-tip-host .card-hover-tip')
    await browser.waitUntil(async () => (await tip.isExisting()) && (await tip.isDisplayed()), { timeoutMsg: 'the hover tip did not show' })
    expect(await tip.getText()).toBe('Sets out for the castle.')
    // Shown first off screen to measure it, then placed: wait for the placing.
    const placed = (): Promise<{ measuring: boolean; onScreen: boolean }> =>
      browser.execute(() => {
        const t = document.querySelector<HTMLElement>('.zyx-tip-host .card-hover-tip')!
        const r = t.getBoundingClientRect()
        return { measuring: t.classList.contains('zyx-measuring'), onScreen: r.top >= 0 && r.left >= 0 && r.width > 0 }
      })
    await browser.waitUntil(async () => !(await placed()).measuring, { timeoutMsg: 'the hover tip was never placed' })
    expect(await placed()).toEqual({ measuring: false, onScreen: true })
    // Away from the card: hidden again.
    await browser.$('.workspace-leaf.mod-active .board-toolbar').moveTo()
    await browser.waitUntil(async () => !(await tip.isDisplayed()), { timeoutMsg: 'the hover tip stayed' })
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
