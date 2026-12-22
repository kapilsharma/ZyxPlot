import { browser, expect } from '@wdio/globals'
import { ACTIVE, PROJECT, afterOwnWrite, clickButton, clickCard, clickText, command, contextMenu, freshStart, menuItem, openBoard, readVaultFile, toolbar, zyxErrors } from '../helpers'

/** Set E2E_SHOTS to a folder to look at the tab. */
const SHOTS = process.env.E2E_SHOTS
const NAME = `${ACTIVE} .zyx-place-name`
const NOTE = `${PROJECT}/boards/dracula/notes/a-boy-born-on-the-day.md`

/** The card the place is set on, as in the colour spec. */
const CARD = 'Leaves the West behind'
const CARD_NOTE = `${PROJECT}/boards/dracula/notes/leaves-the-west-behind.md`

/** The place icon on the card called `title`, or null. */
const iconOf = (title: string): Promise<string | null> =>
  browser.execute((t) => {
    const card = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card')].find((c) => c.innerText.includes(t))
    return card?.querySelector('.card-place-icon')?.textContent?.trim() ?? null
  }, title)

/** Whether the board draws a card called `title`. */
const cardShown = (title: string): Promise<boolean> =>
  browser.execute((t) => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card')].some((c) => c.innerText.includes(t)), title)
const waitForCard = (title: string, shown: boolean): Promise<unknown> =>
  browser.waitUntil(async () => (await cardShown(title)) === shown, { timeoutMsg: `"${title}" should ${shown ? '' : 'not '}be on the board` })
/** The Place row's cells (#122), as shown: text and hover tip. */
const placeCells = (): Promise<{ text: string; tip: string }[]> =>
  browser.execute(() => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .places-cell')].map((c) => ({ text: c.innerText.trim(), tip: c.title })))
const cardCount = (): Promise<number> => browser.execute(() => document.querySelectorAll('.workspace-leaf.mod-active .board-card').length)

/** The list as shown: "icon name count". */
const listed = (): Promise<string[]> =>
  browser.execute(() =>
    [...document.querySelectorAll('.workspace-leaf.mod-active .places-layout .entity-row')].map((r) =>
      [...r.querySelectorAll('span:not(.entity-note-icon)')].map((s) => s.textContent).join(' ')
    )
  )
const waitForList = (rows: string[]): Promise<unknown> =>
  browser.waitUntil(async () => JSON.stringify(await listed()) === JSON.stringify(rows), { timeoutMsg: `the list never became ${JSON.stringify(rows)}` })

async function addPlace(name: string, icon = ''): Promise<void> {
  await clickText(`${ACTIVE} .places-layout button`, '+ Place')
  await browser.$(NAME).waitForDisplayed()
  await browser.$(NAME).setValue(name)
  if (icon) {
    // WebDriver can't type every emoji, so set it as a paste would.
    await browser.execute((v) => {
      const input = document.querySelector<HTMLInputElement>('.workspace-leaf.mod-active .places-layout .status-icon-input')!
      input.value = v
      input.dispatchEvent(new Event('input'))
    }, icon)
  }
  await clickText(`${ACTIVE} .places-layout .zyx-form-actions button`, 'Create')
}

/** The Places tab (#115): add, rename and delete places. */
describe('Places', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('opens from its tab, and says what places are for', async function () {
    await clickText(`${ACTIVE} nav.tabs .tab`, 'Places')
    await browser.$(`${ACTIVE} .places-layout`).waitForExist()
    expect(await browser.$(`${ACTIVE} .places-layout .entity-form`).getText()).toContain('where your cards happen')
    expect(await readVaultFile(`${PROJECT}/places/castle-dracula.md`)).toBeNull()
  })

  it('adds places, listed by name', async function () {
    await addPlace('Whitby', '⚓')
    await waitForList(['⚓ Whitby 0'])
    await addPlace('Castle Dracula')
    await waitForList(['📍 Castle Dracula 0', '⚓ Whitby 0'])
    const file = await readVaultFile(`${PROJECT}/places/whitby.md`)
    expect(file).toContain('name: Whitby')
    expect(file).toContain('icon: ⚓')
  })

  it('refuses a name already used', async function () {
    await addPlace(' WHITBY ')
    await browser.waitUntil(async () => (await browser.$(`${ACTIVE} .zyx-place-problem`).getText()).includes('already a place called “Whitby”'), {
      timeoutMsg: 'no error shown'
    })
    expect((await listed()).length).toBe(2)
    await clickText(`${ACTIVE} .places-layout .zyx-form-actions button`, 'Cancel')
  })

  it('counts a card once its note names the place', async function () {
    await browser.executeObsidian(async ({ app }, path) => {
      const text = await app.vault.adapter.read(path)
      await app.vault.adapter.write(path, text.replace(/^(title: .*)$/m, '$1\nplaces:\n  - whitby'))
    }, NOTE)
    await waitForList(['📍 Castle Dracula 0', '⚓ Whitby 1'])
  })

  it('renames a place, keeping its file and its card', async function () {
    await clickText(`${ACTIVE} .places-layout .entity-row span`, 'Whitby')
    await browser.waitUntil(async () => (await browser.$(NAME).isExisting()) && (await browser.$(NAME).getValue()) === 'Whitby', { timeoutMsg: 'the place was not selected' })
    await browser.$(NAME).setValue('Whitby Abbey')
    await clickText(`${ACTIVE} .places-layout .zyx-form-actions button`, 'Save')
    await waitForList(['📍 Castle Dracula 0', '⚓ Whitby Abbey 1'])
    expect(await readVaultFile(`${PROJECT}/places/whitby.md`)).toContain('name: Whitby Abbey')
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/places.png`)
  })

  it('takes in a place file changed outside Zyx Plot', async function () {
    await afterOwnWrite()
    await browser.executeObsidian(async ({ app }, path) => {
      await app.vault.adapter.write(path, '---\nid: castle-dracula\ntype: place\nname: The Castle\n---\nHigh in the mountains.\n')
    }, `${PROJECT}/places/castle-dracula.md`)
    await waitForList(['📍 The Castle 0', '⚓ Whitby Abbey 1'])
  })

  it('deletes a place after a warning, and keeps its card', async function () {
    await contextMenu('.entity-row', 'Whitby Abbey', 'Delete…')
    const message = browser.$('.zyx-confirm-message')
    await message.waitForDisplayed()
    expect(await message.getText()).toContain('1 card on 1 board happens in “Whitby Abbey”')
    await clickButton('Delete place')
    await waitForList(['📍 The Castle 0'])
    expect(await readVaultFile(`${PROJECT}/places/whitby.md`)).toBeNull()
    const note = await readVaultFile(NOTE)
    expect(note).toContain('title:')
    expect(note).not.toContain('places:')
  })

  it('sets a place on a card from its menu, and shows its icon', async function () {
    await openBoard()
    await contextMenu('.board-card', CARD, 'Place…', '📍 The Castle')
    await browser.waitUntil(async () => (await readVaultFile(CARD_NOTE))?.includes('places:\n  - castle-dracula') ?? false, { timeoutMsg: 'the place was not saved' })
    await browser.waitUntil(async () => (await iconOf(CARD)) === '📍', { timeoutMsg: 'no icon on the card' })
    // The rest of the note is still there.
    expect((await readVaultFile(CARD_NOTE))!.length).toBeGreaterThan(200)
  })

  it('makes a new place from the card menu', async function () {
    await contextMenu('.board-card', CARD, 'Place…', 'New place…')
    const name = browser.$('.modal-container .zyx-place-name')
    await name.waitForDisplayed()
    await name.setValue('the castle')
    await clickButton('Create')
    await browser.waitUntil(async () => (await browser.$('.modal-container .zyx-place-problem').getText()).includes('already a place'), { timeoutMsg: 'no error in the dialog' })
    await name.setValue('Borgo Pass')
    await clickButton('Create')
    await browser.$('.modal-container').waitForExist({ reverse: true })
    // Added next to the card's place, not instead of it (#124).
    await browser.waitUntil(async () => (await readVaultFile(CARD_NOTE))?.includes('places:\n  - castle-dracula\n  - borgo-pass') ?? false, { timeoutMsg: 'the new place was not added' })
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/place-card.png`)
  })

  it('changes the places in the note popup (#124)', async function () {
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'popup'
    })
    await clickCard(CARD)
    const button = (): ReturnType<typeof browser.$> => browser.$('.zyx-note-popup .zyx-note-place')
    const buttonIs = (text: string): Promise<unknown> =>
      browser.waitUntil(async () => (await button().isExisting()) && (await button().getText()) === text, { timeoutMsg: `the popup's place never read "${text}"` })
    await buttonIs('🗺️ The Castle, Borgo Pass')
    // Picking a place the card has takes it off…
    await button().click()
    await menuItem('📍 The Castle')
    await buttonIs('📍 Borgo Pass')
    // …and picking it again adds it, at the end.
    await button().click()
    await menuItem('📍 The Castle')
    await browser.waitUntil(async () => (await readVaultFile(CARD_NOTE))?.includes('places:\n  - borgo-pass\n  - castle-dracula') ?? false, { timeoutMsg: 'the popup did not add the place' })
    await buttonIs('🗺️ Borgo Pass, The Castle')
    // Picking it again takes it off.
    await button().click()
    await menuItem('📍 Borgo Pass')
    await browser.waitUntil(async () => /places:\n {2}- castle-dracula\n(?! {2}-)/.test((await readVaultFile(CARD_NOTE)) ?? ''), { timeoutMsg: 'the popup did not take the place off' })
    await buttonIs('📍 The Castle')
    await browser.keys('Escape')
    await browser.$('.zyx-note-popup').waitForExist({ reverse: true })
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'tab'
    })
  })

  it('shows one 🗺️ for a card with several places, naming them in the tip (#124)', async function () {
    const tipOf = (title: string): Promise<string | null> =>
      browser.execute((t) => {
        const card = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card')].find((c) => c.innerText.includes(t))
        return card?.querySelector<HTMLElement>('.card-place-icon')?.title ?? null
      }, title)
    await contextMenu('.board-card', CARD, 'Place…', '📍 Borgo Pass')
    await browser.waitUntil(async () => (await iconOf(CARD)) === '🗺️', { timeoutMsg: 'no 🗺️ on the card' })
    expect(await tipOf(CARD)).toBe('Places: 📍 The Castle, 📍 Borgo Pass')
    // The Place row names both.
    await browser.waitUntil(async () => (await placeCells()).some((c) => c.text === '📍 Borgo Pass, 📍 The Castle'), { timeoutMsg: 'the Place row does not name both' })
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/several-places.png`)
    // Picked again in the menu, it comes off.
    await contextMenu('.board-card', CARD, 'Place…', '📍 Borgo Pass')
    await browser.waitUntil(async () => (await iconOf(CARD)) === '📍', { timeoutMsg: 'the card still shows several places' })
  })

  it('filters the board by place', async function () {
    await command('toggle-filters')
    await browser.$(`${ACTIVE} .board-filter-bar`).waitForExist()
    await clickText(`${ACTIVE} .filter-select-btn`, 'Place: All ▾')
    const options = await browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active .filter-popover-list .filter-check')].map((c) => c.textContent))
    expect(options).toEqual(['📍 Borgo Pass', '📍 The Castle', 'No place'])

    // The list floats over the board, inside the tab.
    const list = await browser.execute(() => {
      const leaf = document.querySelector('.workspace-leaf.mod-active')!
      const pop = leaf.querySelector('.filter-popover')!.getBoundingClientRect()
      const bar = leaf.querySelector('.board-filter-bar')!.getBoundingClientRect()
      return { floats: pop.bottom > bar.bottom, inside: pop.right <= bar.right && pop.left >= bar.left }
    })
    expect(list).toEqual({ floats: true, inside: true })

    // Another card near the top: the board draws only the cards on screen.
    const other = await browser.execute(
      (t) => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card')].map((c) => c.innerText.trim()).find((x) => x && !x.includes(t))!.split('\n').at(-1)!,
      CARD
    )

    // Only the cards with no place.
    await clickText(`${ACTIVE} .filter-check`, '📍 The Castle')
    await waitForCard(CARD, false)
    expect(await cardShown(other)).toBe(true)

    // Only the cards in one place.
    await clickText(`${ACTIVE} .filter-popover-actions button`, 'Clear')
    await browser.waitUntil(async () => (await cardCount()) === 0, { timeoutMsg: 'Clear left cards on the board' })
    await clickText(`${ACTIVE} .filter-check`, '📍 The Castle')
    await waitForCard(CARD, true)
    expect(await cardCount()).toBe(1)
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/place-filter.png`)

    await clickText(`${ACTIVE} .board-filter-bar .chip`, 'Clear filters ✕')
    await waitForCard(other, true)
    await waitForCard(CARD, true)
    await command('toggle-filters')
  })

  it('shows where each column happens in the Place row (#122)', async function () {
    await browser.waitUntil(async () => (await placeCells()).some((c) => c.text === '📍 The Castle'), { timeoutMsg: 'no place in the Place row' })
    const cell = (await placeCells()).find((c) => c.text === '📍 The Castle')!
    expect(cell.tip).toContain(`📍 The Castle: ${CARD} (`)
    // Only the card's column: no other card has a place.
    expect((await placeCells()).filter((c) => c.text).length).toBe(1)
    // On top of the band, as a thin row, view only.
    const head = await browser.execute(() => {
      const grid = document.querySelector('.workspace-leaf.mod-active .board-grid')!
      // Only the Dates row may come before it.
      const first = grid.querySelector('.row-head.band-head:not(.dates-head)')
      const place = grid.querySelector<HTMLElement>('.places-head')!
      const anyRow = grid.querySelector<HTMLElement>('.row-head[data-rowid]:not(.band-head)')!
      return { first: first === place, thinner: place.getBoundingClientRect().height < anyRow.getBoundingClientRect().height }
    })
    expect(head).toEqual({ first: true, thinner: true })
    if (SHOTS) await browser.saveScreenshot(`${SHOTS}/place-row.png`)
  })

  it('hides the Place row from the show/hide menu, and shows it again (#122)', async function () {
    await toolbar('Show or hide rows')
    await menuItem('Place row')
    await browser.waitUntil(async () => !(await browser.$(`${ACTIVE} .places-head`).isExisting()), { timeoutMsg: 'the Place row stayed' })
    await toolbar('Show or hide rows')
    await menuItem('Place row')
    await browser.waitUntil(async () => await browser.$(`${ACTIVE} .places-head`).isExisting(), { timeoutMsg: 'the Place row did not come back' })
  })

  it('draws the Place row as a thin column on a swapped board (#122)', async function () {
    await toolbar('Swap rows and columns')
    await browser.waitUntil(async () => (await placeCells()).length > 0 && (await browser.$(`${ACTIVE} .board-grid.swapped`).isExisting()), { timeoutMsg: 'not swapped' })
    expect((await placeCells()).some((c) => c.text === '📍 The Castle')).toBe(true)
    const w = await browser.execute(() => document.querySelector<HTMLElement>('.workspace-leaf.mod-active .places-cell')!.getBoundingClientRect().width)
    expect(w).toBeLessThan(40)
    await toolbar('Show characters as rows again')
    await browser.$(`${ACTIVE} .board-grid.swapped`).waitForExist({ reverse: true })
  })

  it('takes the place off again, and the Place row goes: no card on the board has a place', async function () {
    await contextMenu('.board-card', CARD, 'Place…', 'No place')
    await browser.waitUntil(async () => !(await readVaultFile(CARD_NOTE))?.includes('places:'), { timeoutMsg: 'the place is still in the note' })
    await browser.waitUntil(async () => (await iconOf(CARD)) === null, { timeoutMsg: 'the icon is still on the card' })
    await browser.waitUntil(async () => !(await browser.$(`${ACTIVE} .places-head`).isExisting()), { timeoutMsg: 'the Place row stayed' })
  })

  it('opens from its command', async function () {
    await command('show-characters')
    await command('show-places')
    await browser.$(`${ACTIVE} .places-layout`).waitForExist()
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
