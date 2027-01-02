import { browser } from '@wdio/globals'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ACTIVE, clickCard, clickText, freshStart } from '../helpers'

/**
 * The README screenshots (#153): images/01-board.png … 06-settings-2.png, taken
 * from the "Zyx Stories" example in the public vault (the Thettana board), in a
 * throwaway Obsidian of a fixed size.
 *
 * `npm run readme:shots` builds and runs it. Local only: not part of
 * `npm run test:e2e` or CI. images/demo.webp is made by `npm run demo:video`.
 * - README_SHOTS: another folder for the pictures (default: images/).
 * - ZYXPLOT_EXAMPLE_DIR: another copy of the example (default: the public
 *   vault's Projects/ZyxPlot/Zyx Stories, as `npm run example:sync` uses).
 *
 * Look at every picture before committing it: they go public with the README.
 */

const SHOTS = resolve(process.env.README_SHOTS ?? 'images')
const SOURCE = resolve(process.env.ZYXPLOT_EXAMPLE_DIR ?? join('..', '..', 'ZyxPublicObsidian', 'Projects', 'ZyxPlot', 'Zyx Stories'))
const ROOT = 'Zyx Stories'
const BOARD = 'Thettana'
/** The window's content size, in CSS px. */
const WIDTH = 1440
const HEIGHT = 900

/** Every file of the example, as vault paths and base64, as `npm run example:sync` picks them (plus pictures). */
function exampleFiles(): { path: string; data: string }[] {
  if (!existsSync(join(SOURCE, 'project.json'))) throw new Error(`No example project at ${SOURCE} (no project.json). Set ZYXPLOT_EXAMPLE_DIR to its folder.`)
  const out: { path: string; data: string }[] = []
  const walk = (dir: string, rel: string): void => {
    for (const name of readdirSync(dir)) {
      // No dotfiles and no StoryLine backups.
      if (name.startsWith('.')) continue
      const full = join(dir, name)
      const path = rel ? `${rel}/${name}` : name
      if (statSync(full).isDirectory()) walk(full, path)
      else out.push({ path, data: readFileSync(full).toString('base64') })
    }
  }
  walk(SOURCE, '')
  return out
}

/** Notices ("Created …") come and go: keep them out, then save the window, or one element of it. */
async function shot(name: string, element?: string): Promise<void> {
  await browser.execute(() => document.querySelectorAll('.notice').forEach((n) => n.remove()))
  await browser.pause(500)
  const file = join(SHOTS, `${name}.png`)
  if (element) await browser.$(element).saveScreenshot(file)
  else await browser.saveScreenshot(file)
}

const tab = (name: string): Promise<void> => clickText(`${ACTIVE} nav.tabs .tab`, name)

/** Show the Thettana board in a board picker of the active tab (Characters, Family). */
const pickThettana = (): Promise<void> =>
  browser.execute((board) => {
    const select = [...document.querySelectorAll<HTMLSelectElement>('.workspace-leaf.mod-active select')].find((s) => [...s.options].some((o) => o.text === board))
    if (!select) return
    select.value = [...select.options].find((o) => o.text === board)!.value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  }, BOARD)

const closeNotes = (): Promise<void> =>
  browser.executeObsidian(({ app }) => app.workspace.getLeavesOfType('markdown').forEach((l) => l.detach()))

describe('README screenshots', function () {
  before(async function () {
    const files = exampleFiles()
    mkdirSync(SHOTS, { recursive: true })
    await freshStart()
    // Only the example in the vault, the sidebar shut.
    await browser.executeObsidian(async ({ app }) => {
      for (const path of ['Dracula', 'Dracula.zyxp', 'Welcome.md']) {
        const f = app.vault.getAbstractFileByPath(path)
        if (f) await app.vault.delete(f, true)
      }
      app.workspace.leftSplit.collapse()
    })
    // The same size every run (WebDriver can't resize Electron).
    await browser.execute(
      (w, h) => {
        const req = (window as unknown as { require: (m: string) => { remote?: { getCurrentWindow(): { unmaximize(): void; setContentSize(w: number, h: number): void } } } }).require
        const win = req('electron').remote?.getCurrentWindow()
        win?.unmaximize()
        win?.setContentSize(w, h)
      },
      WIDTH,
      HEIGHT
    )
    // Copy the public example into the vault, then open it as a person would.
    await browser.executeObsidian(
      async ({ app, plugins }, root, list) => {
        const folder = async (path: string): Promise<void> => {
          if (!app.vault.getAbstractFileByPath(path)) await app.vault.createFolder(path)
        }
        await folder(root)
        for (const { path, data } of list) {
          const parts = path.split('/')
          for (let i = 1; i < parts.length; i++) await folder(`${root}/${parts.slice(0, i).join('/')}`)
          const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
          await app.vault.createBinary(`${root}/${path}`, bytes.buffer)
        }
        const plugin = plugins.zyxPlot as unknown as { links: { ensure(root: string, open: boolean): Promise<void> }; open(root: string): Promise<void> }
        await plugin.links.ensure(root, false)
        await plugin.open(root)
      },
      ROOT,
      files
    )
    await browser.$(`${ACTIVE} .board-card`).waitForExist()
    await clickText(`${ACTIVE} .board-tab`, BOARD)
    await browser.pause(1000)
  })

  it('01: the board', async function () {
    await browser.$(`${ACTIVE} .board-card`).waitForExist()
    await shot('01-board')
  })

  it('02: a card’s note beside the board', async function () {
    await browser.executeObsidian(({ app, plugins }) => {
      plugins.zyxPlot.prefs.boardNoteView = 'panel'
      // No red spell-check lines under the story's own words.
      ;(app.vault as unknown as { setConfig(key: string, value: unknown): void }).setConfig('spellcheck', false)
    })
    await clickCard('She first find')
    await browser.waitUntil(() => browser.executeObsidian(({ app }) => app.workspace.getLeavesOfType('markdown').length > 0), { timeoutMsg: 'the note did not open' })
    await browser.pause(800)
    // No blinking text cursor in the note.
    await browser.execute(() => (document.activeElement as HTMLElement | null)?.blur())
    await shot('02-card')
    await closeNotes()
  })

  it('03: the Characters tab', async function () {
    await tab('Characters')
    await browser.$(`${ACTIVE} .entity-row`).waitForExist()
    await pickThettana()
    await clickText(`${ACTIVE} .entity-row`, 'Aeri')
    await shot('03-character')
  })

  it('04: Aeri’s family tree', async function () {
    await tab('Family')
    await clickText(`${ACTIVE} .family-view .tabs .tab`, 'FreeFlowing')
    await browser.$(`${ACTIVE} .family-view .node`).waitForExist()
    await browser.execute(() => document.querySelector('.workspace-leaf.mod-active .family-view .viewport')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    await shot('04-family-tree')
  })

  it('05, 06: project settings, top and bottom', async function () {
    await tab('Settings')
    await browser.$('.modal-container .modal').waitForDisplayed()
    await shot('05-settings-1', '.modal-container .modal')
    // The second picture is the end of the dialog: rows, card statuses and its buttons.
    await browser.execute(() => {
      const buttons = [...document.querySelectorAll<HTMLElement>('.modal-container button')].find((b) => b.textContent === 'Save project settings')
      buttons?.scrollIntoView({ block: 'end' })
    })
    await shot('06-settings-2', '.modal-container .modal')
    await clickText('.modal-container button', 'Cancel')
    await browser.$('.modal-container').waitForExist({ reverse: true })
  })
})
