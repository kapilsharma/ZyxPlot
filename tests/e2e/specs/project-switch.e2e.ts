import { browser, expect } from '@wdio/globals'
import { clickCard, freshStart, zyxErrors } from '../helpers'

/**
 * #157, #165: a second project opened from the note tab Zyx Plot put beside a
 * board (its `.zyxp` file clicked in the file explorer, which opens it in that
 * tab). Several projects can be open (#161): the new project opens in a new
 * main tab beside the first board, which stays; the side tab closes; the new
 * board's notes open beside it, not over it; and the one side note then
 * follows whichever board a card is clicked on.
 */
describe('Opening another project from the side note', function () {
  /** Every tab in the main area: its view type, for a board its project, for a note its file. */
  const tabs = (): Promise<{ type: string; root: string | null; file: string | null }[]> =>
    browser.executeObsidian(({ app }) => {
      const out: { type: string; root: string | null; file: string | null }[] = []
      app.workspace.iterateAllLeaves((l) => {
        if (l.getRoot() !== app.workspace.rootSplit) return
        const v = l.view as unknown as { root?: string | null; file?: { path: string } | null }
        out.push({ type: l.view.getViewType(), root: v.root ?? null, file: v.file?.path ?? null })
      })
      return out
    })
  const boardsOf = async (): Promise<string[]> =>
    (await tabs())
      .filter((t) => t.type === 'zyx-plot-board')
      .map((t) => t.root ?? '')
      .sort()
  const notes = async (): Promise<string[]> => (await tabs()).filter((t) => t.type === 'markdown').map((t) => t.file ?? '')

  /** Make the board tab of `root` the active one. */
  const showBoard = (root: string): Promise<void> =>
    browser.executeObsidian(({ app }, r) => {
      const leaf = app.workspace.getLeavesOfType('zyx-plot-board').find((l) => (l.view as unknown as { root: string }).root === r)!
      app.workspace.setActiveLeaf(leaf, { focus: true })
    }, root)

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

  it('the other project’s .zyxp opened in that side tab opens in a new main tab; the first board stays, the side tab closes', async function () {
    // What a click in the file explorer does: open the file in the active tab, the side note.
    await browser.executeObsidian(async ({ app }) => {
      const side = app.workspace.getLeavesOfType('markdown')[0]
      app.workspace.setActiveLeaf(side, { focus: true })
      await side.openFile(app.vault.getFileByPath('Zyx Stories.zyxp')!)
    })
    await browser.waitUntil(
      async () => {
        const t = await tabs()
        return t.length === 2 && (await boardsOf()).join() === 'Dracula,Zyx Stories'
      },
      { timeoutMsg: 'expected the Dracula board and a new Zyx Stories board, and nothing else' }
    )
    // The new board is in front, in the first board's tab group, not the side pane.
    const placed = await browser.executeObsidian(({ app }) => {
      const [dracula, zyx] = ['Dracula', 'Zyx Stories'].map(
        (r) => app.workspace.getLeavesOfType('zyx-plot-board').find((l) => (l.view as unknown as { root: string }).root === r)!
      )
      return { sameGroup: dracula.parent === zyx.parent, zyxActive: app.workspace.getMostRecentLeaf() === zyx }
    })
    expect(placed).toEqual({ sameGroup: true, zyxActive: true })
    await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
  })

  it('its notes then open beside the new board, not over it', async function () {
    await clickCard(await firstCard())
    await browser.waitUntil(
      async () => (await notes()).some((f) => f.startsWith('Zyx Stories/')) && (await boardsOf()).join() === 'Dracula,Zyx Stories',
      { timeoutMsg: 'the note replaced a board, or did not open' }
    )
    expect((await tabs()).length).toBe(3)
  })

  it('a card on the first board then reuses the one side note (#165)', async function () {
    await showBoard('Dracula')
    await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
    await clickCard(await firstCard())
    await browser.waitUntil(async () => (await notes()).join().startsWith('Dracula/'), { timeoutMsg: 'the side note did not move to the Dracula card' })
    expect(await notes()).toHaveLength(1)
    expect(await boardsOf()).toEqual(['Dracula', 'Zyx Stories'])
  })

  it('logs no Zyx Plot errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
