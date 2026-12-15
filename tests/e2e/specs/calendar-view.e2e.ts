import { browser, expect } from '@wdio/globals'
import { PROJECT, freshStart, openBoard, zyxErrors } from '../helpers'

const BOARD = `${PROJECT}/boards/dracula`
const SHOTS = process.env.E2E_SHOTS

/** Add frontmatter lines after a note's `title:` (or a character's `colour:`). */
async function addLines(path: string, after: 'title' | 'colour', lines: string): Promise<void> {
  await browser.executeObsidian(
    async ({ app }, p, key, extra) => {
      const text = await app.vault.adapter.read(p)
      await app.vault.adapter.write(p, text.replace(new RegExp(`^(${key}: .*)$`, 'm'), `$1\n${extra}`))
    },
    path,
    after,
    lines
  )
}

/** Click a board toolbar button whose tooltip starts with `title`. */
async function toolbar(title: string): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute((t) => {
        const b = [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .board-toolbar button')].find((x) => x.title.startsWith(t))
        b?.click()
        return !!b
      }, title),
    { timeoutMsg: `no toolbar button "${title}"` }
  )
}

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
    await addLines(`${BOARD}/notes/leaves-the-west-behind.md`, 'title', 'date: 1893')
    await addLines(`${BOARD}/notes/sends-his-own-coach.md`, 'title', 'date: 1893\nend: 1897')
    await addLines(`${BOARD}/notes/three-women-in-the-disused-room.md`, 'title', 'date: 1890\nend: 1900')
    await addLines(`${BOARD}/characters/the-three-women.md`, 'colour', 'rowKind: plot\ncalendarRow: true')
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
    await toolbar('Hide calendar rows')
    await browser.waitUntil(async () => (await count('.zyx-cal-pinned')) === 0, { timeoutMsg: 'the calendar row stayed' })
    await toolbar('Show calendar rows')
    await browser.waitUntil(async () => (await count('.zyx-cal-pinned')) === 1, { timeoutMsg: 'the calendar row did not come back' })
    await toolbar('Back to the grid')
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
