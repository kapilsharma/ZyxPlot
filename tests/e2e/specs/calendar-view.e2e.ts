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

/** Pick an item from the board's show/hide menu (#72). */
async function showMenu(item: string): Promise<void> {
  await toolbar('Show or hide rows')
  await browser.waitUntil(
    () =>
      browser.execute((title) => {
        const entry = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((e) => e.querySelector('.menu-item-title')?.textContent?.trim() === title)
        entry?.click()
        return !!entry
      }, item),
    { timeoutMsg: `no menu item "${item}"` }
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
    await addLines(`${PROJECT}/characters/the-three-women.md`, 'colour', 'rowKind: plot\ncalendarRow: true')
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

  // #61: editing on the calendar view.
  const COACH = `${BOARD}/notes/sends-his-own-coach.md`
  const read = (p: string): Promise<string> => browser.executeObsidian(async ({ app }, path) => app.vault.adapter.read(path), p)

  it('drags a card in time and saves Gregorian years, same length (#61)', async function () {
    await toolbar('Calendar view')
    await browser.execute(() => {
      const bar = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .zyx-cal-item.is-bar')].find((e) => e.innerText.includes('Sends his own coach'))
      bar?.setAttribute('data-e2e', 'coach')
    })
    const bar = browser.$('[data-e2e="coach"]')
    await bar.waitForDisplayed()
    // A change within 2.5 s of Zyx Plot's own save is taken as that save coming back.
    await browser.pause(3000)
    await browser.action('pointer').move({ origin: bar }).down().move({ origin: 'pointer', x: 120, y: 0, duration: 200 }).up().perform()
    // AD years are saved as text, so YAML may quote them: date: "1910".
    await browser.waitUntil(async () => !/^date: "?1893"?$/m.test(await read(COACH)), { timeoutMsg: 'the dragged date was not saved' })
    const text = await read(COACH)
    const date = Number(/^date: "?(\d+)"?$/m.exec(text)?.[1])
    const end = Number(/^end: "?(\d+)"?$/m.exec(text)?.[1])
    // The drag's direction and size are unit-tested (calendar-edit, ui-smoke). With several
    // Obsidian windows running at once the real pointer can land off by a little, so
    // here: a real drag saves new Gregorian dates, keeping the card's length.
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
