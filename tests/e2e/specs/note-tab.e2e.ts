import { browser, expect } from '@wdio/globals'
import { clickCard, freshStart, openBoard, zyxErrors } from '../helpers'

/** The open notes, whether each shares the board's tab group, and how many panes the main area has. */
const layout = (): Promise<{ notes: { file: string; besideBoard: boolean }[]; panes: number; activeIsBoard: boolean }> =>
  browser.executeObsidian(({ app }) => {
    const board = app.workspace.getLeavesOfType('zyx-plot-board')[0]
    const parent = (l: unknown): unknown => (l as { parent?: unknown }).parent
    return {
      notes: app.workspace.getLeavesOfType('markdown').map((l) => ({
        file: (l.view as unknown as { file?: { basename: string } }).file?.basename ?? '',
        besideBoard: parent(l) === parent(board)
      })),
      panes: (app.workspace.rootSplit as unknown as { children: unknown[] }).children.length,
      activeIsBoard: app.workspace.getMostRecentLeaf() === board
    }
  })

/** "In a new tab", the default note view on desktop too (#47). */
describe('Notes in a new tab', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('is the default', async function () {
    expect(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.prefs.boardNoteView)).toBe('tab')
  })

  it('opens a card’s note as a tab next to the board’s, not split off', async function () {
    await clickCard('Leaves the West behind')
    await browser.waitUntil(async () => (await layout()).notes.length === 1, { timeoutMsg: 'the note did not open' })
    expect(await layout()).toMatchObject({ notes: [{ file: 'leaves-the-west-behind', besideBoard: true }], panes: 1 })
  })

  it('reuses that tab for the next card', async function () {
    await browser.executeObsidian(({ app }) => app.workspace.setActiveLeaf(app.workspace.getLeavesOfType('zyx-plot-board')[0], { focus: true }))
    await clickCard('A guest with no servants')
    await browser.waitUntil(async () => (await layout()).notes[0]?.file === 'a-guest-with-no-servants-to-serve-him', { timeoutMsg: 'the second note did not open' })
    expect((await layout()).notes.length).toBe(1)
  })

  it('closes with Escape and goes back to the board', async function () {
    await browser.execute(() => (document.activeElement as HTMLElement | null)?.blur())
    await browser.executeObsidian(({ app }) => {
      const note = app.workspace.getLeavesOfType('markdown')[0]
      app.workspace.setActiveLeaf(note, { focus: true })
      ;(note.view.containerEl.querySelector('.view-content') as HTMLElement | null)?.focus()
    })
    await browser.keys('Escape')
    await browser.waitUntil(async () => (await layout()).notes.length === 0, { timeoutMsg: 'Escape did not close the note tab' })
    expect((await layout()).activeIsBoard).toBe(true)
  })

  it('still splits off to the side on desktop when that is chosen', async function () {
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'panel'
    })
    // Clicked through the page: this checks where the note goes, not the click itself.
    await browser.waitUntil(
      () =>
        browser.executeObsidian(({ app }) => {
          const board = app.workspace.getLeavesOfType('zyx-plot-board')[0]
          app.workspace.setActiveLeaf(board, { focus: true })
          const card = [...board.view.containerEl.querySelectorAll<HTMLElement>('.board-card')].find((c) => c.innerText.includes('Leaves the West behind'))
          card?.click()
          return !!card
        }),
      { timeoutMsg: 'no card to click' }
    )
    await browser.waitUntil(async () => (await layout()).notes.length === 1, { timeoutMsg: 'the note did not open' })
    expect(await layout()).toMatchObject({ notes: [{ besideBoard: false }], panes: 2 })
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'tab'
    })
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
