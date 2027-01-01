import { browser } from '@wdio/globals'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ACTIVE, freshStart } from '../helpers'
import { addOverlay, click, closeNotes, dragCard, menuItem, pointAt, releaseWindow, rightClick, scenePlayer, setUpWindow, startRecording, stopRecording } from './recorder'

/**
 * The README demo (#135): a 30-second silent tour of the built-in example,
 * recorded from the Obsidian window by ffmpeg while this spec plays it.
 *
 * `npm run demo:video` runs it and makes images/demo.webp from the recording.
 * - DEMO_DIR: where the recording and its GIF / MP4 go (default: a temporary folder).
 * - DEMO_SHOTS=1: no recording, a screenshot at the end of each scene instead,
 *   to check the scenes quickly.
 *
 * Each scene lasts at least SCENE_MS; ten of them make about 30 seconds. The
 * drawn cursor, the captions and the recording are in recorder.ts.
 */

export const DEMO_DIR = process.env.DEMO_DIR ?? join(tmpdir(), 'zyx-plot-demo')
const SHOTS = process.env.DEMO_SHOTS === '1'
const SCENE_MS = 2800

// ── Scenes ───────────────────────────────────────────────────────────────────

const scene = scenePlayer(SCENE_MS, SHOTS ? (no) => join(DEMO_DIR, `scene-${String(no).padStart(2, '0')}.png`) : null)

/** Ids on the Thettana board: a row and a column by name, and the card in that row's first column. */
const thettanaIds = (row: string, col: string): Promise<{ row: string; col: string; card: string }> =>
  browser.executeObsidian(
    ({ plugins }, r, c) => {
      const board = plugins.zyxPlot.store!.snapshot!.boards.find((b) => b.board.name === 'Thettana')!
      const rowId = board.characters.find((x) => x.name === r)!.id
      return {
        row: rowId,
        col: board.timeline.find((x) => x.label === c)!.id,
        card: board.board.cards.find((x) => x.rowId === rowId && x.colStart === board.timeline[0].id)!.id
      }
    },
    row,
    col
  )

// ── The tour ─────────────────────────────────────────────────────────────────

describe('README demo', function () {
  before(async function () {
    rmSync(DEMO_DIR, { recursive: true, force: true })
    mkdirSync(DEMO_DIR, { recursive: true })
    await freshStart()
    // Only the example in the vault, the sidebar shut, notes beside the board.
    await browser.executeObsidian(async ({ app, plugins }) => {
      for (const path of ['Dracula', 'Dracula.zyxp', 'Welcome.md']) {
        const f = app.vault.getAbstractFileByPath(path)
        if (f) await app.vault.delete(f, true)
      }
      app.workspace.leftSplit.collapse()
      plugins.zyxPlot.prefs.boardNoteView = 'panel'
    })
    await setUpWindow()
    await browser.executeObsidian(async ({ plugins }) => {
      await (plugins.zyxPlot as unknown as { createExample(parent: string): Promise<string | null> }).createExample('')
    })
    await browser.$(`${ACTIVE} .board-card`).waitForExist()
    await browser.pause(1500)
    await browser.execute(() => document.querySelectorAll('.notice').forEach((n) => n.remove()))
    await addOverlay()
    if (!SHOTS) await startRecording(join(DEMO_DIR, 'raw.mkv'))
    await browser.pause(400)
  })

  after(async function () {
    await stopRecording()
    await releaseWindow()
  })

  it('plays the tour', async function () {
    const card = `${ACTIVE} .board-card`

    await scene('Plan your story: characters as rows, chapters as columns', async () => {
      await pointAt(`${ACTIVE} .row-head`, 'Aeri', { wait: 1000 })
      await pointAt(`${ACTIVE} .col-head`, 'Status Report', { wait: 700 })
    })

    await scene('Every card is a note in your vault', async () => {
      // Left of the card's ↗ (expand) button.
      await click(card, 'She first find', { at: [0.35, 0.6] })
      await browser.waitUntil(() => browser.executeObsidian(({ app }) => app.workspace.getLeavesOfType('markdown').length > 0))
    })

    await scene('Give a card a status…', async () => {
      await closeNotes()
      await rightClick(card, 'Introduced')
      await menuItem('Status…')
      await menuItem('Draft started', 700)
    })

    await scene('…and a colour', async () => {
      await rightClick(card, 'Introduced')
      await menuItem('Colour…')
      await menuItem('Green', 700)
    })

    const ids = await thettanaIds('Kenera', 'Status Report')
    await scene('Drag a card to another chapter', async () => {
      await dragCard('Introduced', ids)
    })

    await scene('Filter the board by character, chapter, status or place', async () => {
      await click(`${ACTIVE} .board-toolbar button`, 'Filters', { wait: 450 })
      await click(`${ACTIVE} .filter-select-btn`, 'Characters', { wait: 450 })
      await click(`${ACTIVE} .filter-check`, 'Kenera', { wait: 450 })
      await browser.pause(500)
      // Close the list, so the board shows Kenera's row gone.
      await click(`${ACTIVE} .board-filter-bar`, '', { at: [0.97, 0.5], wait: 300 })
    })

    await scene('Swap rows and columns', async () => {
      // Put the filters away, then swap.
      await browser.execute(() => {
        const chip = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-filter-bar .chip')].find((c) => c.innerText.includes('Clear filters'))
        chip?.click()
        document.body.click()
      })
      await browser.executeObsidianCommand('zyx-plot:toggle-filters')
      await click(`${ACTIVE} .board-toolbar button`, 'Swap rows and columns', { wait: 500 })
    })

    await scene('A calendar view, in your world’s own calendars', async () => {
      await browser.execute(() => {
        ;[...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-toolbar button')].find((b) => b.title.startsWith('Show characters as rows again'))?.click()
      })
      await click(`${ACTIVE} .board-tab`, 'World', { wait: 400 })
      await click(`${ACTIVE} .board-toolbar button`, 'Calendar view', { wait: 300 })
      await browser.$(`${ACTIVE} .zyx-cal-item`).waitForExist()
    })

    await scene('Characters, with their properties and notes', async () => {
      await click(`${ACTIVE} nav.tabs .tab`, 'Characters', { wait: 400 })
      await browser.$(`${ACTIVE} .entity-row`).waitForExist()
      // The tab opens on the last board, World; show the story's own board.
      await browser.execute(() => {
        const select = [...document.querySelectorAll<HTMLSelectElement>('.workspace-leaf.mod-active select')].find((s) => [...s.options].some((o) => o.text === 'Thettana'))
        if (!select) return
        select.value = [...select.options].find((o) => o.text === 'Thettana')!.value
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await click(`${ACTIVE} .entity-row`, 'Aeri', { wait: 400 })
    })

    await scene('Zyx Plot — plan your story in Obsidian', async () => {
      await click(`${ACTIVE} nav.tabs .tab`, 'Boards', { wait: 300 })
      await click(`${ACTIVE} .board-tab`, 'Thettana', { wait: 400 })
      await browser.$(`${ACTIVE} .board-card`).waitForExist()
      await pointAt(`${ACTIVE} .board-card`, 'Promoted Aeri', { wait: 600 })
    })
    await browser.pause(400)
  })
})
