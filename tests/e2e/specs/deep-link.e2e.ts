import { browser, expect } from '@wdio/globals'
import { PROJECT, contextMenu, freshStart, noticeShowing, zyxErrors } from '../helpers'

const NOTE = `${PROJECT}/boards/dracula/notes/a-night-too-late.md`

/**
 * Follow a link the way a click on `[[linktext]]` in a note does, with no board
 * tab open, so the link's own tab becomes the board: this spec is about what
 * links resolve to. A link followed in a note *beside* an open board (#148)
 * uses that board instead; that is link-beside.e2e.ts.
 */
async function follow(linktext: string): Promise<void> {
  await browser.executeObsidian(({ app }) => {
    for (const board of app.workspace.getLeavesOfType('zyx-plot-board')) board.detach()
  })
  // Let Obsidian finish closing the tab before the link opens one.
  await browser.pause(300)
  await browser.executeObsidian(({ app }, t) => app.workspace.openLinkText(t, 'Welcome.md', false), linktext)
}

/** The view type of the active tab. */
async function activeType(): Promise<string | undefined> {
  return browser.executeObsidian(({ app }) => app.workspace.getMostRecentLeaf()?.view.getViewType())
}

/** `[[Dracula.zyxp#Board#Item#Heading]]`: links to a board, card, chapter or character (#36). */
describe('Links to a board, card, chapter or character', function () {
  before(async function () {
    await freshStart()
    // The test vault has Dracula.zyxp beside the project, as a current project does.
    await browser.executeObsidian(async ({ app }, note) => {
      const file = app.vault.getFileByPath(note)!
      const text = await app.vault.read(file)
      await app.vault.modify(file, `${text}\n## Before\n\nFirst.\n\n## Aftermath\n\nThe stake.\n`)
    }, NOTE)
  })

  afterEach(async function () {
    // Close any popup a test left open.
    await browser.execute(() => document.querySelectorAll<HTMLElement>('.modal-container .modal-close-button').forEach((b) => b.click()))
  })

  it('opens the board and outlines the card a link names', async function () {
    await follow('Dracula.zyxp#Dracula#card:A night too late')
    const card = browser.$('.workspace-leaf.mod-active .board-card.zyx-link-target')
    await card.waitForExist()
    expect(await card.getText()).toContain('A night too late')
    expect(await activeType()).toBe('zyx-plot-board')
    // Scrolled into view (the card is a chapter-21 scene, far to the right), past the sticky row headers.
    const inside = await browser.execute(() => {
      const leaf = document.querySelector('.workspace-leaf.mod-active')!
      const c = leaf.querySelector('.board-card.zyx-link-target')!.getBoundingClientRect()
      const s = leaf.querySelector('.board-scroll')!.getBoundingClientRect()
      const head = leaf.querySelector('.row-head')!.getBoundingClientRect()
      return { scrolled: leaf.querySelector('.board-scroll')!.scrollLeft > 0, fits: c.left >= head.right - 1 && c.right <= s.right + 1 && c.top >= s.top && c.bottom <= s.bottom }
    })
    expect(inside).toEqual({ scrolled: true, fits: true })
  })

  it('goes on to a heading in the card’s note: in the note tab (the default, #47)', async function () {
    await follow('Dracula.zyxp#Dracula#card:A night too late#Aftermath')
    await browser.waitUntil(
      () =>
        browser.executeObsidian(({ app }) =>
          app.workspace.getLeavesOfType('markdown').some((l) => (l.view as unknown as { file?: { basename: string } }).file?.basename === 'a-night-too-late')
        ),
      { timeoutMsg: 'the note did not open in its tab' }
    )
  })

  it('goes on to a heading in the card’s note: in the popup', async function () {
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'popup'
    })
    await follow('Dracula.zyxp#Dracula#card:A night too late#Aftermath')
    const heading = browser.$('.zyx-note-popup .zyx-note-body .zyx-link-target')
    await heading.waitForExist()
    expect(await heading.getText()).toBe('Aftermath')
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'tab'
    })
  })

  it('finds a card without its kind and by any case', async function () {
    await follow('Dracula.zyxp#dracula#a NIGHT too late')
    await browser.$('.workspace-leaf.mod-active .board-card.zyx-link-target').waitForExist()
  })

  it('outlines a chapter’s column', async function () {
    await follow('Dracula.zyxp#Dracula#chapter:3 — The Castle Closes')
    const head = browser.$('.workspace-leaf.mod-active .col-head.zyx-link-target')
    await head.waitForExist()
    expect(await head.getText()).toContain('The Castle Closes')
  })

  it('opens the Characters view on a character', async function () {
    await follow('Dracula.zyxp#Dracula#character:Abraham Van Helsing')
    await browser.waitUntil(async () => (await activeType()) === 'zyx-plot-characters', { timeoutMsg: 'the Characters view did not open' })
    const selected = await browser.executeObsidian(({ app }) => {
      const leaf = app.workspace.getMostRecentLeaf()
      return (leaf?.view.getState() as { characterId?: string }).characterId
    })
    expect(selected).toBe('abraham-van-helsing')
  })

  it('opens what it can and says what it could not find', async function () {
    await follow('Dracula.zyxp#Dracula#card:No such scene')
    await noticeShowing('No card "No such scene" on board "Dracula"')
    await browser.waitUntil(async () => (await activeType()) === 'zyx-plot-board')
    await follow('Dracula.zyxp#No such board')
    await noticeShowing('No board "No such board" in this project')
  })

  it('still opens the board from a plain link', async function () {
    await follow('Dracula.zyxp')
    await browser.$('.workspace-leaf.mod-active .board-grid').waitForExist()
    expect(await activeType()).toBe('zyx-plot-board')
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})

/** Right-click → Copy path (#37). The clipboard is caught, not read, so the test needs no permission. */
describe('Copy path', function () {
  before(async function () {
    await freshStart()
    await browser.executeObsidian(async ({ app }, note) => {
      const file = app.vault.getFileByPath(note)!
      const text = await app.vault.read(file)
      await app.vault.modify(file, `${text}\n## Before\n\nFirst.\n\n## Aftermath\n\nThe stake.\n`)
      // A project from before link files (#28): Copy path makes one.
      const link = app.vault.getFileByPath('Dracula.zyxp')
      if (link) await app.vault.delete(link)
    }, NOTE)
    await browser.execute(() => {
      const w = window as unknown as { __copied?: string }
      navigator.clipboard.writeText = async (t: string) => {
        w.__copied = t
      }
    })
  })

  // What was copied; nothing yet comes back from the page as null, not undefined (#156), so wait for a string.
  const copied = (): Promise<string | undefined> => browser.execute(() => (window as unknown as { __copied?: string }).__copied)

  const CARD = 'A night too late'

  /** Right-click an element of the active tab whose text has `text`, and pick a menu item, with nothing copied yet. */
  async function menuPick(selector: string, text: string, item: string): Promise<void> {
    await browser.execute(() => ((window as unknown as { __copied?: string }).__copied = undefined))
    await contextMenu(selector, text, item)
  }

  it('copies a link to a card, making the project’s link file first', async function () {
    // No link file yet: Copy path makes it.
    expect(await browser.executeObsidian(({ app }) => !!app.vault.getFileByPath('Dracula.zyxp'))).toBe(false)
    // Bring the card on screen (#36), then right-click it.
    await browser.executeObsidian(({ plugins }) =>
      plugins.zyxPlot.links.go('Dracula', { board: 'Dracula', item: { kind: 'card', name: 'A night too late' }, heading: '' }, null)
    )
    await browser.$('.workspace-leaf.mod-active .board-card.zyx-link-target').waitForExist()
    await menuPick('.board-card', CARD, 'Copy path')
    await browser.waitUntil(async () => typeof (await copied()) === 'string', { timeoutMsg: 'nothing was copied' })
    expect(await copied()).toBe('[[Dracula.zyxp#Dracula#card:A night too late|A night too late]]')
    expect(await browser.executeObsidian(({ app }) => !!app.vault.getFileByPath('Dracula.zyxp'))).toBe(true)
    await noticeShowing('Copied a link to "A night too late"')
  })

  it('leads back to the same card', async function () {
    const text = (await copied())!
    await follow(text.slice(2, text.indexOf('|')))
    const card = browser.$('.workspace-leaf.mod-active .board-card.zyx-link-target')
    await card.waitForExist()
    expect(await card.getText()).toContain('A night too late')
  })

  it('copies a link to a heading picked from the note', async function () {
    await menuPick('.board-card', CARD, 'Copy path to heading…')
    const input = browser.$('.prompt .prompt-input')
    await input.waitForDisplayed()
    await input.setValue('after')
    await browser.keys('Enter')
    await browser.waitUntil(async () => typeof (await copied()) === 'string', { timeoutMsg: 'nothing was copied' })
    expect(await copied()).toBe('[[Dracula.zyxp#Dracula#card:A night too late#Aftermath|Aftermath]]')
  })

  it('copies a web link', async function () {
    await menuPick('.board-card', CARD, 'Copy web link')
    await browser.waitUntil(async () => typeof (await copied()) === 'string', { timeoutMsg: 'nothing was copied' })
    const vault = await browser.executeObsidian(({ app }) => app.vault.getName())
    expect(await copied()).toBe(
      `obsidian://zyxplot?vault=${encodeURIComponent(vault)}&project=Dracula&board=Dracula&item=card%3AA%20night%20too%20late`
    )
  })

  it('copies a link to a character from its row header', async function () {
    await menuPick('.row-head[data-rowid="abraham-van-helsing"]', '', 'Copy path')
    await browser.waitUntil(async () => typeof (await copied()) === 'string', { timeoutMsg: 'nothing was copied' })
    expect(await copied()).toBe('[[Dracula.zyxp#Dracula#character:Abraham Van Helsing|Abraham Van Helsing]]')
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
