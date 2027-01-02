import { browser, expect } from '@wdio/globals'
import { PROJECT, clickText, command, freshStart, zyxErrors } from '../helpers'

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

/**
 * What the phone's Back button does with a note open: back in the tab's history. Waits for the board.
 * Obsidian ignores Back until it has finished opening the note, which is later
 * than the note's name showing in the tab, so wait for the board to be in the history.
 */
async function goBack(): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.executeObsidian(({ app }) => {
        const leaf = app.workspace.getMostRecentLeaf() as unknown as { history: { backHistory: unknown[] } } | null
        return (leaf?.history.backHistory.length ?? 0) > 0
      }),
    { timeoutMsg: 'the note’s tab has nothing to go back to' }
  )
  await browser.executeObsidian(({ app }) => (app as unknown as { commands: { executeCommandById(id: string): boolean } }).commands.executeCommandById('app:go-back'))
  await browser.waitUntil(
    () => browser.executeObsidian(({ app }) => !!app.workspace.getLeavesOfType('zyx-plot-board')[0]?.view.containerEl.querySelector('.board-card')),
    { timeoutMsg: 'Back did not return to the board' }
  )
}

/** Hold a finger on the first element matching `selector` (holding `text`) in the board's tab, long enough to be a long-press. */
async function longPress(selector: string, text = ''): Promise<void> {
  await browser.executeObsidian(({ app }) => app.workspace.setActiveLeaf(app.workspace.getLeavesOfType('zyx-plot-board')[0], { focus: true }))
  await browser.execute(
    (sel, t) => {
      const board = document.querySelector('.workspace-leaf .zyx-plot.boards-view')!
      const target = [...board.querySelectorAll<HTMLElement>(sel)].find((e) => e.innerText.includes(t))!
      // On screen first, as for a finger: if the board redraws during the hold, what is under the finger gets the menu.
      target.scrollIntoView({ block: 'center', inline: 'center' })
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

/** Press a button of the open dialog and wait for the dialog to go: on a phone it fades out, and the next test would find it. */
async function pressInModal(text: string): Promise<void> {
  await browser.execute((t) => [...document.querySelectorAll<HTMLButtonElement>('.modal-container button')].find((b) => b.textContent === t)!.click(), text)
  await browser.$('.modal-container').waitForExist({ reverse: true, timeoutMsg: `the dialog stayed open after ${text}` })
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

  // The tests share one board. After a failure, put it back, so the next test fails only for its own reasons.
  afterEach(async function () {
    if (this.currentTest?.state !== 'failed') return
    await browser.executeObsidian(({ app, plugins }) => {
      document.querySelectorAll<HTMLElement>('.modal-container .modal-header-button, .modal-container .modal-close-button').forEach((b) => b.click())
      plugins.zyxPlot.prefs.boardNoteView = 'tab'
      for (const leaf of app.workspace.getLeavesOfType('markdown')) leaf.detach()
    })
    await browser.keys('Escape')
    await command('open-project')
    await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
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

  it('has one row above the board: its name, filters and ☰ (#197)', async function () {
    const head = await browser.execute(() => {
      const h = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .boards-view .zyx-board-header')!
      return { height: h.offsetHeight, name: h.querySelector('.zyx-phone-board-name')?.textContent, tabs: h.querySelectorAll('.board-tab, .tabs .tab, .board-toolbar').length, dots: h.querySelectorAll('.has-dot').length }
    })
    expect(head).toEqual({ height: expect.any(Number), name: 'Dracula', tabs: 0, dots: 0 })
    expect(head.height).toBeLessThan(60)
  })

  it('has everything the tabs and toolbar hold in ☰ (#197)', async function () {
    await browser.$('.workspace-leaf.mod-active .zyx-phone-menu').click()
    expect(await menuTitles()).toEqual(
      expect.arrayContaining(['Family', 'Places', 'Settings', 'Calendar view', 'Swap rows and columns', 'Zoom… (100%)', 'New column…', 'New row…', 'Save preset…', 'Export…', 'Lock project', 'Help…'])
    )
  })

  it('leaves most of the screen to the cards: the names take about a quarter (#197)', async function () {
    const share = await browser.execute(() => {
      const s = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-scroll')!
      return s.querySelector<HTMLElement>('.row-head')!.offsetWidth / s.clientWidth
    })
    expect(share).toBeLessThan(0.3)
  })

  it('marks the filter button while a filter hides cards (#197)', async function () {
    const filter = (ids: string[]) =>
      browser.executeObsidian(({ app }, rows) => {
        const ui = (app.workspace.getLeavesOfType('zyx-plot-board')[0].view as unknown as { ui: { rowFilter: Set<string>; changed(): void } }).ui
        ui.rowFilter = new Set(rows)
        ui.changed()
      }, ids)
    const dots = () => browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active .zyx-phone-btn.has-dot')].map((b) => b.getAttribute('aria-label')))
    await filter(['dracula'])
    expect(await dots()).toEqual(['Filters (some cards are hidden)'])
    await filter([])
    expect(await dots()).toEqual([])
  })

  it('opens a tapped card’s note in the board’s own tab (#195)', async function () {
    expect(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.prefs.boardNoteView)).toBe('tab')
    await tapCard('Leaves the West behind')
    await browser.waitUntil(async () => (await noteTabs()).files.includes('leaves-the-west-behind'), { timeoutMsg: 'the note did not open in a tab' })
    expect(await browser.$('.modal-container').isExisting()).toBe(false)
    expect(await browser.executeObsidian(({ app }) => app.workspace.getLeavesOfType('zyx-plot-board').length)).toBe(0)
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/mobile-note.png`)
  })

  it('returns to the board on Back, scrolled and filtered as it was left (#195)', async function () {
    await goBack()
    expect((await noteTabs()).files).toEqual([])
    const look = () =>
      browser.executeObsidian(({ app }) => {
        const c = app.workspace.getLeavesOfType('zyx-plot-board')[0].view.containerEl
        const s = c.querySelector<HTMLElement>('.board-scroll')!
        const ui = (app.workspace.getLeavesOfType('zyx-plot-board')[0].view as unknown as { ui: { filtersOpen: boolean; rowFilter: Set<string> } }).ui
        return { left: Math.round(s.scrollLeft), top: Math.round(s.scrollTop), filtersOpen: ui.filtersOpen, rows: [...ui.rowFilter] }
      })
    await browser.executeObsidian(({ app }) => {
      const view = app.workspace.getLeavesOfType('zyx-plot-board')[0].view as unknown as { ui: { filtersOpen: boolean; rowFilter: Set<string>; changed(): void }; containerEl: HTMLElement }
      view.ui.filtersOpen = true
      view.ui.rowFilter = new Set(['jonathan-harker', 'dracula'])
      view.ui.changed()
      const s = view.containerEl.querySelector<HTMLElement>('.board-scroll')!
      s.scrollLeft = 130
      s.scrollTop = 25
    })
    await browser.pause(200)
    const before = await look()
    expect(before.left).toBeGreaterThan(0)
    await browser.executeObsidian(({ app }) => app.workspace.getLeavesOfType('zyx-plot-board')[0].view.containerEl.querySelector<HTMLElement>('.board-card')!.click())
    await browser.waitUntil(async () => (await noteTabs()).files.length === 1, { timeoutMsg: 'the note did not open' })
    await goBack()
    await browser.pause(200)
    expect(await look()).toEqual(before)
    await browser.executeObsidian(({ app }) => {
      const ui = (app.workspace.getLeavesOfType('zyx-plot-board')[0].view as unknown as { ui: { filtersOpen: boolean; clearFilters(): void } }).ui
      ui.filtersOpen = false
      ui.clearFilters()
    })
  })

  it('opens the next card’s note without piling up tabs', async function () {
    await tapCard('A guest with no servants')
    await browser.waitUntil(async () => (await noteTabs()).files.includes('a-guest-with-no-servants-to-serve-him'), { timeoutMsg: 'the second note did not open' })
    expect((await noteTabs()).files).toEqual(['a-guest-with-no-servants-to-serve-him'])
    await goBack()
  })

  it('opens "to the side" in the board’s tab too: a phone has no split panes', async function () {
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'panel'
    })
    await tapCard('A prisoner in the castle')
    await browser.waitUntil(async () => (await noteTabs()).files.includes('a-prisoner-in-the-castle'), { timeoutMsg: 'the note did not open' })
    const tabs = await noteTabs()
    expect(tabs.files).toEqual(['a-prisoner-in-the-castle'])
    expect(tabs.panes).toBe(1)
    await goBack()
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'tab'
    })
  })

  it('opens a card’s menu with a long-press', async function () {
    await longPress('.board-card', 'Leaves the West behind')
    const titles = await menuTitles()
    expect(titles).toEqual(expect.arrayContaining(['Open note', 'Copy path', 'Status…', 'Colour…', 'Delete card']))
    // The long-press didn't also open the note.
    expect((await noteTabs()).files).toEqual([])
  })

  it('doesn’t drag a card or a row with a finger, only with a mouse (#196)', async function () {
    const drags = await browser.execute(() => {
      const started = (sel: string, pointerType: string): boolean => {
        const node = document.querySelector<HTMLElement>(`.workspace-leaf.mod-active ${sel}[draggable="true"]`)!
        node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType }))
        // False when something cancelled it: no drag, so nothing for Android to hand on.
        const ok = node.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }))
        node.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType }))
        return ok
      }
      return ['.board-card', '.row-head'].map((sel) => [started(sel, 'touch'), started(sel, 'mouse')])
    })
    expect(drags).toEqual([[false, true], [false, true]])
  })

  it('opens the board’s menu with a long-press on its name (#197)', async function () {
    await longPress('.zyx-phone-board', 'Dracula')
    expect(await menuTitles()).toEqual(expect.arrayContaining(['Edit board…', 'Copy path']))
  })

  it('moves a card with Move card…, from the long-press menu (#48)', async function () {
    await longPress('.board-card', 'Leaves the West behind')
    await browser.$('.menu').waitForExist()
    await browser.execute(() =>
      [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((e) => e.querySelector('.menu-item-title')?.textContent?.trim() === 'Move card…')!.click()
    )
    await browser.$('.modal-container select.zyx-move-row').waitForExist()
    // Pick by the labels a person sees: another character, a later chapter.
    await browser.execute(() => {
      // Obsidian's mobile dropdowns add hidden measuring selects: pick ours by class.
      const rowSel = document.querySelector<HTMLSelectElement>('.modal-container select.zyx-move-row')!
      const colSel = document.querySelector<HTMLSelectElement>('.modal-container select.zyx-move-col')!
      const pick = (sel: HTMLSelectElement, text: string): void => {
        sel.value = [...sel.options].find((o) => o.text.includes(text))!.value
        sel.dispatchEvent(new Event('change'))
      }
      pick(rowSel, 'Mina Harker')
      pick(colSel, 'Part One: Castle Dracula › 3')
    })
    await pressInModal('Move')
    await browser.waitUntil(
      () =>
        browser.executeObsidian(({ plugins }) => {
          const data = plugins.zyxPlot.store!.board(null)!
          const note = data.notes.find((n) => n.title === 'Leaves the West behind')!
          const card = data.board.cards.find((c) => c.noteUid === note.uid)!
          const col = data.timeline.find((u) => u.id === card.colStart)!
          return card.rowId === 'mina-harker' && col.label.startsWith('3 ')
        }),
      { timeoutMsg: 'the card did not move' }
    )
  })

  it('reorders a row with Move down, from the long-press menu (#48)', async function () {
    const order = (): Promise<string[]> =>
      browser.executeObsidian(({ app }) =>
        [...app.workspace.getLeavesOfType('zyx-plot-board')[0].view.containerEl.querySelectorAll<HTMLElement>('.row-head[data-rowid]')].map((h) => h.dataset.rowid!)
      )
    const before = await order()
    await longPress('.row-head', 'Jonathan Harker')
    await browser.$('.menu').waitForExist()
    await browser.execute(() =>
      [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((e) => e.querySelector('.menu-item-title')?.textContent?.trim() === 'Move down')!.click()
    )
    await browser.waitUntil(async () => (await order()).indexOf('jonathan-harker') === before.indexOf('jonathan-harker') + 1, {
      timeoutMsg: 'the row did not move down'
    })
  })

  it('offers Move left and Move right on a board tab, off for the only board (#48)', async function () {
    await longPress('.zyx-phone-board', 'Dracula')
    await browser.$('.menu').waitForExist()
    const items = await browser.execute(() =>
      [...document.querySelectorAll<HTMLElement>('.menu .menu-item')]
        .map((e) => ({ title: e.querySelector('.menu-item-title')?.textContent?.trim(), off: e.classList.contains('is-disabled') }))
        .filter((i) => i.title === 'Move left' || i.title === 'Move right')
    )
    expect(items).toEqual([
      { title: 'Move left', off: true },
      { title: 'Move right', off: true }
    ])
    await browser.keys('Escape')
  })

  // #204: a swipe that starts on a card's edge must scroll, never stretch the card.
  it('has no card edges to drag on a phone, and sets the span with Columns…', async function () {
    // On the board's tab, shown: on mobile a tab that isn't shown has no size.
    await browser.executeObsidian(({ app }) => app.workspace.setActiveLeaf(app.workspace.getLeavesOfType('zyx-plot-board')[0], { focus: true }))
    await browser.pause(300)
    expect(await browser.execute(() => document.querySelectorAll('.zyx-plot.boards-view .board-card .resize-handle').length)).toBe(0)
    await longPress('.board-card', 'Leaves the West behind')
    await browser.$('.menu').waitForExist()
    await browser.execute(() =>
      [...document.querySelectorAll<HTMLElement>('.menu .menu-item')].find((e) => e.querySelector('.menu-item-title')?.textContent?.trim() === 'Columns…')!.click()
    )
    await browser.$('.modal-container select.zyx-span-last').waitForExist()
    await browser.execute(() => {
      const sel = document.querySelector<HTMLSelectElement>('.modal-container select.zyx-span-last')!
      sel.selectedIndex += 1
      sel.dispatchEvent(new Event('change'))
    })
    await pressInModal('Save')
    await browser.waitUntil(
      () =>
        browser.executeObsidian(({ plugins }) => {
          const data = plugins.zyxPlot.store!.board(null)!
          const note = data.notes.find((n) => n.title === 'Leaves the West behind')!
          const card = data.board.cards.find((c) => c.noteUid === note.uid)!
          return card.colEnd !== card.colStart
        }),
      { timeoutMsg: 'the card did not span two columns' }
    )
  })

  it('stacks the Characters tab on a phone, with nothing off the side (#48)', async function () {
    await command('show-characters')
    await browser.$('.workspace-leaf.mod-active .character-layout').waitForExist()
    const shape = await browser.execute(() => {
      const layout = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .character-layout')!
      const list = layout.querySelector<HTMLElement>('.entity-list')!.getBoundingClientRect()
      const form = layout.querySelector<HTMLElement>('.entity-form')!.getBoundingClientRect()
      return { stacked: form.top >= list.bottom - 1, fits: layout.scrollWidth <= layout.clientWidth + 1 }
    })
    expect(shape).toEqual({ stacked: true, fits: true })
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/mobile-characters.png`)
  })

  it('shows several characters at once, the filters folded away (#185, #198)', async function () {
    const seen = await browser.execute(() => {
      const list = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .entity-list')!
      const bottom = list.getBoundingClientRect().bottom
      return [...list.querySelectorAll<HTMLElement>('.entity-row')].filter((r) => r.getBoundingClientRect().bottom <= bottom).length
    })
    expect(seen).toBeGreaterThanOrEqual(4)
  })

  it('fits Project settings on a phone (#48)', async function () {
    await command('project-settings')
    await browser.$('.modal-container .modal').waitForExist()
    const fits = await browser.execute(() => {
      const modal = document.querySelector<HTMLElement>('.modal-container .modal')!
      return modal.getBoundingClientRect().right <= window.innerWidth + 1 && modal.scrollWidth <= modal.clientWidth + 1
    })
    expect(fits).toBe(true)
    // Close it the way a phone does: the ✕ in its header (a phone's modal has no corner close button).
    await browser.execute(() => document.querySelector<HTMLElement>('.modal-container .modal-header-button, .modal-container .modal-close-button')!.click())
    await browser.$('.modal-container').waitForExist({ reverse: true })
  })

  it('zooms the family tree with two fingers (#48)', async function () {
    await command('show-family')
    await browser.$('.workspace-leaf.mod-active .family-view .viewport .node').waitForExist()
    const zoom = (): Promise<number> => browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store!.board(null)!.views[0].zoom)
    const before = await zoom()
    // Two real fingers, through WebDriver: spread from 80px apart to 160px, twice the zoom.
    const at = await browser.execute(() => {
      const r = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .family-view .viewport')!.getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    })
    const finger = (from: number, to: number) =>
      browser
        .action('pointer', { parameters: { pointerType: 'touch' } })
        .move({ x: at.x + from, y: at.y })
        .down()
        .pause(100)
        .move({ x: at.x + to, y: at.y, duration: 300 })
        .up()
    await browser.actions([finger(-40, -80), finger(40, 80)])
    await browser.waitUntil(async () => Math.abs((await zoom()) - before * 2) < 0.01 || (await zoom()) === 4, {
      timeoutMsg: 'the tree did not zoom'
    })
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/mobile-tree.png`)
  })

  it('drags the family tree sideways without opening a sidebar (#208)', async function () {
    await command('show-family')
    await browser.$('.workspace-leaf.mod-active .family-view .viewport .node').waitForExist()
    const panX = (): Promise<number> => browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store!.board(null)!.views[0].panX)
    const open = (): Promise<string[]> =>
      browser.executeObsidian(({ app }) => [app.workspace.leftSplit.collapsed ? '' : 'left', app.workspace.rightSplit.collapsed ? '' : 'right'].filter(Boolean))
    expect(await open()).toEqual([])
    const at = await browser.execute(() => {
      const vp = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .family-view .viewport')!
      const r = vp.getBoundingClientRect()
      const [left, right] = [Math.round(r.left), Math.round(r.right)]
      // A height where both ends are empty canvas: no person there, and no bar of Obsidian's over it.
      const free = (x: number, y: number): boolean => {
        const e = document.elementFromPoint(x, y)
        return !!e && vp.contains(e) && !e.closest('.node, .tree-tools')
      }
      // Well below the Hand and Select buttons: a touch close to a button goes to the button.
      let y = Math.round(vp.querySelector('.tree-tools')!.getBoundingClientRect().bottom) + 25
      while (y < r.bottom && !(free(left + 40, y) && free(right - 40, y))) y += 10
      return { left, right, y }
    })
    for (const [from, to] of [
      [at.right - 40, at.left + 40],
      [at.left + 40, at.right - 40]
    ]) {
      const before = await panX()
      await browser
        .action('pointer', { parameters: { pointerType: 'touch' } })
        .move({ x: from, y: at.y })
        .down()
        .move({ x: to, y: at.y, duration: 250 })
        .up()
        .perform()
      await browser.waitUntil(async () => Math.abs((await panX()) - before) > 50, { timeoutMsg: 'the tree did not move' })
      // A sidebar would have slid in by now: the saved position follows the drag by 0.8 s.
      expect(await open()).toEqual([])
    }
  })

  it('selects people on a tree with a finger, and a long-press only opens their menu (#210)', async function () {
    const TREE = '.workspace-leaf.mod-active .family-view'
    await clickText(`${TREE} .tree-tools button`, 'Select')
    const picked = (): Promise<number> => browser.execute((sel) => document.querySelectorAll(sel).length, `${TREE} .node.picked`)
    const at = await browser.execute((sel) => {
      const vp = document.querySelector(sel)!
      // Everyone on screen: the tests above zoomed in and moved.
      vp.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      for (const n of vp.querySelectorAll('.node:not(.ghost)')) {
        const r = n.getBoundingClientRect()
        const [x, y] = [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]
        if (x > 0 && x < window.innerWidth && n.contains(document.elementFromPoint(x, y))) return { x, y }
      }
      return null
    }, `${TREE} .viewport`)
    expect(at).not.toBeNull()
    const press = async (ms: number): Promise<void> => {
      await browser.action('pointer', { parameters: { pointerType: 'touch' } }).move(at!).down().pause(ms).up().perform()
    }
    await press(50)
    await browser.waitUntil(async () => (await picked()) === 1, { timeoutMsg: 'a tap did not select' })
    // Here the menu is part of the page and opens under the finger, so lifting it clicks an item.
    // A phone sends no click after a long-press.
    await browser.execute(() =>
      window.addEventListener(
        'click',
        (e) => {
          e.preventDefault()
          e.stopImmediatePropagation()
        },
        { capture: true, once: true }
      )
    )
    await press(900)
    await browser.$('.menu').waitForExist()
    expect(await picked()).toBe(1)
    await browser.keys('Escape')
    await browser.$('.menu').waitForExist({ reverse: true })
    await press(50)
    await browser.waitUntil(async () => (await picked()) === 0, { timeoutMsg: 'a second tap did not take them out' })
    await clickText(`${TREE} .tree-tools button`, 'Hand')
  })

  it('makes cards, rows and names larger when the phone’s text is (#194)', async function () {
    // Obsidian on a computer can't enlarge text as Android's Font size does, so this fakes both halves:
    // what the plugin measures, and the cards' and names' text.
    const reopen = async (): Promise<void> => {
      await browser.executeObsidian(async ({ app, plugins }, project) => {
        app.workspace.detachLeavesOfType('zyx-plot-board')
        await plugins.zyxPlot.open(project)
      }, PROJECT)
      await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
    }
    const look = (): Promise<{ card: number; names: number; column: number; screen: number; cut: string[] }> =>
      browser.execute(() => {
        const board = document.querySelector('.workspace-leaf.mod-active .board-main')!
        const box = (sel: string): DOMRect => board.querySelector(sel)!.getBoundingClientRect()
        const cards = [...board.querySelectorAll<HTMLElement>('.board-card:not(.expanded)')]
        return {
          card: box('.board-card:not(.band-card)').height,
          names: box('.grid-corner').width,
          column: box('.col-head').width,
          screen: window.innerWidth,
          // Titles that run past the bottom of their card.
          cut: cards.filter((c) => (c.querySelector('.card-title')?.getBoundingClientRect().bottom ?? 0) > c.getBoundingClientRect().bottom + 1).map((c) => c.innerText)
        }
      })
    await reopen()
    const normal = await look()
    await browser.execute(() => {
      const style = document.head.appendChild(document.createElement('style'))
      style.id = 'zyx-test-large-text'
      style.textContent = `.zyx-text-probe { font-size: 170px !important; }
        .zyx-plot .board-card { font-size: calc(var(--card-font) * 1.7) !important; }`
    })
    try {
      await reopen()
      const large = await look()
      expect(normal.cut).toEqual([])
      expect(large.cut).toEqual([])
      expect(large.card).toBeGreaterThan(normal.card * 1.6)
      expect(large.names).toBeGreaterThan(normal.names * 1.2)
      // A whole column still fits beside the names.
      expect(large.names + large.column).toBeLessThanOrEqual(large.screen)
      // Swapped, the cards are as tall, and nothing is cut.
      await command('swap-rows-columns')
      await browser.$('.workspace-leaf.mod-active .board-grid.swapped .board-card').waitForExist()
      const swapped = await look()
      expect(swapped.cut).toEqual([])
      expect(swapped.card).toBeGreaterThan(normal.card * 1.6)
      await command('swap-rows-columns')
    } finally {
      await browser.execute(() => document.getElementById('zyx-test-large-text')?.remove())
      await reopen()
    }
    expect((await look()).card).toBe(normal.card)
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
