import { browser, expect } from '@wdio/globals'
import { ACTIVE, PROJECT, addFrontmatterLines, afterOwnWrite, clickText, command, freshStart, openBoard, readVaultFile, showMenu, toolbar, zyxErrors } from '../helpers'

const BOARD = `${PROJECT}/boards/dracula`
const SHOTS = process.env.E2E_SHOTS

const count = (sel: string): Promise<number> => browser.execute((s) => document.querySelectorAll(`.workspace-leaf.mod-active ${s}`).length, sel)

/** The calendar view (#60): the same board, its cards drawn to scale in time. */
describe('Calendar view', function () {
  before(async function () {
    await freshStart()
    await browser.executeObsidian(
      async ({ app }, path) => app.vault.adapter.write(path, JSON.stringify({ calendars: [{ name: 'Visok', short: 'VC', start: '376640 BC', yearLength: 20 }] })),
      `${PROJECT}/calendars.json`
    )
    // A point on Jonathan's row, a span on Dracula's, and a period on a calendar row.
    await addFrontmatterLines(`${BOARD}/notes/leaves-the-west-behind.md`, 'title', 'date: 1893')
    await addFrontmatterLines(`${BOARD}/notes/sends-his-own-coach.md`, 'title', 'date: 1893\nend: 1897')
    await addFrontmatterLines(`${BOARD}/notes/three-women-in-the-disused-room.md`, 'title', 'date: 1890\nend: 1900')
    await addFrontmatterLines(`${PROJECT}/characters/the-three-women.md`, 'colour', 'rowKind: plot\ncalendarRow: true')
    await openBoard()
  })

  it('switches the board to the calendar view and back', async function () {
    await toolbar('Calendar view')
    await browser.waitUntil(async () => (await count('.zyx-cal-item')) === 3, { timeoutMsg: 'the dated cards are not on the calendar' })
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/calendar-view.png`)
    expect(await count('.zyx-cal-item.is-point')).toBe(1)
    expect(await count('.zyx-cal-item.is-bar')).toBe(2)
    // Gregorian and Visok rulers, with ticks.
    expect(await count('.zyx-cal-ruler-name')).toBe(2)
    expect(await count('.zyx-cal-tick')).toBeGreaterThan(2)
    // The calendar row is pinned under the rulers, with its period.
    expect(await count('.zyx-cal-pinned .zyx-cal-item')).toBe(1)
    // Every other card is listed as not dated.
    const tray = await browser.$('.workspace-leaf.mod-active .zyx-cal-tray-label').getText()
    expect(tray).toMatch(/^Not dated \(\d+\)$/)

    await toolbar('Back to the grid')
    await browser.waitUntil(async () => (await browser.$('.workspace-leaf.mod-active .board-scroll').isDisplayed()), { timeoutMsg: 'the grid did not come back' })
    expect(await browser.$('.workspace-leaf.mod-active .zyx-cal').isDisplayed()).toBe(false)
  })

  it('draws time top to bottom on a swapped board', async function () {
    await toolbar('Calendar view')
    await toolbar('Swap rows and columns')
    await browser.waitUntil(async () => (await count('.zyx-cal.swapped .zyx-cal-item')) === 3, { timeoutMsg: 'no swapped calendar' })
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/calendar-view-swapped.png`)
    await toolbar('Show characters as rows again')
    await browser.waitUntil(async () => (await count('.zyx-cal:not(.swapped) .zyx-cal-item')) === 3, { timeoutMsg: 'not swapped back' })
  })

  it('zooms, and fits again', async function () {
    const width = (): Promise<number> => browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .zyx-cal-canvas')?.scrollWidth ?? 0)
    const before = await width()
    await toolbar('Zoom in')
    await browser.waitUntil(async () => (await width()) > before * 1.5, { timeoutMsg: 'zooming in did not widen the calendar' })
    await toolbar('Fit the dates')
    await browser.waitUntil(async () => Math.abs((await width()) - before) < 4, { timeoutMsg: 'fit did not go back' })
  })

  it('hides calendar rows on this board', async function () {
    await showMenu('Calendar rows')
    await browser.waitUntil(async () => (await count('.zyx-cal-pinned')) === 0, { timeoutMsg: 'the calendar row stayed' })
    await showMenu('Calendar rows')
    await browser.waitUntil(async () => (await count('.zyx-cal-pinned')) === 1, { timeoutMsg: 'the calendar row did not come back' })
    await toolbar('Back to the grid')
  })

  it('filters by place (#115)', async function () {
    await browser.executeObsidian(async ({ app }, dir) => {
      await app.vault.adapter.mkdir(dir)
      await app.vault.adapter.write(`${dir}/train.md`, '---\nid: train\ntype: place\nname: Train\n---\n')
    }, `${PROJECT}/places`)
    await addFrontmatterLines(`${BOARD}/notes/leaves-the-west-behind.md`, 'title', 'places:\n  - train')
    await toolbar('Calendar view')
    await browser.waitUntil(async () => (await count('.zyx-cal-item')) === 3, { timeoutMsg: 'the dated cards are not on the calendar' })
    await command('toggle-filters')
    await clickText(`${ACTIVE} .filter-select-btn`, 'Place: All ▾')
    await clickText(`${ACTIVE} .filter-check`, '📍 Train')
    await browser.waitUntil(async () => (await count('.zyx-cal-item')) === 2, { timeoutMsg: 'the card in the place is still shown' })
    await clickText(`${ACTIVE} .filter-popover-actions button`, 'Clear')
    await clickText(`${ACTIVE} .filter-check`, '📍 Train')
    await browser.waitUntil(async () => (await count('.zyx-cal-item')) === 1, { timeoutMsg: 'not only the card in the place is shown' })
    expect(await browser.$(`${ACTIVE} .zyx-cal-item`).getText()).toContain('Leaves the West behind')
    // The cards without a date are filtered too.
    expect(await count('.zyx-cal-tray-label')).toBe(0)
    await clickText(`${ACTIVE} .board-filter-bar .chip`, 'Clear filters ✕')
    await browser.waitUntil(async () => (await count('.zyx-cal-item')) === 3, { timeoutMsg: 'the cards did not come back' })
    await command('toggle-filters')
    await toolbar('Back to the grid')
  })

  // #61: editing on the calendar view.
  const COACH = `${BOARD}/notes/sends-his-own-coach.md`
  const read = async (p: string): Promise<string> => (await readVaultFile(p)) ?? ''

  it('drags a card in time and saves Gregorian years, same length (#61)', async function () {
    await toolbar('Calendar view')
    await browser.waitUntil(async () => (await count('.zyx-cal-item')) === 3, { timeoutMsg: 'the dated cards are not on the calendar' })
    await afterOwnWrite()
    // Marked just before the drag, and again if a redraw replaced it: every redraw makes new bars.
    await browser.waitUntil(
      () =>
        browser.execute(() => {
          const found = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .zyx-cal-item.is-bar')].find((e) => e.innerText.includes('Sends his own coach'))
          const settled = found?.dataset.e2e === 'coach'
          found?.setAttribute('data-e2e', 'coach')
          return settled
        }),
      { timeoutMsg: 'no bar for "Sends his own coach"', interval: 300 }
    )
    const bar = browser.$('[data-e2e="coach"]')
    await browser.action('pointer').move({ origin: bar }).down().move({ origin: 'pointer', x: 120, y: 0, duration: 200 }).up().perform()
    // AD years are saved as text, so YAML may quote them: date: "1910".
    await browser.waitUntil(async () => !/^date: "?1893"?$/m.test(await read(COACH)), { timeoutMsg: 'the dragged date was not saved' })
    const text = await read(COACH)
    const date = Number(/^date: "?(\d+)"?$/m.exec(text)?.[1])
    const end = Number(/^end: "?(\d+)"?$/m.exec(text)?.[1])
    // The drag's direction and size are unit-tested (calendar-edit, ui-smoke). A real
    // pointer can land a little off, so here: a real drag saves new Gregorian dates,
    // keeping the card's length.
    expect(date).not.toBe(1893)
    expect(end - date).toBe(4)
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/calendar-dragged.png`)
  })

  it('makes a card dated where an empty spot is clicked (#61)', async function () {
    const track = browser.$('.workspace-leaf.mod-active .zyx-cal-line:not(.is-calendar-row) .zyx-cal-track.is-editable')
    await track.waitForDisplayed()
    await track.click({ x: 0, y: 0 })
    const title = browser.$('.modal-container .zyx-date-form input[type="text"]')
    await title.waitForDisplayed()
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/calendar-new-card.png`)
    await title.setValue('Made on the calendar')
    await browser.keys('Enter')
    await browser.$('.modal-container').waitForExist({ reverse: true })
    await browser.waitUntil(async () => (await count('.zyx-cal-item')) === 4, { timeoutMsg: 'the new card is not on the calendar' })
    const made = await browser.executeObsidian(async ({ app }, dir) => {
      for (const f of (await app.vault.adapter.list(dir)).files) {
        const t = await app.vault.adapter.read(f)
        if (t.includes('title: Made on the calendar')) return t
      }
      return ''
    }, `${BOARD}/notes`)
    expect(made).toMatch(/^date: "?\d+"?$/m)
    await toolbar('Back to the grid')
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
