import { browser, expect } from '@wdio/globals'
import { command, freshStart, readVaultFile, zyxErrors } from '../helpers'

const opened = (): Promise<string | null> => browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root ?? null)

/** The built-in example project (#80): one command writes it into the vault and opens it. */
describe('Example project', function () {
  before(async function () {
    await freshStart()
  })

  it('the command asks for a folder, writes the example there and opens it', async function () {
    await command('create-example-project')
    await browser.$('.prompt input').waitForDisplayed()
    // The vault root is listed as "/".
    await browser.waitUntil(
      () =>
        browser.execute(() => {
          const root = [...document.querySelectorAll<HTMLElement>('.prompt .suggestion-item')].find((e) => e.textContent?.trim() === '/')
          root?.click()
          return !!root
        }),
      { timeoutMsg: 'the folder picker does not list the vault root' }
    )

    await browser.waitUntil(async () => (await opened()) === 'Zyx Stories', { timeoutMsg: 'the example did not open' })
    const project = JSON.parse((await readVaultFile('Zyx Stories/project.json'))!)
    expect(project.schemaVersion).toBe(5)
    expect(project.created).toBe(new Date().toISOString().slice(0, 10))
    expect(await readVaultFile('Zyx Stories.zyxp')).not.toBeNull()
    await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
  })

  it('never writes over it: a second copy is "Zyx Stories (2)"', async function () {
    const root = await browser.executeObsidian(({ plugins }) =>
      (plugins.zyxPlot as unknown as { createExample(parent: string): Promise<string | null> }).createExample('')
    )
    expect(root).toBe('Zyx Stories (2)')
    expect(await readVaultFile('Zyx Stories (2).zyxp')).not.toBeNull()
    await browser.waitUntil(async () => (await opened()) === 'Zyx Stories (2)', { timeoutMsg: 'the second copy did not open' })
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
