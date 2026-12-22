import { browser, expect } from '@wdio/globals'
import { ACTIVE, clickText, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

/** Exports are written next to the project folder: "<project> - <board>.<ext>". */
const FILE = 'Dracula - Dracula'

async function openExport(format: 'markdown' | 'csv'): Promise<void> {
  await clickText(`${ACTIVE} .board-toolbar button`, '📤')
  const select = browser.$('.modal-container select')
  await select.waitForDisplayed()
  await select.selectByAttribute('value', format)
}

const dialogClosed = (): Promise<unknown> => browser.$('.modal-container').waitForExist({ reverse: true })
const waitForFile = (path: string): Promise<unknown> =>
  browser.waitUntil(async () => (await readVaultFile(path)) !== null, { timeoutMsg: `${path} was not written` })

/** The export dialog writes files, and what is in them (#18, #19, #64; #118). */
describe('Export', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  it('writes the board as a Markdown note: the column tree, with each chapter’s note', async function () {
    await openExport('markdown')
    await clickText('.modal-container button', 'Export')
    await dialogClosed()
    await waitForFile(`${FILE}.md`)
    const text = (await readVaultFile(`${FILE}.md`))!
    expect(text.startsWith('# Dracula\n')).toBe(true)
    expect(text).toContain('\n## Scenes\n')
    expect(text).toContain('\n### Part One: Castle Dracula\n')
    expect(text).toContain('\n#### 1 — The Borgo Pass\n')
    // In column order.
    expect(text.indexOf('1 — The Borgo Pass')).toBeLessThan(text.indexOf('2 — Enter Freely'))
    // It opens, to read or to print.
    await browser.waitUntil(() => browser.execute(() => document.querySelector('.workspace-leaf.mod-active .view-header-title')?.textContent === 'Dracula - Dracula'), {
      timeoutMsg: 'the note did not open'
    })
  })

  it('writes an outline without note text, as a second file', async function () {
    await openBoard()
    await openExport('markdown')
    // Include note text: off.
    await browser.execute(() => {
      const row = [...document.querySelectorAll('.modal-container .setting-item')].find((s) => s.querySelector('.setting-item-name')?.textContent === 'Include note text')
      row?.querySelector<HTMLElement>('.checkbox-container')?.click()
    })
    await clickText('.modal-container button', 'Export')
    await dialogClosed()
    await waitForFile(`${FILE} 2.md`)
    const outline = (await readVaultFile(`${FILE} 2.md`))!
    const full = (await readVaultFile(`${FILE}.md`))!
    expect(outline).toContain('#### 1 — The Borgo Pass')
    expect(outline.length).toBeLessThan(full.length)
  })

  it('writes a CSV: chapters across, a row per character, card titles in their cells', async function () {
    await openBoard()
    await openExport('csv')
    await clickText('.modal-container button', 'Export CSV')
    await dialogClosed()
    await waitForFile(`${FILE}.csv`)
    const csv = (await readVaultFile(`${FILE}.csv`))!
    // A byte-order mark, so Excel reads it as UTF-8.
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    const lines = csv.slice(1).split(/\r?\n/)
    expect(lines.some((l) => l.includes('Part One: Castle Dracula'))).toBe(true)
    expect(lines.some((l) => l.includes('1 — The Borgo Pass'))).toBe(true)
    const jonathan = lines.find((l) => l.includes('Jonathan Harker,'))
    expect(jonathan).toContain('Leaves the West behind')
  })

  it('writes an Excel workbook', async function () {
    await openExport('csv')
    await clickText('.modal-container button', 'Export Excel')
    await dialogClosed()
    const bytes = await browser.waitUntil(
      () =>
        browser.executeObsidian(async ({ app }, path) => {
          if (!(await app.vault.adapter.exists(path))) return null
          const b = new Uint8Array(await app.vault.adapter.readBinary(path))
          return { size: b.length, zip: b[0] === 0x50 && b[1] === 0x4b }
        }, `${FILE}.xlsx`),
      { timeoutMsg: 'no workbook written' }
    )
    // An .xlsx is a zip file.
    expect(bytes).toMatchObject({ zip: true })
    expect(bytes!.size).toBeGreaterThan(1000)
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
