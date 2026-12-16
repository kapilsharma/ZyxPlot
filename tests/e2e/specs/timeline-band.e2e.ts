import { browser, expect } from '@wdio/globals'
import { PROJECT, freshStart, openBoard, zyxErrors } from '../helpers'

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
    await addLines(`${BOARD}/characters/the-three-women.md`, 'rowKind: plot\ncalendarRow: true')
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

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
