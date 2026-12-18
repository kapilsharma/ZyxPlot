import { browser, expect } from '@wdio/globals'
import { PROJECT, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const BOARD = `${PROJECT}/boards/dracula`
const SHOTS = process.env.E2E_SHOTS

/** Add frontmatter lines after a character's `colour:`. */
async function addLines(path: string, lines: string): Promise<void> {
  await browser.executeObsidian(
    async ({ app }, p, extra) => {
      const text = await app.vault.adapter.read(p)
      await app.vault.adapter.write(p, text.replace(/^(colour: .*)$/m, `$1\n${extra}`))
    },
    path,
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

/** Click a menu item by its title, once the menu is open. */
async function menuItem(title: string): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute((t) => {
        const e = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((x) => x.querySelector('.menu-item-title')?.textContent?.trim() === t)
        e?.click()
        return !!e
      }, title),
    { timeoutMsg: `no menu item "${title}"` }
  )
}

/** Type a date into the open Date form and save it. */
async function saveDate(date: string): Promise<void> {
  await browser.waitUntil(() => browser.execute(() => !!document.querySelector('.modal.zyx-date-form input[type="text"]')), { timeoutMsg: 'no Date form' })
  await browser.execute((d) => {
    const input = document.querySelector<HTMLInputElement>('.modal.zyx-date-form input[type="text"]')!
    input.value = d
    input.dispatchEvent(new Event('input', { bubbles: true }))
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal.zyx-date-form button')].find((b) => b.textContent === 'Save date')!.click()
  }, date)
}

const datesCells = (): Promise<{ text: string; derived: boolean }[]> =>
  browser.execute(() => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .dates-cell')].map((c) => ({ text: c.innerText.trim(), derived: c.classList.contains('derived') })))

/** What the grid shows for the band: where its rows sit, and how its bars look. */
const bandState = (): Promise<{ bandRows: number[]; otherRows: number[]; msRow: number | null; bars: { h: number; w: number; bg: string; border: string; lines: number }[] }> =>
  browser.execute(() => {
    const grid = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-grid')!
    const top = (e: Element): number => e.getBoundingClientRect().top
    const left = (e: Element): number => e.getBoundingClientRect().left
    const swapped = grid.classList.contains('swapped')
    const pos = swapped ? left : top
    const ms = grid.querySelector('.manuscript-head')
    return {
      bandRows: [...grid.querySelectorAll('.row-head.band-head')].map(pos),
      otherRows: [...grid.querySelectorAll('.row-head[data-rowid]:not(.band-head):not(.manuscript-head)')].map(pos),
      msRow: ms ? pos(ms) : null,
      bars: [...grid.querySelectorAll<HTMLElement>('.board-card.band-card')].map((b) => {
        const cs = getComputedStyle(b)
        const r = b.getBoundingClientRect()
        const title = b.querySelector<HTMLElement>('.card-title')!
        return { h: r.height, w: r.width, bg: cs.backgroundColor, border: cs.borderTopColor, lines: Math.round(title.getBoundingClientRect()[swapped ? 'width' : 'height'] / parseFloat(getComputedStyle(title).lineHeight)) }
      })
    }
  })

/** The timeline band (#71): calendar rows drawn thin, as solid bars, above the Manuscript row. */
describe('Timeline band', function () {
  before(async function () {
    await freshStart()
    await addLines(`${PROJECT}/characters/the-three-women.md`, 'rowKind: plot\ncalendarRow: true')
    await openBoard()
  })

  it('draws calendar rows thin, at the top, their cards as solid bars', async function () {
    await browser.waitUntil(async () => (await bandState()).bars.length > 0, { timeoutMsg: 'no bars on the board' })
    const s = await bandState()
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/timeline-band.png`)
    expect(s.bandRows).toHaveLength(1)
    for (const other of s.otherRows) expect(s.bandRows[0]).toBeLessThan(other)
    if (s.msRow !== null) expect(s.bandRows[0]).toBeLessThan(s.msRow)
    for (const bar of s.bars) {
      expect(bar.h).toBeLessThan(26)
      expect(bar.bg).toBe(bar.border)
      expect(bar.lines).toBe(1)
    }
  })

  it('turns the band sideways on a swapped board', async function () {
    await toolbar('Swap rows and columns')
    await browser.waitUntil(async () => !!(await browser.$('.workspace-leaf.mod-active .board-grid.swapped').isExisting()), { timeoutMsg: 'not swapped' })
    const s = await bandState()
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/timeline-band-swapped.png`)
    for (const other of s.otherRows) expect(s.bandRows[0]).toBeLessThan(other)
    for (const bar of s.bars) expect(bar.w).toBeLessThan(40)
    await toolbar('Show characters as rows again')
    await browser.waitUntil(async () => !(await browser.$('.workspace-leaf.mod-active .board-grid.swapped').isExisting()), { timeoutMsg: 'not swapped back' })
  })

  it('hides and shows the band from the show/hide menu (#72)', async function () {
    await toolbar('Show or hide rows')
    const items = (): Promise<{ title: string; checked: boolean; label: boolean }[]> =>
      browser.execute(() =>
        [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].map((e) => ({
          title: e.querySelector('.menu-item-title')?.textContent?.trim() ?? '',
          checked: !!e.querySelector('.menu-item-icon svg'),
          label: e.classList.contains('is-label')
        }))
      )
    await browser.waitUntil(async () => (await items()).length > 0, { timeoutMsg: 'no show/hide menu' })
    const menu = await items()
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/show-menu.png`)
    expect(menu.find((i) => i.title === 'Timeline band')?.label).toBe(true)
    expect(menu.find((i) => i.title === 'Calendar rows')?.checked).toBe(true)
    await browser.execute(() => [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((e) => e.textContent?.trim() === 'Calendar rows')!.click())
    await browser.waitUntil(async () => (await bandState()).bandRows.length === 0, { timeoutMsg: 'the band stayed' })
    const marked = await browser.execute(() => document.querySelector('.workspace-leaf.mod-active .zyx-show-menu')?.classList.contains('is-active'))
    expect(marked).toBe(true)
    await toolbar('Show or hide rows (some are hidden)')
    await browser.waitUntil(
      () => browser.execute(() => {
        const e = [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((x) => x.textContent?.trim() === 'Calendar rows')
        e?.click()
        return !!e
      }),
      { timeoutMsg: 'no Calendar rows item' }
    )
    await browser.waitUntil(async () => (await bandState()).bandRows.length === 1, { timeoutMsg: 'the band did not come back' })
  })

  // #73: dates on columns, and the Dates row.
  const CH1 = `${BOARD}/timeline/ch01-the-borgo-pass.md`
  const CH2 = `${BOARD}/timeline/ch02-enter-freely.md`

  it('sets a column’s dates from its header menu, saved Gregorian in its file (#73)', async function () {
    expect(await browser.$('.workspace-leaf.mod-active .dates-head').isExisting()).toBe(false)
    await browser.execute(() => {
      const head = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .col-head')].find((h) => h.innerText.includes('The Borgo Pass'))!
      const r = head.getBoundingClientRect()
      head.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }))
    })
    await menuItem('Set date…')
    await saveDate('1893')
    await browser.waitUntil(async () => /^date: ["']?1893["']?$/m.test((await readVaultFile(CH1)) ?? ''), { timeoutMsg: 'the date was not saved in the column file' })
    // The note body stays.
    expect(await readVaultFile(CH1)).toContain('Harker travels')
    await browser.waitUntil(async () => (await datesCells()).some((c) => c.text === '1893'), { timeoutMsg: 'no Dates row' })
  })

  it('sets the next column’s dates from its Dates cell, and spans the group (#73)', async function () {
    await browser.execute(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .dates-cell')]
      cells[1].click()
    })
    await saveDate('1893')
    await browser.waitUntil(async () => /^date: ["']?1893["']?$/m.test((await readVaultFile(CH2)) ?? ''), { timeoutMsg: 'the second date was not saved' })
    await browser.waitUntil(async () => (await datesCells()).filter((c) => c.text === '1893').length === 2, { timeoutMsg: 'the second date is not shown' })
    // The part above them spans them, as its hover tip says.
    const tip = await browser.execute(() => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .col-group-head')].find((h) => h.innerText.includes('Part One'))?.title ?? '')
    expect(tip).toContain("From its columns' dates")
    expect(tip).toContain('Gregorian: 1893')
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/dates-row.png`)
  })

  it('hides the Dates row from the show/hide menu, and shows it again (#73)', async function () {
    await toolbar('Show or hide rows')
    await menuItem('Dates row')
    await browser.waitUntil(async () => !(await browser.$('.workspace-leaf.mod-active .dates-head').isExisting()), { timeoutMsg: 'the Dates row stayed' })
    await toolbar('Show or hide rows')
    await menuItem('Dates row')
    await browser.waitUntil(async () => await browser.$('.workspace-leaf.mod-active .dates-head').isExisting(), { timeoutMsg: 'the Dates row did not come back' })
  })

  it('dates a column group from its header, and shows the saved dates next time (#73)', async function () {
    const PART = `${BOARD}/colgroups/part-one-castle-dracula.md`
    const openGroupMenu = (): Promise<void> =>
      browser.execute(() => {
        const head = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .col-group-head')].find((h) => h.innerText.includes('Part One'))!
        const r = head.getBoundingClientRect()
        head.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + 5 }))
      })
    await openGroupMenu()
    await menuItem('Set date…')
    await saveDate('1890')
    await browser.waitUntil(async () => /^date: ["']?1890["']?$/m.test((await readVaultFile(PART)) ?? ''), { timeoutMsg: 'the group date was not saved' })
    // Its own date now, not one worked out from its columns.
    await browser.waitUntil(
      async () => !(await browser.execute(() => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .col-group-head')].find((h) => h.innerText.includes('Part One'))?.title ?? '')).includes("From its columns'"),
      { timeoutMsg: 'the group still shows its columns’ span' }
    )
    // Opened again, the form shows what was saved.
    await openGroupMenu()
    await menuItem('Date…')
    await browser.waitUntil(() => browser.execute(() => document.querySelector<HTMLInputElement>('.modal.zyx-date-form input[type="text"]')?.value === '1890'), { timeoutMsg: 'the form did not show the saved date' })
    await browser.execute(() => [...document.querySelectorAll<HTMLButtonElement>('.modal.zyx-date-form button')].find((b) => b.textContent === 'Cancel')!.click())
  })

  it('draws the Dates row as a thin column on a swapped board (#73)', async function () {
    await toolbar('Swap rows and columns')
    await browser.waitUntil(async () => (await datesCells()).length > 0 && (await browser.$('.workspace-leaf.mod-active .board-grid.swapped').isExisting()), { timeoutMsg: 'not swapped' })
    const w = await browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .dates-cell')!.getBoundingClientRect().width)
    expect(w).toBeLessThan(40)
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/dates-row-swapped.png`)
    await toolbar('Show characters as rows again')
  })

  // #74: bars that start and end inside a column.
  const BOARD_FILE = `${BOARD}/board.json`
  const womenCard = async (): Promise<Record<string, unknown> | undefined> => {
    const board = JSON.parse((await readVaultFile(BOARD_FILE)) ?? '{}') as { cards: Record<string, unknown>[] }
    return board.cards.find((c) => c.rowId === 'the-three-women')
  }

  it('drags a bar’s start part-way into its column, snapping to tenths (#74)', async function () {
    // A change within 2.5 s of Zyx Plot's own save is taken as that save coming back.
    await browser.pause(3000)
    await browser.execute(() => {
      const bar = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-card.band-card')!
      const handle = bar.querySelector<HTMLElement>('.resize-handle.left')!
      const head = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .col-head')].find((h) => h.innerText.includes('The Castle Closes'))!
      const col = head.getBoundingClientRect()
      const y = bar.getBoundingClientRect().top + 5
      const at = (x: number): PointerEventInit => ({ bubbles: true, clientX: x, clientY: y, pointerId: 1 })
      handle.dispatchEvent(new PointerEvent('pointerdown', at(col.left + 2)))
      window.dispatchEvent(new PointerEvent('pointermove', at(col.left + col.width * 0.42)))
      window.dispatchEvent(new PointerEvent('pointerup', at(col.left + col.width * 0.42)))
    })
    await browser.waitUntil(async () => (await womenCard())?.startAt === 40, { timeoutMsg: 'startAt was not saved as 40' })
    const inset = await browser.execute(() => {
      const bar = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-card.band-card')!
      const head = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .col-head')].find((h) => h.innerText.includes('The Castle Closes'))!
      return { bar: bar.getBoundingClientRect().left, col: head.getBoundingClientRect().left, width: head.getBoundingClientRect().width }
    })
    expect(Math.abs(inset.bar - inset.col - inset.width * 0.4)).toBeLessThan(3)
  })

  it('sets where a bar ends with Position… (#74)', async function () {
    await browser.execute(() => {
      const bar = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-card.band-card')!
      const r = bar.getBoundingClientRect()
      bar.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }))
    })
    await menuItem('Position…')
    await browser.waitUntil(() => browser.execute(() => !!document.querySelector('.modal.zyx-position-form select.zyx-position-end')), { timeoutMsg: 'no Position form' })
    const shownStart = await browser.execute(() => document.querySelector<HTMLSelectElement>('.modal.zyx-position-form select.zyx-position-start')!.value)
    expect(shownStart).toBe('40')
    await browser.execute(() => {
      const end = document.querySelector<HTMLSelectElement>('.modal.zyx-position-form select.zyx-position-end')!
      end.value = '80'
      end.dispatchEvent(new Event('change', { bubbles: true }))
      ;[...document.querySelectorAll<HTMLButtonElement>('.modal.zyx-position-form button')].find((b) => b.textContent === 'Save')!.click()
    })
    await browser.waitUntil(async () => (await womenCard())?.endAt === 80, { timeoutMsg: 'endAt was not saved as 80' })
    expect((await womenCard())?.startAt).toBe(40)
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/bar-insets.png`)
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
