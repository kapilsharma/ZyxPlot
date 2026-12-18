import { browser, expect } from '@wdio/globals'
import { PROJECT, clickEmptyCell, command, freshStart, openBoard, readVaultFile, waitForText, zyxErrors } from '../helpers'

const BOARD_JSON = `${PROJECT}/boards/dracula/board.json`

/** Where to save screenshots, when E2E_SHOTS names a folder. */
const SHOTS = process.env.E2E_SHOTS

/** Whether the active board is drawn swapped. */
const swapped = (): Promise<boolean> => browser.execute(() => !!document.querySelector('.workspace-leaf.mod-active .board-grid.swapped'))

/** A card on the active board, as the store has it. */
async function storedCard(title: string): Promise<{ id: string; rowId: string; colStart: string; colEnd: string } | null> {
  return browser.executeObsidian(({ plugins }, t) => {
    const data = plugins.zyxPlot.store?.board(null)
    const note = data?.notes.find((n) => n.title === t)
    const card = note && data!.board.cards.find((c) => c.noteUid === note.uid)
    return card ? { id: card.id, rowId: card.rowId, colStart: card.colStart, colEnd: card.colEnd } : null
  }, title)
}

/** Chapters as rows, characters as columns (#42, phase 1 of #40). */
describe('Swapping rows and columns', function () {
  let boardJson: string | null = null

  before(async function () {
    await freshStart()
    await openBoard()
    boardJson = await readVaultFile(BOARD_JSON)
  })

  it('swaps the board with the command, without touching the project', async function () {
    await command('swap-rows-columns')
    await browser.waitUntil(swapped, { timeoutMsg: 'the board did not swap' })
    const saved = await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.prefs.swappedBoards)
    expect(saved).toEqual(['Dracula::dracula'])
    // A view setting: the board's file is untouched.
    expect(await readVaultFile(BOARD_JSON)).toBe(boardJson)
  })

  it('draws characters across the top and chapters down the side', async function () {
    const shape = await browser.execute(() => {
      const leaf = document.querySelector('.workspace-leaf.mod-active')!
      const heads = [...leaf.querySelectorAll<HTMLElement>('.row-head[data-rowid]')].slice(0, 3).map((e) => e.getBoundingClientRect())
      const cols = [...leaf.querySelectorAll<HTMLElement>('.col-head')].slice(0, 3).map((e) => e.getBoundingClientRect())
      const card = leaf.querySelector<HTMLElement>('.board-card')!.getBoundingClientRect()
      return {
        headsInARow: heads.every((r) => Math.abs(r.top - heads[0].top) < 1) && heads[1].left > heads[0].left,
        chaptersInAColumn: cols.every((r) => Math.abs(r.left - cols[0].left) < 1) && cols[1].top > cols[0].top,
        cardBelowHeads: card.top >= heads[0].bottom - 1,
        cardRightOfChapters: card.left >= cols[0].right - 1,
        cardWidth: Math.round(card.width)
      }
    })
    expect(shape).toEqual({ headsInARow: true, chaptersInAColumn: true, cardBelowHeads: true, cardRightOfChapters: true, cardWidth: 144 })
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/swapped.png`)
  })

  it('keeps the headers in place while scrolling', async function () {
    const stuck = await browser.execute(async () => {
      const leaf = document.querySelector('.workspace-leaf.mod-active')!
      const scroll = leaf.querySelector<HTMLElement>('.board-scroll')!
      const frame = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      // The character names sit at the top, the chapter names just right of the group bands.
      const headTop = (): number => leaf.querySelector<HTMLElement>('.row-head[data-rowid]')!.getBoundingClientRect().top
      const chapterLeft = (): number => leaf.querySelector<HTMLElement>('.col-head')!.getBoundingClientRect().left
      const before = { top: headTop(), left: chapterLeft() }
      scroll.scrollTop = 400
      scroll.scrollLeft = 300
      await frame()
      const result = { headAtTop: Math.abs(headTop() - before.top) < 2, chapterAtLeft: Math.abs(chapterLeft() - before.left) < 2 }
      scroll.scrollTop = 0
      scroll.scrollLeft = 0
      await frame()
      return result
    })
    expect(stuck).toEqual({ headAtTop: true, chapterAtLeft: true })
  })

  it('creates a card from an empty cell', async function () {
    await clickEmptyCell()
    const input = browser.$('.modal-container input[type="text"]')
    await input.waitForDisplayed()
    await input.setValue('A swapped card')
    await browser.keys('Enter')
    await browser.$('.modal-container').waitForExist({ reverse: true })
    await waitForText('.board-card', 'A swapped card')
    expect(await storedCard('A swapped card')).not.toBeNull()
  })

  it('stretches a card down over more chapters by dragging its bottom edge', async function () {
    const before = (await storedCard('A swapped card'))!
    expect(before.colEnd).toBe(before.colStart)
    await browser.execute(() => {
      const card = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card')].find((c) => c.innerText.includes('A swapped card'))!
      const handle = card.querySelector<HTMLElement>('.resize-handle.right')!
      const r = handle.getBoundingClientRect()
      const x = r.left + r.width / 2
      handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: r.top + 2 }))
      // Two chapter rows (66px each) further down.
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: r.top + 2 + 66 * 2 }))
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: r.top + 2 + 66 * 2 }))
    })
    await browser.waitUntil(async () => (await storedCard('A swapped card'))!.colEnd !== before.colEnd, { timeoutMsg: 'the span did not change' })
    const after = (await storedCard('A swapped card'))!
    expect(after.colStart).toBe(before.colStart)
    expect(after.rowId).toBe(before.rowId)
  })

  it('moves a card by dropping it on another character’s cell', async function () {
    const before = (await storedCard('A swapped card'))!
    const moved = await browser.execute((cardId, rowId) => {
      const cell = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .cell[data-row][data-col]')].find((c) => c.dataset.row !== rowId)
      if (!cell) return null
      const dt = new DataTransfer()
      dt.setData('text/plain', cardId)
      cell.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
      cell.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
      return cell.dataset.row!
    }, before.id, before.rowId)
    expect(moved).not.toBeNull()
    await browser.waitUntil(async () => (await storedCard('A swapped card'))!.rowId === moved, { timeoutMsg: 'the card did not move' })
  })

  it('goes to a linked card on a swapped board (#36)', async function () {
    await browser.executeObsidian(({ plugins }) =>
      plugins.zyxPlot.links.go('Dracula', { board: 'Dracula', item: { kind: 'card', name: 'A night too late' }, heading: '' }, null)
    )
    const card = browser.$('.workspace-leaf.mod-active .board-card.zyx-link-target')
    await card.waitForExist()
    expect(await swapped()).toBe(true)
    const inside = await browser.execute(() => {
      const leaf = document.querySelector('.workspace-leaf.mod-active')!
      const c = leaf.querySelector('.board-card.zyx-link-target')!.getBoundingClientRect()
      const s = leaf.querySelector('.board-scroll')!.getBoundingClientRect()
      const head = leaf.querySelector('.row-head[data-rowid]')!.getBoundingClientRect()
      const chapter = leaf.querySelector('.col-head')!.getBoundingClientRect()
      return { scrolled: leaf.querySelector('.board-scroll')!.scrollTop > 0, fits: c.top >= head.bottom - 1 && c.left >= chapter.right - 1 && c.right <= s.right + 1 && c.bottom <= s.bottom + 1 }
    })
    expect(inside).toEqual({ scrolled: true, fits: true })
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/swapped-link.png`)
  })

  it('makes a chapter row tall enough for an image card, and shows the image (#43)', async function () {
    // A small picture in the project's assets (one folder since schema 5), set on the first chapter's card.
    await browser.executeObsidian(async ({ app }) => {
      const png = Uint8Array.from(
        atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='),
        (c) => c.charCodeAt(0)
      )
      const dir = 'Dracula/assets'
      if (!(await app.vault.adapter.exists(dir))) await app.vault.createFolder(dir)
      await app.vault.createBinary(`${dir}/e2e.png`, png.buffer)
      const note = app.vault.getFileByPath('Dracula/boards/dracula/notes/leaves-the-west-behind.md')!
      await app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
        fm.image = 'assets/e2e.png'
      })
    })
    // Back to the top, where chapter 1's card is (the last test scrolled away from it).
    await browser.execute(() => {
      const scroll = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-scroll')!
      scroll.scrollTop = 0
      scroll.scrollLeft = 0
    })
    const card = browser.$('.workspace-leaf.mod-active .board-card.image-card')
    await card.waitForExist({ timeoutMsg: 'the image card was not drawn' })
    const fit = await browser.execute(() => {
      const leaf = document.querySelector('.workspace-leaf.mod-active')!
      const c = leaf.querySelector<HTMLElement>('.board-card.image-card')!.getBoundingClientRect()
      const img = leaf.querySelector<HTMLElement>('.board-card.image-card img')!.getBoundingClientRect()
      const row = [...leaf.querySelectorAll<HTMLElement>('.col-head')].find((h) => {
        const r = h.getBoundingClientRect()
        return r.top <= c.top && r.bottom >= c.bottom
      })!.getBoundingClientRect()
      return { rowTaller: row.height > 66, imageInside: img.top >= c.top && img.bottom <= c.bottom + 1, cardWidth: Math.round(c.width) }
    })
    expect(fit).toEqual({ rowTaller: true, imageInside: true, cardWidth: 144 })
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/swapped-image.png`)
  })

  it('grows a chapter row for an expanded card (#43)', async function () {
    const grown = await browser.execute(async () => {
      const leaf = document.querySelector('.workspace-leaf.mod-active')!
      const frame = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const button = leaf.querySelector<HTMLElement>('.board-card:not(.image-card) .card-expand')
      if (!button) return null
      const title = button.closest<HTMLElement>('.board-card')!.innerText.split('\n')[0]
      const find = (): HTMLElement => [...leaf.querySelectorAll<HTMLElement>('.board-card')].find((c) => c.innerText.startsWith(title))!
      const before = find().getBoundingClientRect().height
      button.click()
      await frame()
      await frame()
      const card = find()
      const r = card.getBoundingClientRect()
      const content = card.querySelector<HTMLElement>('.card-title')!.getBoundingClientRect()
      return { expanded: card.classList.contains('expanded'), taller: r.height > before, titleFits: content.bottom <= r.bottom + 1 }
    })
    expect(grown).toEqual({ expanded: true, taller: true, titleFits: true })
    // Collapse it again.
    await browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-card.expanded .card-expand')!.click())
  })

  it('resizes the chapter-name column by dragging its edge, saved in Zyx Plot (#43)', async function () {
    const widths = await browser.execute(async () => {
      const leaf = document.querySelector('.workspace-leaf.mod-active')!
      const frame = (): Promise<unknown> => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const width = (): number => Math.round(leaf.querySelector<HTMLElement>('.col-head')!.getBoundingClientRect().width)
      const before = width()
      const handle = leaf.querySelector<HTMLElement>('.header-resize')!
      const r = handle.getBoundingClientRect()
      const y = r.top + 100
      handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + 5, clientY: y }))
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + 65, clientY: y }))
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: r.left + 65, clientY: y }))
      await frame()
      await frame()
      return { before, after: width() }
    })
    expect(widths.after - widths.before).toBeGreaterThan(50)
    const saved = await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.prefs.swappedHeaderWidths)
    expect(Object.keys(saved)).toEqual(['Dracula::dracula'])
    // A view setting: the board's file and its row-header width are untouched.
    expect(await readVaultFile(BOARD_JSON)).not.toContain('"rowHeaderWidth"')
    // Double-click resets it.
    await browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .header-resize')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    await browser.waitUntil(async () => Object.keys(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.prefs.swappedHeaderWidths)).length === 0, {
      timeoutMsg: 'the width was not reset'
    })
  })

  it('swaps back with the toolbar button, leaving the board as it was', async function () {
    const before = await readVaultFile(BOARD_JSON)
    await browser.$('.workspace-leaf.mod-active .board-toolbar button[title^="Show characters as rows"]').click()
    await browser.waitUntil(async () => !(await swapped()), { timeoutMsg: 'the board did not swap back' })
    expect(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.prefs.swappedBoards)).toEqual([])
    expect(await readVaultFile(BOARD_JSON)).toBe(before)
    // Characters down the side again.
    const headsInAColumn = await browser.execute(() => {
      const heads = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .row-head[data-rowid]')].slice(0, 3).map((e) => e.getBoundingClientRect())
      return heads.every((r) => Math.abs(r.left - heads[0].left) < 1) && heads[1].top > heads[0].top
    })
    expect(headsInAColumn).toBe(true)
    await expect(browser.$('.workspace-leaf.mod-active .header-resize')).toExist()
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
