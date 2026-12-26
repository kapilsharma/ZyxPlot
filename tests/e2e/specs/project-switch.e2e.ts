import { browser, expect } from '@wdio/globals'
import { clickCard, freshStart, zyxErrors } from '../helpers'

/**
 * #157: a second project opened from the note tab Zyx Plot put beside a board
 * (its `.zyxp` file clicked in the file explorer, which opens it in that tab).
 * Zyx Plot works on one project at a time: the new project takes over the
 * board's tab, the side tab closes, and the new board's notes open beside it,
 * not over it.
 */
describe('Opening another project from the side note', function () {
  /** Every tab in the main area: its view type and, for a board, its project. */
  const tabs = (): Promise<{ type: string; root: string | null }[]> =>
    browser.executeObsidian(({ app }) => {
      const out: { type: string; root: string | null }[] = []
      app.workspace.iterateAllLeaves((l) => {
        if (l.getRoot() !== app.workspace.rootSplit) return
        out.push({ type: l.view.getViewType(), root: (l.view as unknown as { root?: string | null }).root ?? null })
      })
      return out
    })

  /** The first card title on the board shown, to click. */
  const firstCard = (): Promise<string> =>
    browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-card .card-title')!.innerText.split('\n')[0].trim())

  before(async function () {
    await freshStart()
    // A second project in the vault, the built-in example, with its link file.
    await browser.executeObsidian(async ({ app, plugins }) => {
      await (plugins.zyxPlot as unknown as { createExample(parent: string): Promise<string | null> }).createExample('')
      app.workspace.iterateAllLeaves((l) => {
        if (l.getRoot() === app.workspace.rootSplit) l.detach()
      })
      plugins.zyxPlot.prefs.boardNoteView = 'panel'
      await (plugins.zyxPlot as unknown as { open(root: string): Promise<void> }).open('Dracula')
    })
    await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
  })

  after(async function () {
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'tab'
    })
  })

  it('a card’s note opens beside the Dracula board', async function () {
    await clickCard(await firstCard())
    await browser.waitUntil(async () => (await tabs()).some((t) => t.type === 'markdown'), { timeoutMsg: 'no side note opened' })
  })

  it('the other project’s .zyxp opened in that side tab takes over the board’s tab, and the side tab closes', async function () {
    // What a click in the file explorer does: open the file in the active tab, the side note.
    await browser.executeObsidian(async ({ app }) => {
      const side = app.workspace.getLeavesOfType('markdown')[0]
      app.workspace.setActiveLeaf(side, { focus: true })
      await side.openFile(app.vault.getFileByPath('Zyx Stories.zyxp')!)
    })
    await browser.waitUntil(
      async () => {
        const t = await tabs()
        return t.length === 1 && t[0].type === 'zyx-plot-board' && t[0].root === 'Zyx Stories'
      },
      { timeoutMsg: 'the new project did not take over the board’s tab, alone' }
    )
    await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
  })

  it('its notes then open beside the new board, not over it', async function () {
    await clickCard(await firstCard())
    await browser.waitUntil(
      async () => {
        const t = await tabs()
        return t.some((x) => x.type === 'markdown') && t.some((x) => x.type === 'zyx-plot-board' && x.root === 'Zyx Stories')
      },
      { timeoutMsg: 'the note replaced the board, or did not open' }
    )
    expect((await tabs()).length).toBe(2)
  })

  it('logs no Zyx Plot errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
