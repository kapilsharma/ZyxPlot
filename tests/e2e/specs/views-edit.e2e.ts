import { browser, expect } from '@wdio/globals'
import { ACTIVE, PROJECT, clickButton, clickText, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

/** Type into a text field of the open form, found by its setting name ("Name", "Label"). */
async function setField(name: string, value: string): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute(
        (n, v) => {
          const row = [...document.querySelectorAll('.workspace-leaf.mod-active .entity-form .setting-item')].find((s) => s.querySelector('.setting-item-name')?.textContent === n)
          const input = row?.querySelector<HTMLInputElement>('input[type="text"], input:not([type])')
          if (!input) return false
          input.value = v
          input.dispatchEvent(new Event('input'))
          return true
        },
        name,
        value
      ),
    { timeoutMsg: `no ${name} field` }
  )
}

const formButton = (text: string): Promise<void> => clickText(`${ACTIVE} .entity-form button`, text)
const characterNames = (): Promise<string[]> => browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.snapshot?.characters.map((c) => c.name) ?? [])
const columnLabels = (): Promise<string[]> => browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.board(null)?.timeline.map((t) => t.label) ?? [])
/** The file of the column labelled `label`, read from the board's timeline folder. */
const columnFile = async (label: string): Promise<string | null> =>
  (await browser.executeObsidian(async ({ app }, dir, l) => {
    for (const f of (await app.vault.adapter.list(dir)).files) {
      const text = await app.vault.adapter.read(f)
      if (text.includes(`label: ${l}\n`)) return f
    }
    return null
  }, `${PROJECT}/boards/dracula/timeline`, label)) as string | null

/** Creating, renaming and deleting in the Characters and Chapters tabs (#118). */
describe('Characters and Chapters tabs', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('adds a character, written as its own file in the project', async function () {
    await clickText(`${ACTIVE} nav.tabs .tab`, 'Characters')
    await clickText(`${ACTIVE} .entity-list-actions button`, '+ Add')
    await setField('Name', 'Arminius Vambery')
    await formButton('Create')
    await browser.waitUntil(async () => (await readVaultFile(`${PROJECT}/characters/arminius-vambery.md`))?.includes('name: Arminius Vambery') ?? false, {
      timeoutMsg: 'no character file'
    })
    await browser.waitUntil(async () => (await characterNames()).includes('Arminius Vambery'), { timeoutMsg: 'not in the project' })
  })

  it('renames it, keeping its file', async function () {
    await clickText(`${ACTIVE} .entity-list .entity-row span`, 'Arminius Vambery')
    await setField('Name', 'Ármin Vámbéry')
    await formButton('Save')
    await browser.waitUntil(async () => (await readVaultFile(`${PROJECT}/characters/arminius-vambery.md`))?.includes('name: Ármin Vámbéry') ?? false, {
      timeoutMsg: 'the new name was not saved'
    })
    expect(await characterNames()).not.toContain('Arminius Vambery')
  })

  it('deletes it everywhere, after a warning', async function () {
    await clickText(`${ACTIVE} .entity-list .entity-row span`, 'Ármin Vámbéry')
    await formButton('Delete')
    // The warning names it as it is now, not as it was when the form opened.
    const message = browser.$('.zyx-confirm-message')
    await message.waitForDisplayed()
    expect(await message.getText()).toContain('Ármin Vámbéry')
    await clickButton('Delete everywhere')
    await browser.waitUntil(async () => (await readVaultFile(`${PROJECT}/characters/arminius-vambery.md`)) === null, { timeoutMsg: 'the file is still there' })
    expect(await characterNames()).not.toContain('Ármin Vámbéry')
  })

  it('adds a chapter', async function () {
    await clickText(`${ACTIVE} nav.tabs .tab`, 'Chapters')
    await clickText(`${ACTIVE} .entity-list-actions button`, '+ Chapter')
    await setField('Label', 'Epilogue')
    await formButton('Create')
    await browser.waitUntil(async () => (await columnLabels()).includes('Epilogue'), { timeoutMsg: 'no Epilogue column' })
    expect(await columnFile('Epilogue')).not.toBeNull()
  })

  it('renames it, in its file', async function () {
    const file = await columnFile('Epilogue')
    await clickText(`${ACTIVE} .zyx-entity-main .tl-label`, 'Epilogue')
    await setField('Label', 'Epilogue, seven years later')
    await formButton('Save')
    await browser.waitUntil(async () => (await columnLabels()).includes('Epilogue, seven years later'), { timeoutMsg: 'the new label was not saved' })
    expect(await columnFile('Epilogue, seven years later')).toBe(file)
  })

  it('deletes it, after a warning', async function () {
    const file = (await columnFile('Epilogue, seven years later'))!
    await clickText(`${ACTIVE} .zyx-entity-main .tl-label`, 'Epilogue, seven years later')
    await formButton('Delete')
    const message = browser.$('.zyx-confirm-message')
    await message.waitForDisplayed()
    expect(await message.getText()).toContain('Delete "Epilogue, seven years later"?')
    await clickButton('Delete')
    await browser.waitUntil(async () => !(await columnLabels()).includes('Epilogue, seven years later'), { timeoutMsg: 'the column is still there' })
    expect(await readVaultFile(file)).toBeNull()
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
