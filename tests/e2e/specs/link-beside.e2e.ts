import { browser, expect } from '@wdio/globals'
import { freshStart, openBoard, zyxErrors } from '../helpers'

/**
 * #148: writing beside the board. A link followed in a note while the project's
 * board is open in another tab uses that board: it scrolls to the card and marks
 * it, its row name and its column headers; the note's tab opens the card's note.
 * No second board opens.
 */
describe('A link followed beside the open board', function () {
  before(async function () {
    await freshStart()
    await openBoard()
    // A note of the author's, open in a split beside the board, holding links.
    await browser.executeObsidian(async ({ app }) => {
      const file = await app.vault.create('Writing.md', 'See [[Dracula.zyxp#Dracula#card:A night too late]].\n')
      const leaf = app.workspace.getLeaf('split', 'vertical')
      await leaf.openFile(file)
      app.workspace.setActiveLeaf(leaf, { focus: true })
    })
  })

  /** Follow a link the way a click in the active note does: in that note's tab. */
  const follow = async (linktext: string): Promise<void> => {
    await browser.executeObsidian(({ app }, t) => app.workspace.openLinkText(t, 'Writing.md', false), linktext)
  }

  const state = (): Promise<{ boards: number; activeFile: string | null; selected: string[]; rowHead: string[]; colHead: string[] }> =>
    browser.executeObsidian(({ app }) => {
      const boards = app.workspace.getLeavesOfType('zyx-plot-board')
      const el = boards[0]?.view.containerEl
      const texts = (sel: string) => [...(el?.querySelectorAll<HTMLElement>(sel) ?? [])].map((e) => e.innerText.trim())
      return {
        boards: boards.length,
        activeFile: app.workspace.getActiveFile()?.path ?? null,
        selected: texts('.board-card.zyx-selected'),
        rowHead: texts('.row-head.zyx-selected-head'),
        colHead: texts('.col-head.zyx-selected-head')
      }
    })

  it('a card link opens the card’s note where the link was, and the board beside it shows the card', async function () {
    await follow('Dracula.zyxp#Dracula#card:A night too late')
    await browser.waitUntil(async () => (await state()).activeFile?.endsWith('notes/a-night-too-late.md') ?? false, {
      timeoutMsg: 'the card’s note did not open in the link’s tab'
    })
    const s = await state()
    expect(s.boards).toBe(1)
    expect(s.selected.join(' ')).toContain('A night too late')
    expect(s.rowHead).toHaveLength(1)
    expect(s.colHead.length).toBeGreaterThan(0)
  })

  // #151: scrolled under the sticky row names, the selected card goes behind them.
  it('the selected card slides under the row names when the board scrolls', async function () {
    await browser.executeObsidian(({ app }) => {
      const el = app.workspace.getLeavesOfType('zyx-plot-board')[0].view.containerEl
      const scroll = el.querySelector<HTMLElement>('.board-scroll')!
      const card = el.querySelector<HTMLElement>('.board-card.zyx-selected')!
      const headRight = el.querySelector<HTMLElement>('.row-head')!.getBoundingClientRect().right
      // Put the card's left edge 60px under the row names.
      scroll.scrollLeft += card.getBoundingClientRect().left - (headRight - 60)
    })
    await browser.pause(400)
    const onTop = await browser.executeObsidian(({ app }) => {
      const el = app.workspace.getLeavesOfType('zyx-plot-board')[0].view.containerEl
      const card = el.querySelector<HTMLElement>('.board-card.zyx-selected')!.getBoundingClientRect()
      const headRight = el.querySelector<HTMLElement>('.row-head')!.getBoundingClientRect().right
      const hit = document.elementFromPoint(headRight - 20, card.top + card.height / 2) as HTMLElement | null
      return { underHead: card.left < headRight - 20, rowHead: !!hit?.closest('.row-head'), card: !!hit?.closest('.board-card') }
    })
    expect(onTop).toEqual({ underHead: true, rowHead: true, card: false })
  })

  it('the selection follows the note being edited, and clears for a note not on the board', async function () {
    await browser.executeObsidian(async ({ app }) => {
      const file = app.vault.getFileByPath('Writing.md')!
      await app.workspace.getLeaf(false).openFile(file)
    })
    await browser.waitUntil(async () => (await state()).selected.length === 0, { timeoutMsg: 'the selection was not cleared' })
    expect((await state()).rowHead).toEqual([])
  })

  it('a link to the project only switches the open board, and the note’s tab goes back', async function () {
    await follow('Dracula.zyxp')
    await browser.waitUntil(async () => (await state()).activeFile === 'Writing.md', { timeoutMsg: 'the note’s tab did not go back' })
    expect((await state()).boards).toBe(1)
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
