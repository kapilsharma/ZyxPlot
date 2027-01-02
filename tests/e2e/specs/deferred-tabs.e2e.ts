import { browser, expect } from '@wdio/globals'
import { PROJECT, freshStart, zyxErrors } from '../helpers'

/**
 * #202: after a restart, Obsidian loads a background tab only when it is shown.
 * Opening a project whose board is in such a tab shows that tab, not another,
 * and a settings change passes it by (#203).
 * Loading the saved layout again leaves tabs as a restart does.
 */
async function open(root: string): Promise<void> {
  await browser.executeObsidian(async ({ plugins }, r) => {
    await (plugins.zyxPlot as unknown as { open(root: string): Promise<void> }).open(r)
  }, root)
}

const boards = (): Promise<{ deferred: boolean; active: boolean; cards: number }[]> =>
  browser.executeObsidian(({ app }) =>
    app.workspace.getLeavesOfType('zyx-plot-board').map((l) => ({
      deferred: l.isDeferred,
      active: l === app.workspace.getMostRecentLeaf(),
      cards: l.isDeferred ? 0 : l.view.containerEl.querySelectorAll('.board-card').length
    }))
  )

const tabs = (): Promise<number> =>
  browser.executeObsidian(({ app }) => {
    let n = 0
    app.workspace.iterateRootLeaves(() => void n++)
    return n
  })

/** The project's board in a background tab not loaded yet, behind a note. */
async function boardNotLoaded(): Promise<void> {
  await freshStart()
  await open(PROJECT)
  await browser.executeObsidian(async ({ app }) => {
    await app.workspace.getLeaf('tab').openFile(app.vault.getMarkdownFiles()[0])
    await app.workspace.changeLayout(app.workspace.getLayout())
  })
  expect(await boards()).toEqual([{ deferred: true, active: false, cards: 0 }])
}

/** The one board tab is loaded, drawn and in front. */
async function boardInFront(): Promise<void> {
  await browser.waitUntil(async () => (await boards()).some((b) => b.active && b.cards > 0), { timeoutMsg: 'the board did not come to the front' })
  expect(await boards()).toHaveLength(1)
}

describe('A board in a tab Obsidian has not loaded yet (#202, #203)', function () {
  it('comes to the front when its project is opened', async function () {
    await boardNotLoaded()
    const before = await tabs()
    await open(PROJECT)
    await boardInFront()
    expect(await tabs()).toBe(before)
  })

  it('comes to the front when its link file opens in a new tab, which closes', async function () {
    await boardNotLoaded()
    const before = await tabs()
    await browser.executeObsidian(async ({ app }, root) => {
      const path = `${root}.zyxp`
      const file = app.vault.getFileByPath(path) ?? (await app.vault.create(path, ''))
      await app.workspace.getLeaf('tab').openFile(file)
    }, PROJECT)
    await boardInFront()
    await browser.waitUntil(async () => (await tabs()) === before, { timeoutMsg: 'the link file’s tab stayed open' })
  })

  it('does not stop the board on screen from redrawing after a settings change (#203)', async function () {
    await freshStart()
    await open(PROJECT)
    // The same board again in a second tab, in front; the first is left unloaded.
    await browser.executeObsidian(async ({ app }, root) => {
      await app.workspace.getLeaf('tab').setViewState({ type: 'zyx-plot-board', active: true, state: { root } })
      await app.workspace.changeLayout(app.workspace.getLayout())
    }, PROJECT)
    await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
    expect((await boards()).map((b) => b.deferred)).toEqual([true, false])

    const calendar = '.workspace-leaf.mod-active .board-main.zyx-cal-on'
    const toggle = (): Promise<void> => browser.$('.workspace-leaf.mod-active .board-toolbar').$('button=🗓').click()
    await toggle()
    await browser.$(calendar).waitForExist({ timeoutMsg: 'the calendar view did not show' })
    await toggle()
    await browser.$(calendar).waitForExist({ reverse: true, timeoutMsg: 'the grid did not come back' })
    expect((await boards()).map((b) => b.deferred)).toEqual([true, false])
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
