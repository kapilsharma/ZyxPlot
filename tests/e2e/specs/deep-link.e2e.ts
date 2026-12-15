import { browser, expect } from '@wdio/globals'
import { PROJECT, freshStart, zyxErrors } from '../helpers'

const NOTE = `${PROJECT}/boards/dracula/notes/a-night-too-late.md`

/** Follow a link the way a click on `[[linktext]]` in a note does. */
async function follow(linktext: string): Promise<void> {
  await browser.executeObsidian(({ app }, t) => app.workspace.openLinkText(t, 'Welcome.md', false), linktext)
}

/** The view type of the active tab. */
async function activeType(): Promise<string | undefined> {
  return browser.executeObsidian(({ app }) => app.workspace.getMostRecentLeaf()?.view.getViewType())
}

async function noticeShowing(text: string): Promise<void> {
  await browser.waitUntil(
    () => browser.execute((t) => [...document.querySelectorAll<HTMLElement>('.notice')].some((n) => n.innerText.includes(t)), text),
    { timeoutMsg: `no notice saying "${text}"` }
  )
}

/** `[[Dracula.zyxp#Board#Item#Heading]]`: links to a board, card, chapter or character (#36). */
describe('Links to a board, card, chapter or character', function () {
  before(async function () {
    await freshStart()
    await browser.executeObsidian(async ({ app }, note) => {
      await app.vault.create('Dracula.zyxp', '{"zyxplot": 1}\n')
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

  it('goes on to a heading in the card’s note', async function () {
    await follow('Dracula.zyxp#Dracula#card:A night too late#Aftermath')
    const heading = browser.$('.zyx-note-popup .zyx-note-body .zyx-link-target')
    await heading.waitForExist()
    expect(await heading.getText()).toBe('Aftermath')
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
