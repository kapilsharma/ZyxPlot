import { browser, expect } from '@wdio/globals'
import { ACTIVE, PROJECT, afterOwnWrite, clickButton, clickText, command, contextMenu, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

/** Set E2E_SHOTS to a folder to look at the tab. */
const SHOTS = process.env.E2E_SHOTS
const NAME = `${ACTIVE} .zyx-place-name`
const NOTE = `${PROJECT}/boards/dracula/notes/a-boy-born-on-the-day.md`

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

  it('opens from its command', async function () {
    await command('show-characters')
    await command('show-places')
    await browser.$(`${ACTIVE} .places-layout`).waitForExist()
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
