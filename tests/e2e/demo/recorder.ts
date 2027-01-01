import { browser } from '@wdio/globals'
import { spawn, type ChildProcess } from 'node:child_process'
import { ACTIVE } from '../helpers'

/**
 * What the recorded videos share: the README demo (readme-demo.e2e.ts, #135)
 * and the three clips (../clips/, #189). A spec plays scenes in a throwaway
 * Obsidian while ffmpeg records the window.
 *
 * WebDriver clicks don't move the real mouse, so the page gets a drawn cursor
 * that glides to each target and pulses on click, and a caption banner, as
 * the videos have no sound.
 */

/** The window's content size, in CSS px. Even sizes keep video encoders happy at any display scale. */
const WIDTH = 1120
const HEIGHT = 720

// ── The drawn cursor and the caption ────────────────────────────────────────

/** Add the cursor, the caption banner and the drag ghost to the page. */
export async function addOverlay(): Promise<void> {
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
      #zyx-demo-ghost { left: 0; top: 0; opacity: .85; transform-origin: 0 0; transition: transform 700ms cubic-bezier(.4,0,.2,1); }
      #zyx-demo-card { inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
        padding: 0 9%; text-align: center; color: #fff; background: rgba(14,11,24,.84); backdrop-filter: blur(3px);
        font-family: var(--font-interface, sans-serif); opacity: 0; transition: opacity 350ms; z-index: 100001; }
      #zyx-demo-card.on { opacity: 1; }
      #zyx-demo-card svg { width: 96px; height: 96px; }
      #zyx-demo-card .title { font-size: 50px; font-weight: 700; line-height: 1.2; text-wrap: balance; }
      #zyx-demo-card .sub { font-size: 27px; font-weight: 500; line-height: 1.35; color: #cfc4ff; }
      .app-container { transform-origin: 0 0; transition: transform 800ms cubic-bezier(.4,0,.2,1); }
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
    add('zyx-demo-card')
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
export async function pointAt(selector: string, text = '', { at = [0.5, 0.5] as [number, number], wait = 600 } = {}): Promise<void> {
  const find = (): Promise<unknown> =>
    browser.waitUntil(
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
  await find()
  await browser.pause(wait)
  // The board may have redrawn meanwhile (after a note closes, say): mark the new element.
  if (!(await browser.$('[data-demo="target"]').isExisting())) await find()
}

/** The click pulse where the cursor is. */
export async function pulse(): Promise<void> {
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
export async function click(selector: string, text = '', opts: { at?: [number, number]; wait?: number } = {}): Promise<void> {
  await pointAt(selector, text, opts)
  await pulse()
  // With the cursor's place, so a menu it opens shows there.
  await browser.execute(() => {
    const [x, y] = (window as unknown as { __demoAt: [number, number] }).__demoAt
    document
      .querySelector<HTMLElement>('[data-demo="target"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y }))
  })
}

/** Point at an element, then right-click it. */
export async function rightClick(selector: string, text = ''): Promise<void> {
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
export const menuItem = (text: string, wait = 450): Promise<void> => click('.menu .menu-item', text, { wait })

// ── Zoom and cards ──────────────────────────────────────────────────────────

/** How long a zoom takes, in ms: a little over the transition in the overlay's style. */
const ZOOM_MS = 850

/**
 * Zoom the window in to `scale`, centred on the first element matching
 * `selector` that shows `text` (any, when empty), without going past the
 * window's edges. From one zoom to another it pans. The cursor and the caption
 * keep their size.
 */
export async function zoomTo(selector: string, text: string, scale: number): Promise<void> {
  const found = await browser.execute(
    (sel, t, z) => {
      const hit = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.getBoundingClientRect().width > 0 && (!t || e.innerText.includes(t) || e.title.startsWith(t)))
      if (!hit) return false
      const app = document.querySelector<HTMLElement>('.app-container')!
      const now = new DOMMatrix(getComputedStyle(app).transform)
      const r = hit.getBoundingClientRect()
      const keep = (n: number, size: number): number => Math.min(0, Math.max(size - size * z, n))
      const x = keep(innerWidth / 2 - ((r.left + r.width / 2 - now.e) / now.a) * z, innerWidth)
      const y = keep(innerHeight / 2 - ((r.top + r.height / 2 - now.f) / now.a) * z, innerHeight)
      app.style.transform = `translate(${x}px, ${y}px) scale(${z})`
      return true
    },
    selector,
    text,
    scale
  )
  if (!found) throw new Error(`nothing to zoom to: "${text}" in ${selector}`)
  await browser.pause(ZOOM_MS)
}

/** Back to the whole window. */
export async function zoomOut(): Promise<void> {
  await browser.execute(() => {
    document.querySelector<HTMLElement>('.app-container')!.style.transform = 'translate(0px, 0px) scale(1)'
  })
  await browser.pause(ZOOM_MS)
}

/** Cover the window with a card: a line of text, a smaller one under it, and a picture (SVG) above. */
export async function showCard(title: string, sub = '', svg = ''): Promise<void> {
  await browser.execute(
    (t, s, picture) => {
      const card = document.getElementById('zyx-demo-card')!
      card.innerHTML = picture
      for (const [cls, text] of [['title', t], ['sub', s]]) {
        if (!text) continue
        const line = document.createElement('div')
        line.className = cls
        line.textContent = text
        card.appendChild(line)
      }
      card.classList.add('on')
    },
    title,
    sub,
    svg
  )
}

export async function hideCard(): Promise<void> {
  await browser.execute(() => document.getElementById('zyx-demo-card')!.classList.remove('on'))
}

// ── Scenes ───────────────────────────────────────────────────────────────────

/** One scene: its caption, its steps, then a hold until the scene's time (`ms`, or the player's) is up. */
export type Scene = (text: string, steps: () => Promise<void>, ms?: number) => Promise<void>

/**
 * A scene player. Each scene lasts at least `ms`. With `shot`, a screenshot is
 * saved at the end of each scene, to the path it gives for the scene's number.
 */
export function scenePlayer(ms: number, shot: ((no: number) => string) | null = null): Scene {
  let no = 0
  return async (text, steps, sceneMs = ms) => {
    const start = Date.now()
    await caption(text)
    await steps()
    const left = sceneMs - (Date.now() - start)
    if (left > 0) await browser.pause(left)
    no++
    if (shot) await browser.saveScreenshot(shot(no))
  }
}

// ── The window and the board ─────────────────────────────────────────────────

export const closeNotes = (): Promise<void> =>
  browser.executeObsidian(({ app }) => app.workspace.getLeavesOfType('markdown').forEach((l) => l.detach()))

/** A fixed window size (`height` for a shorter one), kept in front of other windows while it records. */
export async function setUpWindow(height = HEIGHT): Promise<void> {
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
    height
  )
}

/** Let other windows come in front again. */
export async function releaseWindow(): Promise<void> {
  await browser.execute(() => {
    const req = (window as unknown as { require: (m: string) => { remote?: { getCurrentWindow(): { setAlwaysOnTop(on: boolean): void } } } }).require
    req('electron').remote?.getCurrentWindow().setAlwaysOnTop(false)
  })
}

/** Drag the card showing `text` to the cell in `ids`, as a mouse would. */
export async function dragCard(text: string, ids: { row: string; col: string; card: string }): Promise<void> {
  await pointAt(`${ACTIVE} .board-card`, text, { wait: 450 })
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
    // The copy is outside the zoomed part of the page: bring it to the card's size.
    const zoom = a.width / from.offsetWidth
    ghost.style.width = `${from.offsetWidth}px`
    ghost.style.height = `${from.offsetHeight}px`
    ghost.style.transform = `translate(${a.left}px, ${a.top}px) scale(${zoom})`
    document.body.appendChild(ghost)
    // From the cell the card is in, across or (rows and columns swapped) down.
    const [cx, cy] = [a.left + a.width / 2, a.top + a.height / 2]
    const home = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .cell[data-row]')].map((c) => c.getBoundingClientRect()).find((c) => cx >= c.left && cx <= c.right && cy >= c.top && cy <= c.bottom)!
    const dx = b.left - home.left
    const dy = b.top - home.top
    requestAnimationFrame(() => {
      ghost.style.transform = `translate(${a.left + dx}px, ${a.top + dy}px) scale(${zoom})`
      const [x, y] = (window as unknown as { __demoAt: [number, number] }).__demoAt
      document.getElementById('zyx-demo-cursor')!.style.transition = 'transform 700ms cubic-bezier(.4,0,.2,1)'
      document.getElementById('zyx-demo-cursor')!.style.transform = `translate(${x + dx}px, ${y + dy}px)`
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
}

// ── Recording ────────────────────────────────────────────────────────────────

let ffmpeg: ChildProcess | null = null

/**
 * Start ffmpeg on the part of the screen the Obsidian window's content covers
 * (capturing the window itself gives black frames: Chromium draws it on the
 * GPU) into `file`, and wait until frames are coming in.
 */
export async function startRecording(file: string): Promise<void> {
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
      file],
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

export async function stopRecording(): Promise<void> {
  if (!ffmpeg) return
  const done = new Promise((resolve) => ffmpeg!.on('exit', resolve))
  ffmpeg.stdin!.write('q')
  await done
  ffmpeg = null
}
