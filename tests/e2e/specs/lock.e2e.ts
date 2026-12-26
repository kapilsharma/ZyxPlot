import { browser, expect } from '@wdio/globals'
import { PROJECT, clickCard, command, freshStart, openBoard, readVaultFile, watchErrors, zyxErrors } from '../helpers'

/**
 * #160: locking a project against accidental changes. The lock beside the
 * project name makes the whole project read-only on this device, says so in a
 * banner, refuses edits with "Project locked. Unlock it first to edit.", and
 * opens card notes in Reading view. Unlocking brings everything back.
 */
describe('Locking a project', function () {
  const lockButton = (): Promise<{ locked: boolean; label: string | null }> =>
    browser.execute(() => {
      const b = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .zyx-lock')!
      return { locked: b.classList.contains('is-locked'), label: b.getAttribute('aria-label') }
    })
  /** Whether the active tab's button `text` is disabled; null while the view is redrawn and it isn't there. */
  const disabled = (text: string): Promise<boolean | null> =>
    browser.execute((t) => [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active button')].find((b) => b.textContent?.trim() === t)?.disabled ?? null, text)
  const banner = (): Promise<string | null> => browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .zyx-locked')?.innerText ?? null)
  const saved = (): Promise<string[]> => browser.executeObsidian(({ plugins }) => (plugins.zyxPlot.prefs as unknown as { lockedProjects: string[] }).lockedProjects)
  const clickLock = (): Promise<void> => browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .zyx-lock')!.click())

  before(async function () {
    await freshStart()
    await openBoard()
  })

  after(async function () {
    await browser.executeObsidian(({ plugins }) => {
      const p = plugins.zyxPlot as unknown as { prefs: { lockedProjects: string[]; boardNoteView: string } }
      p.prefs.lockedProjects = []
      p.prefs.boardNoteView = 'tab'
    })
  })

  it('shows an open lock beside the project name, and the board can be edited', async function () {
    expect((await lockButton()).locked).toBe(false)
    expect(await disabled('+ Row')).toBe(false)
    expect(await banner()).toBeNull()
  })

  it('locking makes the board read-only, with a banner, and is remembered for the project', async function () {
    await clickLock()
    await browser.waitUntil(async () => (await lockButton()).locked, { timeoutMsg: 'the lock did not close' })
    expect(await banner()).toContain('Locked: nothing in this project can be changed')
    expect(await disabled('+ Row')).toBe(true)
    expect(await disabled('+ Column')).toBe(true)
    expect(await saved()).toEqual([PROJECT])
  })

  it('refuses an edit with "Project locked", and changes no file', async function () {
    const before = await readVaultFile(`${PROJECT}/boards/dracula/board.json`)
    await browser.executeObsidian(async ({ plugins }) => {
      const store = plugins.zyxPlot.store!
      await store.saveCalendars([])
    })
    await browser.waitUntil(async () => (await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store!.error)) === 'Project locked. Unlock it first to edit.', {
      timeoutMsg: 'the edit was not refused as locked'
    })
    expect(await readVaultFile(`${PROJECT}/boards/dracula/board.json`)).toBe(before)
    // That refusal is reported as an error on purpose; start the error log afresh.
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.store!.error = null
    })
    await watchErrors()
  })

  it('still zooms and collapses groups while locked: they only change how the board looks', async function () {
    const board = async (): Promise<{ zoom: number; collapsedRowGroups: string[] }> => JSON.parse((await readVaultFile(`${PROJECT}/boards/dracula/board.json`))!)
    expect(await disabled('+')).toBe(false)
    await browser.execute(() => [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .board-toolbar button')].find((b) => b.textContent?.trim() === '+')!.click())
    await browser.waitUntil(async () => (await board()).zoom > 1, { timeoutMsg: 'zoom was not saved while locked' })
    await browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .row-group-head')!.click())
    await browser.waitUntil(async () => (await board()).collapsedRowGroups.length === 1, { timeoutMsg: 'the group did not collapse while locked' })
    // Back as it was, still locked.
    await browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .row-head.collapsed, .workspace-leaf.mod-active .row-group-head')!.click())
    await browser.waitUntil(async () => (await board()).collapsedRowGroups.length === 0, { timeoutMsg: 'the group did not expand again' })
    await browser.execute(() => [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .board-toolbar button')].find((b) => /%$/.test(b.textContent?.trim() ?? ''))!.click())
    await browser.waitUntil(async () => (await board()).zoom === 1, { timeoutMsg: 'zoom did not reset' })
    expect(await banner()).toContain('Locked')
    expect(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store!.error)).toBeNull()
  })

  it('locks the Characters tab too', async function () {
    await command('show-characters')
    await browser.$('.workspace-leaf.mod-active .entity-row').waitForExist()
    expect((await lockButton()).locked).toBe(true)
    expect(await disabled('+ Add')).toBe(true)
    // Back to the board alone, so the next steps look at it.
    await browser.executeObsidian(({ app }) => {
      app.workspace.getLeavesOfType('zyx-plot-characters').forEach((l) => l.detach())
      app.workspace.setActiveLeaf(app.workspace.getLeavesOfType('zyx-plot-board')[0], { focus: true })
    })
    await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
  })

  it('opens a card’s note in Reading view while locked', async function () {
    const title = await browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-card .card-title')!.innerText.split('\n')[0].trim())
    await clickCard(title)
    await browser.waitUntil(
      async () => (await browser.executeObsidian(({ app }) => (app.workspace.getLeavesOfType('markdown')[0]?.view as unknown as { getMode?: () => string } | undefined)?.getMode?.() ?? null)) === 'preview',
      { timeoutMsg: 'the note did not open in Reading view' }
    )
    await browser.executeObsidian(({ app }) => {
      app.workspace.getLeavesOfType('markdown').forEach((l) => l.detach())
      app.workspace.setActiveLeaf(app.workspace.getLeavesOfType('zyx-plot-board')[0], { focus: true })
    })
  })

  it('the Unlock button in the banner unlocks, and edits work again', async function () {
    await browser.execute(() => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .zyx-locked button')].find((b) => b.textContent === 'Unlock')!.click())
    await browser.waitUntil(async () => !(await lockButton()).locked, { timeoutMsg: 'did not unlock' })
    expect(await banner()).toBeNull()
    await browser.waitUntil(async () => (await disabled('+ Row')) === false, { timeoutMsg: '+ Row is still disabled' })
    expect(await saved()).toEqual([])
  })

  it('the command locks and unlocks too', async function () {
    await command('toggle-lock')
    await browser.waitUntil(async () => (await lockButton()).locked, { timeoutMsg: 'the command did not lock' })
    await command('toggle-lock')
    await browser.waitUntil(async () => !(await lockButton()).locked, { timeoutMsg: 'the command did not unlock' })
  })

  it('logs no Zyx Plot errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
