import { browser } from '@wdio/globals'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ACTIVE, freshStart } from '../helpers'

/**
 * The README demo (#135): a 30-second silent tour of the built-in example,
 * recorded from the Obsidian window by ffmpeg while this spec plays it.
 *
 * `npm run demo:video` runs it and makes images/demo.webp from the recording.
 * - DEMO_DIR: where the recording and its GIF / MP4 go (default: a temporary folder).
 * - DEMO_SHOTS=1: no recording, a screenshot at the end of each scene instead,
 *   to check the scenes quickly.
 *
 * WebDriver clicks don't move the real mouse, so the page gets a drawn cursor
 * that glides to each target and pulses on click, and a caption banner, as
 * the video has no sound. Each scene lasts at least SCENE_MS; ten of them
 * make about 30 seconds.
 */

export const DEMO_DIR = process.env.DEMO_DIR ?? join(tmpdir(), 'zyx-plot-demo')
const SHOTS = process.env.DEMO_SHOTS === '1'
const SCENE_MS = 2800
/** The window's content size, in CSS px. Even sizes keep video encoders happy at any display scale. */
const WIDTH = 1120
const HEIGHT = 720

// ── The drawn cursor and the caption ────────────────────────────────────────

/** Add the cursor, the caption banner and the drag ghost to the page. */
async function addOverlay(): Promise<void> {
  await browser.execute(() => {
    document.getElementById('zyx-demo-style')?.remove()
    document.querySelectorAll('.zyx-demo').forEach((e) => e.remove())
    const style = document.createElement('style')
    style.id = 'zyx-demo-style'
    style.textContent = `
      .zyx-demo { position: fixed; pointer-events: none; z-index: 100000; }
      #zyx-demo-cursor { left: 0; top: 0; width: 22px; height: 22px; transition: transform 550ms cubic-bezier(.4,0,.2,1); }
      #zyx-demo-cursor svg { filter: drop-shadow(0 1px 2px rgba(0,0,0,.6)); }
      #zyx-demo-ring { left: 0; top: 0; width: 34px; height: 34px; margin: -17px 0 0 -17px; border-radius: 50%;
        border: 3px solid #a78bfa; opacity: 0; }
      #zyx-demo-ring.pulse { animation: zyx-demo-pulse 450ms ease-out; }
      @keyframes zyx-demo-pulse { from { opacity: 1; transform: var(--at) scale(.4); } to { opacity: 0; transform: var(--at) scale(1.4); } }
      #zyx-demo-caption { left: 50%; bottom: 28px; transform: translateX(-50%); max-width: 80%;
        padding: 10px 22px; border-radius: 10px; background: rgba(20,16,32,.92); color: #fff;
        font: 600 20px/1.3 var(--font-interface, sans-serif); text-align: center;
        box-shadow: 0 4px 18px rgba(0,0,0,.45); border: 1px solid #7c3aed; transition: opacity 200ms; }
      #zyx-demo-caption:empty { opacity: 0; }
      #zyx-demo-shield { inset: 0; pointer-events: auto; z-index: 99999; }
      #zyx-demo-ghost { left: 0; top: 0; opacity: .85; transition: transform 700ms cubic-bezier(.4,0,.2,1); }
    `
    document.head.appendChild(style)
    const add = (id: string, html = ''): HTMLElement => {
      const e = document.createElement('div')
      e.id = id
      e.className = 'zyx-demo'
      e.innerHTML = html
      document.body.appendChild(e)
      return e
    }
    // Takes the real mouse's hovers, so no tooltip pops up wherever it rests.
    // The tour's clicks are sent to their targets directly.
    add('zyx-demo-shield')
    add('zyx-demo-caption')
    add('zyx-demo-ring')
    const cursor = add(
      'zyx-demo-cursor',
      '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2 L3 18 L7.5 14 L10.5 20.5 L13.5 19 L10.5 12.8 L16.5 12.8 Z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>'
    )
    cursor.style.transform = `translate(${innerWidth * 0.6}px, ${innerHeight * 0.55}px)`
  })
}

async function caption(text: string): Promise<void> {
  await browser.execute((t) => {
    document.getElementById('zyx-demo-caption')!.textContent = t
  }, text)
}

/**
 * Glide the cursor to the first element matching `selector` that shows `text`
 * (any, when empty) and is on screen, and mark it data-demo="target".
 * `at` picks the point inside it, as fractions of its width and height.
 */
async function pointAt(selector: string, text = '', { at = [0.5, 0.5] as [number, number], wait = 600 } = {}): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute(
        (sel, t, ax, ay) => {
          document.querySelectorAll('[data-demo]').forEach((e) => e.removeAttribute('data-demo'))
          const hit = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => {
            if (t && !e.innerText.includes(t) && !e.title.startsWith(t)) return false
            const r = e.getBoundingClientRect()
            return r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
          })
          if (!hit) return false
          hit.setAttribute('data-demo', 'target')
          const r = hit.getBoundingClientRect()
          const x = r.left + r.width * ax
          const y = r.top + r.height * ay
          document.getElementById('zyx-demo-cursor')!.style.transform = `translate(${x}px, ${y}px)`
          ;(window as unknown as { __demoAt: [number, number] }).__demoAt = [x, y]
          return true
        },
        selector,
        text,
        at[0],
        at[1]
      ),
    { timeoutMsg: `nothing to point at: "${text}" in ${selector}` }
  )
  await browser.pause(wait)
}

/** The click pulse where the cursor is. */
async function pulse(): Promise<void> {
  await browser.execute(() => {
    const [x, y] = (window as unknown as { __demoAt: [number, number] }).__demoAt
    const ring = document.getElementById('zyx-demo-ring')!
    ring.style.setProperty('--at', `translate(${x}px, ${y}px)`)
    ring.style.transform = `translate(${x}px, ${y}px)`
    ring.classList.remove('pulse')
    void ring.offsetWidth
    ring.classList.add('pulse')
  })
}

/** Point at an element, then click it as a user would. */
async function click(selector: string, text = '', opts: { at?: [number, number]; wait?: number } = {}): Promise<void> {
  await pointAt(selector, text, opts)
  await pulse()
  await browser.execute(() => document.querySelector<HTMLElement>('[data-demo="target"]')!.click())
}

/** Point at an element, then right-click it. */
async function rightClick(selector: string, text = ''): Promise<void> {
  await pointAt(selector, text)
  await pulse()
  await browser.execute(() => {
    const [x, y] = (window as unknown as { __demoAt: [number, number] }).__demoAt
    document
      .querySelector<HTMLElement>('[data-demo="target"]')!
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }))
  })
}

/** Pick a menu item: by title, or the first whose title contains `text`. */
const menuItem = (text: string, wait = 450): Promise<void> => click('.menu .menu-item', text, { wait })

// ── Scenes ───────────────────────────────────────────────────────────────────

let sceneNo = 0

/** One scene: its caption, its steps, then a hold until SCENE_MS is up. */
async function scene(text: string, steps: () => Promise<void>): Promise<void> {
  const start = Date.now()
  await caption(text)
  await steps()
  const left = SCENE_MS - (Date.now() - start)
  if (left > 0) await browser.pause(left)
  sceneNo++
  if (SHOTS) await browser.saveScreenshot(join(DEMO_DIR, `scene-${String(sceneNo).padStart(2, '0')}.png`))
}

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

const closeNotes = (): Promise<void> =>
  browser.executeObsidian(({ app }) => app.workspace.getLeavesOfType('markdown').forEach((l) => l.detach()))

// ── Recording ────────────────────────────────────────────────────────────────

let ffmpeg: ChildProcess | null = null

/**
 * Start ffmpeg on the part of the screen the Obsidian window's content covers
 * (capturing the window itself gives black frames: Chromium draws it on the
 * GPU), and wait until frames are coming in.
 */
async function startRecording(): Promise<void> {
  type Rect = { x: number; y: number; width: number; height: number }
  type Remote = { getCurrentWindow(): { getContentBounds(): Rect }; screen: { getDisplayMatching(r: Rect): { scaleFactor: number } } }
  const area = await browser.execute(() => {
    const remote = (window as unknown as { require: (m: string) => { remote: Remote } }).require('electron').remote
    const b = remote.getCurrentWindow().getContentBounds()
    const scale = remote.screen.getDisplayMatching(b).scaleFactor
    // In screen pixels, at even sizes.
    const even = (n: number): number => Math.floor((n * scale) / 2) * 2
    return { x: Math.round(b.x * scale), y: Math.round(b.y * scale), width: even(b.width), height: even(b.height) }
  })
  ffmpeg = spawn(
    'ffmpeg',
    ['-y', '-hide_banner', '-f', 'gdigrab', '-framerate', '30', '-draw_mouse', '0',
      '-offset_x', String(area.x), '-offset_y', String(area.y), '-video_size', `${area.width}x${area.height}`, '-i', 'desktop',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0',
      join(DEMO_DIR, 'raw.mkv')],
    { stdio: ['pipe', 'ignore', 'pipe'] }
  )
  let log = ''
  await new Promise<void>((resolve, reject) => {
    ffmpeg!.stderr!.on('data', (d: Buffer) => {
      log += d.toString()
      if (/frame=\s*\d+/.test(log)) resolve()
    })
    ffmpeg!.on('exit', (code) => reject(new Error(`ffmpeg stopped (${code}):\n${log}`)))
    ffmpeg!.on('error', reject)
  })
}

async function stopRecording(): Promise<void> {
  if (!ffmpeg) return
  const done = new Promise((resolve) => ffmpeg!.on('exit', resolve))
  ffmpeg.stdin!.write('q')
  await done
  ffmpeg = null
}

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
    // A fixed window size, kept in front of other windows while it records.
    await browser.execute(
      (w, h) => {
        const req = (window as unknown as { require: (m: string) => { remote?: { getCurrentWindow(): { unmaximize(): void; setContentSize(w: number, h: number): void; setPosition(x: number, y: number): void; setAlwaysOnTop(on: boolean): void; focus(): void } } } }).require
        const win = req('electron').remote?.getCurrentWindow()
        win?.unmaximize()
        win?.setContentSize(w, h)
        win?.setPosition(40, 40)
        win?.setAlwaysOnTop(true)
        win?.focus()
      },
      WIDTH,
      HEIGHT
    )
    await browser.executeObsidian(async ({ plugins }) => {
      await (plugins.zyxPlot as unknown as { createExample(parent: string): Promise<string | null> }).createExample('')
    })
    await browser.$(`${ACTIVE} .board-card`).waitForExist()
    await browser.pause(1500)
    await browser.execute(() => document.querySelectorAll('.notice').forEach((n) => n.remove()))
    await addOverlay()
    if (!SHOTS) await startRecording()
    await browser.pause(400)
  })

  after(async function () {
    await stopRecording()
    await browser.execute(() => {
      const req = (window as unknown as { require: (m: string) => { remote?: { getCurrentWindow(): { setAlwaysOnTop(on: boolean): void } } } }).require
      req('electron').remote?.getCurrentWindow().setAlwaysOnTop(false)
    })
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
      await pointAt(card, 'Introduced', { wait: 450 })
      await pulse()
      // A copy of the card follows the cursor; the drop itself is the same
      // drag-and-drop event a mouse sends.
      await browser.execute((row, col) => {
        const from = document.querySelector<HTMLElement>('[data-demo="target"]')!
        const cell = document.querySelector<HTMLElement>(`.workspace-leaf.mod-active .cell[data-row="${row}"][data-col="${col}"]`)!
        const a = from.getBoundingClientRect()
        const b = cell.getBoundingClientRect()
        const ghost = from.cloneNode(true) as HTMLElement
        ghost.id = 'zyx-demo-ghost'
        ghost.classList.add('zyx-demo')
        ghost.style.width = `${a.width}px`
        ghost.style.height = `${a.height}px`
        ghost.style.transform = `translate(${a.left}px, ${a.top}px)`
        document.body.appendChild(ghost)
        const dx = b.left + 8 - a.left
        requestAnimationFrame(() => {
          ghost.style.transform = `translate(${a.left + dx}px, ${a.top}px)`
          const [x, y] = (window as unknown as { __demoAt: [number, number] }).__demoAt
          document.getElementById('zyx-demo-cursor')!.style.transition = 'transform 700ms cubic-bezier(.4,0,.2,1)'
          document.getElementById('zyx-demo-cursor')!.style.transform = `translate(${x + dx}px, ${y}px)`
        })
      }, ids.row, ids.col)
      await browser.pause(800)
      await browser.execute(
        (cardId, row, col) => {
          document.getElementById('zyx-demo-ghost')?.remove()
          document.getElementById('zyx-demo-cursor')!.style.transition = ''
          const cell = document.querySelector<HTMLElement>(`.workspace-leaf.mod-active .cell[data-row="${row}"][data-col="${col}"]`)!
          const dt = new DataTransfer()
          dt.setData('text/plain', cardId)
          cell.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
          cell.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
        },
        ids.card,
        ids.row,
        ids.col
      )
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
