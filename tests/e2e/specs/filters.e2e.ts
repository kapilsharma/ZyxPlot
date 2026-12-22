import { browser, expect } from '@wdio/globals'
import { ACTIVE, PROJECT, addFrontmatterLines, clickButton, clickText, command, contextMenu, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const NOTES = `${PROJECT}/boards/dracula/notes`
const BOARD = `${PROJECT}/boards/dracula/board.json`
const savedBoard = async (): Promise<{ zoom: number; hiddenRows: string[]; presets: { name: string; hiddenRows: string[] }[] }> => JSON.parse((await readVaultFile(BOARD))!)

/** The titles of the cards drawn (only those on screen: the board draws what is visible). */
const cardTitles = (): Promise<string[]> =>
  browser.execute(() => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card:not(.manuscript-card)')].map((c) => c.querySelector('.card-title')?.lastChild?.textContent?.trim() ?? ''))
const rowNames = (): Promise<string[]> => browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active .row-head[data-rowid] .row-name-text')].map((e) => e.textContent ?? ''))
const colNames = (): Promise<string[]> => browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active .col-head')].map((e) => e.textContent?.trim() ?? ''))

/** Open a filter's list by its label ("Status"), press Clear, then tick `items`. */
async function onlyShow(label: string, ...items: string[]): Promise<void> {
  await clickText(`${ACTIVE} .filter-select-btn`, `${label}: All ▾`)
  await clickText(`${ACTIVE} .filter-popover-actions button`, 'Clear')
  for (const item of items) await clickText(`${ACTIVE} .filter-check`, item)
}

async function clearFilters(): Promise<void> {
  await clickText(`${ACTIVE} .board-filter-bar .chip`, 'Clear filters ✕')
  await browser.waitUntil(async () => !(await browser.$(`${ACTIVE} .board-filter-bar .chip`).isExisting()), { timeoutMsg: 'the filters stayed on' })
}

/** Filters, presets, revision mode and the board commands do what they say (#118). */
describe('Filters, presets and revision mode', function () {
  before(async function () {
    await freshStart()
    // A status on one card and a % complete on another, written before the project opens.
    await addFrontmatterLines(`${NOTES}/leaves-the-west-behind.md`, 'title', 'status: done')
    await addFrontmatterLines(`${NOTES}/a-prisoner-in-the-castle.md`, 'title', 'progress: 50')
    await openBoard()
    await command('toggle-filters')
    await browser.$(`${ACTIVE} .board-filter-bar`).waitForExist()
  })

  it('hides a character’s row with the Characters filter', async function () {
    await clickText(`${ACTIVE} .filter-select-btn`, 'Characters: All ▾')
    await clickText(`${ACTIVE} .filter-check`, 'Jonathan Harker')
    await browser.waitUntil(async () => !(await rowNames()).includes('Jonathan Harker'), { timeoutMsg: 'his row is still shown' })
    expect(await rowNames()).toContain('Mina Harker')
    expect(await cardTitles()).not.toContain('Leaves the West behind')
    await clearFilters()
    await browser.waitUntil(async () => (await rowNames()).includes('Jonathan Harker'), { timeoutMsg: 'his row did not come back' })
  })

  it('hides a column with the Chapters filter', async function () {
    await clickText(`${ACTIVE} .filter-select-btn`, 'Chapters: All ▾')
    await clickText(`${ACTIVE} .filter-check`, '1 — The Borgo Pass')
    await browser.waitUntil(async () => !(await colNames()).some((c) => c.includes('The Borgo Pass')), { timeoutMsg: 'the column is still shown' })
    expect((await colNames()).some((c) => c.includes('Enter Freely'))).toBe(true)
    await clearFilters()
  })

  it('shows only the cards with a status', async function () {
    await onlyShow('Status', '✅ Draft done')
    await browser.waitUntil(async () => JSON.stringify(await cardTitles()) === '["Leaves the West behind"]', { timeoutMsg: 'not only the done card' })
    await clearFilters()
  })

  it('shows only the cards at a % complete', async function () {
    await onlyShow('% complete', '50%')
    await browser.waitUntil(async () => JSON.stringify(await cardTitles()) === '["A prisoner in the castle"]', { timeoutMsg: 'not only the card at 50%' })
    await clearFilters()
    await command('toggle-filters')
  })

  it('saves a preset of hidden rows, and brings it back', async function () {
    await contextMenu('.row-head', 'Jonathan Harker', 'Hide row')
    await browser.waitUntil(async () => (await savedBoard()).hiddenRows.includes('jonathan-harker'), { timeoutMsg: 'the row was not hidden' })
    await clickText(`${ACTIVE} .board-toolbar button`, 'Save preset')
    const name = browser.$('.modal-container input[type="text"]')
    await name.waitForDisplayed()
    await name.setValue('Without Jonathan')
    await clickButton('Save')
    await browser.waitUntil(async () => (await savedBoard()).presets.some((p) => p.name === 'Without Jonathan' && p.hiddenRows.includes('jonathan-harker')), { timeoutMsg: 'the preset was not saved' })
    // Show him again from the Hidden: chip…
    await clickText(`${ACTIVE} .hidden-chips .chip`, 'Jonathan Harker ✕')
    await browser.waitUntil(async () => (await savedBoard()).hiddenRows.length === 0, { timeoutMsg: 'the row was not shown again' })
    // …and the preset hides him once more.
    await browser.execute(() => {
      const sel = document.querySelector<HTMLSelectElement>('.workspace-leaf.mod-active .board-toolbar select.preset-select')!
      sel.value = 'Without Jonathan'
      sel.dispatchEvent(new Event('change'))
    })
    await browser.waitUntil(async () => (await savedBoard()).hiddenRows.includes('jonathan-harker'), { timeoutMsg: 'the preset did not hide the row' })
    await browser.waitUntil(async () => !(await rowNames()).includes('Jonathan Harker'), { timeoutMsg: 'his row is still drawn' })
    await clickText(`${ACTIVE} .hidden-chips .chip`, 'Jonathan Harker ✕')
    await browser.waitUntil(async () => (await rowNames()).includes('Jonathan Harker'), { timeoutMsg: 'his row did not come back' })
  })

  it('hides every card in revision mode, and reveals one on click', async function () {
    const masked = (): Promise<number> => browser.execute(() => document.querySelectorAll('.workspace-leaf.mod-active .board-card .card-masked').length)
    await command('toggle-revision')
    const cards = (): Promise<number> => browser.execute(() => document.querySelectorAll('.workspace-leaf.mod-active .board-card:not(.manuscript-card)').length)
    await browser.waitUntil(async () => (await masked()) > 0 && (await masked()) === (await cards()), { timeoutMsg: 'the cards are not hidden' })
    const before = await masked()
    await browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-card .card-masked')!.closest<HTMLElement>('.board-card')!.click())
    await browser.waitUntil(async () => (await masked()) === before - 1, { timeoutMsg: 'the card was not revealed' })
    expect((await cardTitles()).filter((t) => t !== '• • •').length).toBe(1)
    await command('toggle-revision')
    await browser.waitUntil(async () => (await masked()) === 0, { timeoutMsg: 'the cards stayed hidden' })
  })

  it('zooms in and back, saving the zoom with the board', async function () {
    const width = (): Promise<number> => browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-card')!.getBoundingClientRect().width)
    const before = await width()
    await command('zoom-in')
    await browser.waitUntil(async () => (await savedBoard()).zoom > 1, { timeoutMsg: 'the zoom was not saved' })
    await browser.waitUntil(async () => (await width()) > before, { timeoutMsg: 'the cards did not grow' })
    await command('zoom-reset')
    await browser.waitUntil(async () => (await savedBoard()).zoom === 1, { timeoutMsg: 'the zoom was not reset' })
  })

  it('expands every card, and collapses them again', async function () {
    const expanded = (): Promise<number> => browser.execute(() => document.querySelectorAll('.workspace-leaf.mod-active .board-card.expanded').length)
    await command('toggle-cards')
    await browser.waitUntil(async () => (await expanded()) > 0, { timeoutMsg: 'no card expanded' })
    await command('toggle-cards')
    await browser.waitUntil(async () => (await expanded()) === 0, { timeoutMsg: 'cards stayed expanded' })
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
