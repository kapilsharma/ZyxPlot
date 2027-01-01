import { browser } from '@wdio/globals'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { ACTIVE, freshStart } from '../helpers'
import { addOverlay, click, closeNotes, dragCard, hideCard, menuItem, pointAt, pulse, releaseWindow, scenePlayer, setUpWindow, showCard, startRecording, stopRecording, zoomOut, zoomTo, type Scene } from '../demo/recorder'
import { closePage, shapePage, startScreencast, stopScreencast } from '../demo/screencast'

/**
 * The three short clips (#189): board, family tree and calendar, about 20-25
 * silent seconds each, recorded from the Obsidian window while this plays them.
 * Each opens with a writer's problem, zooms in on what happens so it reads on a
 * phone, and ends on a card with the plugin's name.
 *
 * `npm run clips:video` runs it and makes an MP4 of each.
 * - CLIPS_DIR: where everything goes (default: a temporary folder).
 * - CLIPS_ONLY: only these, comma separated: board, family, calendar, board-tall.
 * - CLIPS_SHOTS=1: no recording, a screenshot at the end of each scene instead.
 * - ZYXPLOT_EXAMPLE_DIR: another copy of the example (default: the public
 *   vault's Projects/ZyxPlot/Zyx Stories, as `npm run example:sync` uses).
 *
 * `board-tall` (#191) is the board again for Instagram reels: vertical, in a tall
 * desktop layout, and recorded from the page instead of the screen.
 *
 * The clips go public: watch each one before using it.
 */

const DIR = process.env.CLIPS_DIR ?? join(tmpdir(), 'zyx-plot-clips')
const ONLY = (process.env.CLIPS_ONLY ?? '').split(',').map((s) => s.trim()).filter(Boolean)
const SHOTS = process.env.CLIPS_SHOTS === '1'
const SOURCE = resolve(process.env.ZYXPLOT_EXAMPLE_DIR ?? join('..', '..', 'ZyxPublicObsidian', 'Projects', 'ZyxPlot', 'Zyx Stories'))
const ROOT = 'Zyx Stories'
/** The boards the clips show. Any other board of the example is left out. */
const BOARDS = ['thettana', 'main']
const SCENE_MS = 3500
const OPENING_MS = 2300
const CLOSING_MS = 2800
const LOGO = readFileSync(resolve('images', 'logo.svg'), 'utf8')
/** Aeri's family. Tini joins the tree during the clip. */
const FAMILY = ['marvaana', 'sumi', 'ootana', 'reni', 'aeri', 'kenera']

/** The example's Markdown and JSON, without the boards the clips don't show, and with the tree cut down to FAMILY. */
function exampleFiles(): { path: string; text: string }[] {
  if (!existsSync(join(SOURCE, 'project.json'))) throw new Error(`No example project at ${SOURCE} (no project.json). Set ZYXPLOT_EXAMPLE_DIR to its folder.`)
  const out: { path: string; text: string }[] = []
  const walk = (dir: string, rel: string): void => {
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.')) continue
      if (rel === 'boards' && !BOARDS.includes(name)) continue
      const full = join(dir, name)
      const path = rel ? `${rel}/${name}` : name
      if (statSync(full).isDirectory()) walk(full, path)
      else if (/\.(md|json)$/i.test(name)) out.push({ path, text: readFileSync(full, 'utf8').replace(/\r\n/g, '\n') })
    }
  }
  walk(SOURCE, '')
  const edit = (path: string, change: (json: Record<string, unknown>) => void): void => {
    const file = out.find((f) => f.path === path)
    if (!file) throw new Error(`The example has no ${path}.`)
    const json = JSON.parse(file.text) as Record<string, unknown>
    change(json)
    file.text = JSON.stringify(json, null, 2)
  }
  edit('project.json', (p) => (p.boards = BOARDS))
  edit('views/everyone.json', (v) => {
    // Free-flowing: on a birth-year axis the generations are too far apart to read.
    // This camera means "not set yet": the tree opens fitted to the window.
    Object.assign(v, { name: 'Family', members: FAMILY, overrides: {}, edgeRoutes: {}, mode: 'freeflow', zoom: 1, panX: 0, panY: 0 })
  })
  return out
}

const tab = (name: string): Promise<void> => click(`${ACTIVE} nav.tabs .tab`, name, { wait: 400 })

/** A vertical clip's page, in CSS px; drawn twice as sharp it is a reel's 1080×1920. */
const TALL = { width: 540, height: 960, scale: 2 }

/** A fresh copy of the example, open on `board`, with the cursor and caption ready. `tall` for a vertical clip. */
async function open(board: string, height?: number, tall = false): Promise<void> {
  const files = exampleFiles()
  if (tall) {
    // Two characters fit beside the chapters: leave the Manuscript row out.
    const file = files.find((f) => f.path === 'boards/thettana/board.json')!
    file.text = JSON.stringify({ ...(JSON.parse(file.text) as object), hideManuscriptRow: true }, null, 2)
  }
  await freshStart()
  await browser.executeObsidian(
    async ({ app, plugins }, root, list, noteView) => {
      for (const path of ['Dracula', 'Dracula.zyxp', 'Welcome.md']) {
        const f = app.vault.getAbstractFileByPath(path)
        if (f) await app.vault.delete(f, true)
      }
      app.workspace.leftSplit.collapse()
      plugins.zyxPlot.prefs.boardNoteView = noteView
      if (noteView === 'tab') {
        // The tall clip: a narrower chapter column and no Places, so a second character fits.
        plugins.zyxPlot.prefs.swappedHeaderWidths = { [`${root}::thettana`]: 140 }
        plugins.zyxPlot.prefs.calendarViews = { [`${root}::thettana`]: { hidePlaceRow: true } } as unknown as typeof plugins.zyxPlot.prefs.calendarViews
      }
      for (const { path, text } of list) {
        const full = `${root}/${path}`
        const dir = full.slice(0, full.lastIndexOf('/'))
        if (!(await app.vault.adapter.exists(dir))) await app.vault.adapter.mkdir(dir)
        await app.vault.adapter.write(full, text)
      }
    },
    ROOT,
    files,
    // No room beside a tall board.
    (tall ? 'tab' : 'panel') as 'tab' | 'panel'
  )
  await setUpWindow(height)
  if (tall) await shapePage(TALL.width, TALL.height, TALL.scale)
  await browser.pause(1000)
  await browser.executeObsidianCommand('zyx-plot:open-project')
  await browser.$(`${ACTIVE} .board-card`).waitForExist()
  await browser.waitUntil(
    () =>
      browser.execute((name) => {
        const t = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-tab')].find((e) => e.innerText.trim() === name)
        t?.click()
        return !!t
      }, board),
    { timeoutMsg: `no board "${board}"` }
  )
  await browser.pause(1500)
  await browser.execute(() => document.querySelectorAll('.notice').forEach((n) => n.remove()))
  await addOverlay()
  // The caption sits in the empty strip at the top, off the board; on the calendar that is the
  // rulers' place when zoomed in, and the bottom is empty. The status bar would cover the note,
  // and the window's buttons would stay put over a zoomed page.
  await browser.execute((place) => {
    document.getElementById('zyx-demo-style')!.textContent +=
      `#zyx-demo-caption { ${place}; width: max-content; font-size: 25px; } .status-bar, .titlebar-button-container { display: none; }`
  }, board === 'World' ? 'bottom: 14px' : 'top: 14px; bottom: auto')
  if (!tall) return
  // Reels put their own text over the top and the bottom: keep clear of both.
  await browser.execute(() => {
    document.getElementById('zyx-demo-style')!.textContent +=
      '#zyx-demo-caption { top: 130px; max-width: 88%; font-size: 27px; } #zyx-demo-card .title { font-size: 46px; } .workspace-ribbon { display: none !important; }'
  })
  await browser.pause(300)
}

/** Play `steps` as the clip `name`, between the card asking `problem` and the closing one, recorded to `<name>.mkv`, in a window `height` px high. */
function clip(name: string, board: string, problem: string, steps: (scene: Scene) => Promise<void>, { height, tall = false }: { height?: number; tall?: boolean } = {}): void {
  const run = ONLY.length && !ONLY.includes(name) ? it.skip : it
  run(name, async function () {
    await open(board, height, tall)
    const scene = scenePlayer(SCENE_MS, SHOTS ? (no) => join(DIR, `${name}-${no}.png`) : null)
    // Up before the recording starts: the first frame is often the preview people see.
    await showCard(problem)
    await browser.pause(500)
    if (!SHOTS) await (tall ? startScreencast : startRecording)(join(DIR, `${name}.mkv`))
    try {
      await scene('', async () => {}, OPENING_MS)
      await hideCard()
      await steps(scene)
      await scene('', async () => {
        await zoomOut()
        await showCard('Zyx Plot', 'Plan your story in Obsidian. Free, in Community plugins.', LOGO)
      }, CLOSING_MS + 850)
    } finally {
      await stopRecording()
      await stopScreencast()
      await closePage()
    }
  })
}

/** Ids on the Thettana board: a row and a column by name, and the card in that row's first column. */
const thettanaCard = (row: string, col: string): Promise<{ row: string; col: string; card: string }> =>
  browser.executeObsidian(
    ({ plugins }, r, c) => {
      const b = plugins.zyxPlot.store!.snapshot!.boards.find((x) => x.board.name === 'Thettana')!
      const rowId = b.characters.find((x) => x.name === r)!.id
      return { row: rowId, col: b.timeline.find((x) => x.label === c)!.id, card: b.board.cards.find((x) => x.rowId === rowId && x.colStart === b.timeline[0].id)!.id }
    },
    row,
    col
  )

/** Type at the end of the open note, a letter at a time. */
async function type(text: string): Promise<void> {
  await browser.executeObsidian(
    async ({ app }, line) => {
      const view = app.workspace.getLeavesOfType('markdown')[0]?.view as unknown as { editor: { lastLine(): number; getLine(n: number): string; replaceRange(t: string, at: { line: number; ch: number }): void; scrollIntoView(r: unknown, center: boolean): void } }
      const end = (): { line: number; ch: number } => ({ line: view.editor.lastLine(), ch: view.editor.getLine(view.editor.lastLine()).length })
      view.editor.replaceRange('\n\n', end())
      for (const letter of line) {
        view.editor.replaceRange(letter, end())
        view.editor.scrollIntoView({ from: end(), to: end() }, true)
        await new Promise((r) => window.setTimeout(r, 45))
      }
    },
    text
  )
}

/** Drag the dated card showing `title` by `dx` px along the calendar, with the pointer events a mouse sends. */
async function dragInTime(title: string, dx: number): Promise<void> {
  // (The calendar counts unzoomed px, so zoomed in the cursor moves further than the events say.)
  await pointAt(`${ACTIVE} .zyx-cal-item`, title, { wait: 500 })
  await pulse()
  await browser.execute(async (by) => {
    const node = document.querySelector<HTMLElement>('[data-demo="target"]')!
    const cursor = document.getElementById('zyx-demo-cursor')!
    const [x, y] = (window as unknown as { __demoAt: [number, number] }).__demoAt
    const zoom = node.getBoundingClientRect().width / node.offsetWidth
    const send = (to: EventTarget, kind: string, at: number): boolean =>
      to.dispatchEvent(new PointerEvent(kind, { bubbles: true, button: 0, pointerType: 'mouse', clientX: at, clientY: y }))
    cursor.style.transition = 'none'
    send(node, 'pointerdown', x)
    const start = performance.now()
    await new Promise<void>((done) => {
      const step = (now: number): void => {
        const t = Math.min(1, (now - start) / 1500)
        const at = x + by * t * t * (3 - 2 * t)
        cursor.style.transform = `translate(${x + (at - x) * zoom}px, ${y}px)`
        send(window, 'pointermove', at)
        if (t < 1) requestAnimationFrame(step)
        else
          window.setTimeout(() => {
            send(window, 'pointerup', x + by)
            cursor.style.transition = ''
            done()
          }, 600)
      }
      requestAnimationFrame(step)
    })
  }, dx)
}

describe('Clips', function () {
  before(function () {
    rmSync(DIR, { recursive: true, force: true })
    mkdirSync(DIR, { recursive: true })
  })

  after(releaseWindow)

  clip('board', 'Thettana', 'Lost track of who does what in chapter 12?', async (scene) => {
    const card = `${ACTIVE} .board-card`
    await scene('Characters as rows, chapters as columns', async () => {
      await pointAt(`${ACTIVE} .row-head`, 'Aeri', { wait: 1100 })
      await pointAt(`${ACTIVE} .col-head`, 'Status Report', { wait: 900 })
    })
    await scene('Every card is a note in your vault', async () => {
      await zoomTo(card, 'She first find', 1.7)
      // Left of the card's ↗ (expand) button.
      await click(card, 'She first find', { at: [0.35, 0.6] })
      await browser.waitUntil(() => browser.executeObsidian(({ app }) => app.workspace.getLeavesOfType('markdown').length > 0))
      await browser.pause(500)
      await zoomOut()
    })
    await scene('Write in it like any other note', async () => {
      await zoomTo('.workspace-leaf-content[data-type="markdown"]', '', 1.5)
      await type('To do: read this scene aloud.')
    })
    await zoomOut()
    await closeNotes()
    await browser.pause(300)
    const ids = await thettanaCard('Kenera', 'Status Report')
    await scene('Plans change? Drag the card to another chapter', async () => {
      await zoomTo(card, 'Introduced', 1.7)
      await dragCard('Introduced', ids)
    })
  })

  clip('family', 'Thettana', 'Whose grandmother was she again?', async (scene) => {
    const node = `${ACTIVE} .family-view .node`
    await scene('Give a character parents and a birth date…', async () => {
      await tab('Characters')
      await click(`${ACTIVE} .entity-row`, 'Aeri', { wait: 500 })
      await browser.execute(() => {
        const field = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .entity-form .setting-item')].find((e) => e.innerText.trim().startsWith('Father'))
        field?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      })
      await browser.pause(700)
      await zoomTo(`${ACTIVE} .entity-form .setting-item`, 'Father', 1.6)
      await pointAt(`${ACTIVE} .entity-form .setting-item`, 'Father', { at: [0.75, 0.5], wait: 700 })
    })
    await scene('…and the family tree draws itself', async () => {
      await zoomOut()
      await tab('Family')
      await browser.$(node).waitForExist()
    })
    await scene('Add a person: the tree makes room', async () => {
      await click(`${ACTIVE} .tree-toolbar button`, '+ Add person', { wait: 500 })
      await menuItem('Tini', 700)
      // Double-clicking an empty spot fits the whole tree again.
      await browser.execute(() => document.querySelector('.workspace-leaf.mod-active .family-view .viewport')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
      await browser.waitUntil(() => browser.execute(() => !!document.querySelector('.workspace-leaf.mod-active .node[data-id="tini"]')), { timeoutMsg: 'Tini is not on the tree' })
    })
    await scene('Dates can use your world’s own calendar', async () => {
      await zoomTo(node, 'Marvaana', 1.8)
      await pointAt(node, 'Marvaana', { at: [0.9, 0.8], wait: 1100 })
      await zoomTo(node, 'Aeri', 1.8)
      await pointAt(node, 'Aeri', { at: [0.9, 0.8], wait: 1100 })
    })
  })

  clip('calendar', 'World', 'What year is it in your world?', async (scene) => {
    await scene('Your world has its own calendar', async () => {
      await zoomTo(`${ACTIVE} .row-head`, 'Visok Calendar', 1.4)
      await pointAt(`${ACTIVE} .row-head`, 'Visok Calendar', { wait: 1000 })
    })
    await scene('See your story drawn to scale, with long gaps folded', async () => {
      await zoomOut()
      await click(`${ACTIVE} .board-toolbar button`, 'Calendar view', { wait: 500 })
      await browser.$(`${ACTIVE} .zyx-cal-item`).waitForExist()
    })
    await scene('Your calendar and ours, side by side', async () => {
      await zoomTo(`${ACTIVE} .zyx-cal-ruler-name`, 'VC', 1.7)
      await pointAt(`${ACTIVE} .zyx-cal-ruler-name`, 'VC', { wait: 1000 })
      await pointAt(`${ACTIVE} .zyx-cal-ruler-name`, 'Gregorian', { wait: 1000 })
    })
    await scene('Drag an event to move it in time', async () => {
      await zoomTo(`${ACTIVE} .zyx-cal-item`, 'Act 1 short stories', 1.7)
      await dragInTime('Act 1 short stories', 50)
    })
  }, { height: 560 })

  clip('board-tall', 'Thettana', 'Lost track of who does what in chapter 12?', async (scene) => {
    const card = `${ACTIVE} .board-card`
    await scene('Characters, chapter by chapter', async () => {
      await pointAt(`${ACTIVE} .row-head`, 'Aeri', { wait: 800 })
      await pointAt(card, 'Sent her status', { wait: 800 })
    })
    await scene('Turn it: chapters run down', async () => {
      await click(`${ACTIVE} .board-toolbar button`, 'Swap rows and columns', { wait: 500 })
      await browser.pause(700)
      await zoomTo(card, 'Gets Promoted', 1.25)
    })
    await scene('Every card is a note', async () => {
      await click(card, 'She first find', { at: [0.35, 0.6] })
      await browser.waitUntil(() => browser.executeObsidian(({ app }) => app.workspace.getLeavesOfType('markdown').length > 0))
      await zoomOut()
      await type('To do: read this scene aloud.')
    })
    await closeNotes()
    await browser.pause(300)
    const ids = await thettanaCard('Kenera', 'Status Report')
    await scene('Plans change? Drag the card', async () => {
      await zoomTo(card, 'Introduced', 1.25)
      await dragCard('Introduced', ids)
    })
  }, { tall: true })
})
