import { browser, expect } from '@wdio/globals'
import { PROJECT, command, freshStart, zyxErrors } from '../helpers'

const SHOTS = process.env.E2E_SHOTS

/** Tap (click) a card on the board tab, found by its text. */
async function tapCard(text: string): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.executeObsidian(({ app }, t) => {
        const leaf = app.workspace.getLeavesOfType('zyx-plot-board')[0]
        if (!leaf) return false
        app.workspace.setActiveLeaf(leaf, { focus: true })
        const card = [...leaf.view.containerEl.querySelectorAll<HTMLElement>('.board-card')].find((c) => c.innerText.includes(t))
        card?.click()
        return !!card
      }, text),
    { timeoutMsg: `no card "${text}"` }
  )
}

/** Hold a finger on the first element matching `selector` (holding `text`) in the board's tab, long enough to be a long-press. */
async function longPress(selector: string, text = ''): Promise<void> {
  await browser.executeObsidian(({ app }) => app.workspace.setActiveLeaf(app.workspace.getLeavesOfType('zyx-plot-board')[0], { focus: true }))
  await browser.execute(
    (sel, t) => {
      const board = document.querySelector('.workspace-leaf .zyx-plot.boards-view')!
      const target = [...board.querySelectorAll<HTMLElement>(sel)].find((e) => e.innerText.includes(t))!
      const r = target.getBoundingClientRect()
      const at = { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10, pointerType: 'touch', isPrimary: true, pointerId: 7 }
      target.dispatchEvent(new PointerEvent('pointerdown', at))
    },
    selector,
    text
  )
  await browser.pause(650)
  await browser.execute(() => document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', isPrimary: true, pointerId: 7 })))
}

/** Titles of the menu on screen, then close it. */
async function menuTitles(): Promise<string[]> {
  await browser.$('.menu').waitForExist({ timeoutMsg: 'no menu opened' })
  const titles = await browser.execute(() => [...document.querySelectorAll('.menu .menu-item-title')].map((e) => e.textContent?.trim() ?? ''))
  await browser.keys('Escape')
  await browser.$('.menu').waitForExist({ reverse: true })
  return titles
}

/** The open note tabs (Markdown views) and how many panes the main area has. */
const noteTabs = (): Promise<{ files: string[]; panes: number }> =>
  browser.executeObsidian(({ app }) => ({
    files: app.workspace.getLeavesOfType('markdown').map((l) => (l.view as unknown as { file?: { basename: string } }).file?.basename ?? ''),
    panes: (app.workspace.rootSplit as unknown as { children: unknown[] }).children.length
  }))

/** Zyx Plot on a phone (#47): Obsidian's mobile UI at a phone's size. */
describe('On a phone', function () {
  before(async function () {
    await freshStart()
  })

  it('runs in Obsidian’s mobile UI', async function () {
    expect(await browser.executeObsidian(({ obsidian }) => obsidian.Platform.isMobile)).toBe(true)
    expect(await browser.executeObsidian(({ plugins }) => !!plugins.zyxPlot)).toBe(true)
  })

  it('draws the board', async function () {
    await command('open-project')
    await browser.waitUntil(
      () => browser.executeObsidian(({ app }) => !!app.workspace.getLeavesOfType('zyx-plot-board')[0]?.view.containerEl.querySelector('.board-card')),
      { timeoutMsg: 'the board did not draw' }
    )
    expect(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root)).toBe(PROJECT)
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/mobile-board.png`)
  })

  it('opens a tapped card’s note in a tab, the default', async function () {
    expect(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.prefs.boardNoteView)).toBe('tab')
    await tapCard('Leaves the West behind')
    await browser.waitUntil(async () => (await noteTabs()).files.includes('leaves-the-west-behind'), { timeoutMsg: 'the note did not open in a tab' })
    expect(await browser.$('.modal-container').isExisting()).toBe(false)
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/mobile-note.png`)
  })

  it('reuses that tab for the next card', async function () {
    await tapCard('A guest with no servants')
    await browser.waitUntil(async () => (await noteTabs()).files.includes('a-guest-with-no-servants-to-serve-him'), { timeoutMsg: 'the second note did not open' })
    expect((await noteTabs()).files).toEqual(['a-guest-with-no-servants-to-serve-him'])
  })

  it('opens "to the side" as a tab too: a phone has no split panes', async function () {
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'panel'
    })
    await tapCard('A prisoner in the castle')
    await browser.waitUntil(async () => (await noteTabs()).files.includes('a-prisoner-in-the-castle'), { timeoutMsg: 'the note did not open' })
    const tabs = await noteTabs()
    expect(tabs.files).toEqual(['a-prisoner-in-the-castle'])
    expect(tabs.panes).toBe(1)
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'tab'
    })
  })

  it('opens a card’s menu with a long-press', async function () {
    await longPress('.board-card', 'Leaves the West behind')
    const titles = await menuTitles()
    expect(titles).toEqual(expect.arrayContaining(['Open note', 'Copy path', 'Status…', 'Colour…', 'Delete card']))
    // The long-press didn't also open the note.
    expect((await noteTabs()).files).toEqual(['a-prisoner-in-the-castle'])
  })

  it('opens a board tab’s menu with a long-press', async function () {
    await longPress('.board-tab', 'Dracula')
    expect(await menuTitles()).toEqual(expect.arrayContaining(['Edit board…', 'Copy path']))
  })

  it('switches settings saved before 1.7.0 to "In a new tab" once, with a notice', async function () {
    // What the plugin does on load, over settings saved by 1.6.x. (The test
    // harness keeps the plugin's files outside the vault: a restart reinstalls
    // it and drops data.json, and saved data doesn't read back. So the real
    // update can't be replayed; this runs the same code, and catches what it saves.)
    await browser.executeObsidian(async ({ plugins }) => {
      const p = plugins.zyxPlot as unknown as { saveData(d: unknown): Promise<void>; __saved?: unknown[] }
      const real = p.saveData.bind(p)
      p.__saved = []
      p.saveData = async (d: unknown) => {
        p.__saved!.push(JSON.parse(JSON.stringify(d)))
        await real(d)
      }
      await plugins.zyxPlot.applySavedSettings({ boardNoteView: 'popup', cardFontSize: 15 })
    })
    await browser.waitUntil(
      () => browser.execute(() => [...document.querySelectorAll<HTMLElement>('.notice')].some((n) => n.innerText.includes('now open in a new tab'))),
      { timeoutMsg: 'no notice about the switch' }
    )
    const after = await browser.executeObsidian(({ plugins }) => {
      const saved = (plugins.zyxPlot as unknown as { __saved: { boardNoteView?: string; noteViewTabDefault?: boolean; cardFontSize?: number }[] }).__saved
      return { now: plugins.zyxPlot.prefs.boardNoteView, saves: saved.map((d) => ({ view: d.boardNoteView, flag: d.noteViewTabDefault, font: d.cardFontSize })) }
    })
    expect(after).toEqual({ now: 'tab', saves: [{ view: 'tab', flag: true, font: 15 }] })

    // Once: settings saved after the switch (a popup chosen since) stay as they are, with nothing saved or announced.
    const kept = await browser.executeObsidian(async ({ plugins }) => {
      await plugins.zyxPlot.applySavedSettings({ boardNoteView: 'popup', noteViewTabDefault: true })
      return { now: plugins.zyxPlot.prefs.boardNoteView, saves: (plugins.zyxPlot as unknown as { __saved: unknown[] }).__saved.length }
    })
    expect(kept).toEqual({ now: 'popup', saves: 1 })
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
