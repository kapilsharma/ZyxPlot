import { browser } from '@wdio/globals'
import { obsidianPage } from 'wdio-obsidian-service'
import { OWN_WRITE_MS } from '../../src/plugin/ownWrite'

/** The test vault's project folder (a copy of StoryLine's Dracula example). */
export const PROJECT = 'Dracula'

/**
 * Put the vault back as it started, close every tab and the open project, and
 * set Zyx Plot's settings back to their defaults, so each spec starts from the
 * same place, even after one that failed half-way. Faster than reloading Obsidian.
 */
export async function freshStart(): Promise<void> {
  await browser.executeObsidian(async ({ app, plugins }) => {
    app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.getRoot() === app.workspace.rootSplit) leaf.detach()
    })
    // Defaults, in memory only: settings saved since 1.7.0 (no tab switch, nothing saved).
    await plugins.zyxPlot.applySavedSettings({ noteViewTabDefault: true })
    // Close every open project (#163), so the next spec opens it fresh, as Obsidian
    // does at start-up, not one an earlier spec opened before the vault was reset.
    for (const store of plugins.zyxPlot.projects.all()) plugins.zyxPlot.projects.free(store.root)
  })
  await obsidianPage.resetVault()
  await watchErrors()
}

/**
 * Start recording errors that come from Zyx Plot: console.error lines that
 * mention it, and uncaught errors or rejections whose stack runs through it.
 * Obsidian's own noise is ignored. Read them with {@link zyxErrors}.
 */
export async function watchErrors(): Promise<void> {
  await browser.execute(() => {
    const w = window as unknown as { __zyxErrors?: string[]; __zyxWatching?: boolean }
    w.__zyxErrors = []
    if (w.__zyxWatching) return
    w.__zyxWatching = true
    const keep = (text: string): void => {
      if (/zyx/i.test(text)) w.__zyxErrors!.push(text)
    }
    const original = console.error
    console.error = (...args: unknown[]) => {
      keep(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a))).join(' '))
      original.apply(console, args)
    }
    window.addEventListener('error', (e) => keep(String(e.error?.stack ?? e.message)))
    window.addEventListener('unhandledrejection', (e) => keep(String((e.reason as Error)?.stack ?? e.reason)))
  })
}

/** Errors from Zyx Plot since the last {@link watchErrors} / {@link freshStart}. */
export async function zyxErrors(): Promise<string[]> {
  return browser.execute(() => (window as unknown as { __zyxErrors?: string[] }).__zyxErrors ?? [])
}

/** Run a Zyx Plot command by its id (without the `zyx-plot:` prefix). */
export async function command(id: string): Promise<void> {
  await browser.executeObsidianCommand(`zyx-plot:${id}`)
}

/** Open the test project on its board with the "Open project" command, and wait for the grid. */
export async function openBoard(): Promise<void> {
  await command('open-project')
  await browser.$('.workspace-leaf.mod-active .board-grid').waitForExist()
  await browser.$('.workspace-leaf.mod-active .board-card').waitForExist()
}

/** Whether an element matching `selector` in the active tab contains `text`. */
export async function hasText(selector: string, text: string): Promise<boolean> {
  return browser.execute(
    (sel, t) => [...document.querySelectorAll<HTMLElement>(`.workspace-leaf.mod-active ${sel}`)].some((e) => e.innerText.includes(t)),
    selector,
    text
  )
}

/** Wait until an element matching `selector` in the active tab contains `text`. */
export async function waitForText(selector: string, text: string): Promise<void> {
  await browser.waitUntil(() => hasText(selector, text), { timeoutMsg: `no ${selector} showing "${text}"` })
}

/**
 * Click, like a user, an element that `mark` has tagged with data-e2e="target".
 * The board can redraw between finding an element and clicking it, so this
 * retries until a click lands.
 */
async function clickMarked(mark: () => Promise<boolean>, what: string): Promise<void> {
  await browser.waitUntil(
    async () => {
      if (!(await mark())) return false
      try {
        await browser.$('[data-e2e="target"]').click()
        return true
      } catch {
        return false
      }
    },
    { timeoutMsg: `could not click ${what}` }
  )
}

/*
 * Picking a target to click. Two things about the board matter here:
 * - Cards are not inside cells: they sit on the CSS grid beside them, so a cell
 *   is "empty" when it is what the user would hit at its centre.
 * - The grid is virtualized: scrolling redraws it. WebDriver scrolls a target
 *   into view before clicking, which would replace the element under it, so
 *   only targets already fully inside the board's scroll area are picked.
 */

/** Click the first empty board cell that is on screen in the active tab. */
export async function clickEmptyCell(): Promise<void> {
  await clickMarked(
    () =>
      browser.execute(() => {
        document.querySelectorAll('[data-e2e]').forEach((e) => e.removeAttribute('data-e2e'))
        const leaf = document.querySelector('.workspace-leaf.mod-active')
        const area = leaf?.querySelector('.board-scroll')?.getBoundingClientRect()
        if (!leaf || !area) return false
        const cell = [...leaf.querySelectorAll<HTMLElement>('.cell[data-row][data-col]')].find((c) => {
          const r = c.getBoundingClientRect()
          if (r.left < area.left || r.top < area.top || r.right > area.right || r.bottom > area.bottom) return false
          return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === c
        })
        cell?.setAttribute('data-e2e', 'target')
        return !!cell
      }),
    'an empty cell'
  )
}

/** Click the board card in the active tab whose text contains `text` (it must be on screen). */
export async function clickCard(text: string): Promise<void> {
  await clickMarked(
    () =>
      browser.execute((t) => {
        document.querySelectorAll('[data-e2e]').forEach((e) => e.removeAttribute('data-e2e'))
        const leaf = document.querySelector('.workspace-leaf.mod-active')
        const area = leaf?.querySelector('.board-scroll')?.getBoundingClientRect()
        if (!leaf || !area) return false
        const card = [...leaf.querySelectorAll<HTMLElement>('.board-card')].find((c) => {
          if (!c.innerText.includes(t)) return false
          const r = c.getBoundingClientRect()
          return r.left >= area.left && r.top >= area.top && r.right <= area.right && r.bottom <= area.bottom
        })
        card?.setAttribute('data-e2e', 'target')
        return !!card
      }, text),
    `the card "${text}"`
  )
}

/** The text of a vault file, or null if it does not exist. */
export async function readVaultFile(path: string): Promise<string | null> {
  return browser.executeObsidian(async ({ app }, p) => {
    return (await app.vault.adapter.exists(p)) ? app.vault.adapter.read(p) : null
  }, path)
}

/*
 * Menus, buttons and forms. The board redraws often, so each of these finds
 * its target and acts on it inside the page in one go, retrying until it can.
 */

/** The active tab, to scope selectors: `${ACTIVE} .board-card`. */
export const ACTIVE = '.workspace-leaf.mod-active'

/**
 * Wait until a change to a file is no longer taken for Zyx Plot's own write
 * coming back (OWN_WRITE_MS): call it before changing, from outside, a file
 * Zyx Plot has just written, as a person would only do a moment later.
 */
export async function afterOwnWrite(): Promise<void> {
  await browser.pause(OWN_WRITE_MS + 500)
}

/** Click the first element matching `selector` (anywhere) whose trimmed text is exactly `text`. */
export async function clickText(selector: string, text: string): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute(
        (sel, t) => {
          const hit = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent?.trim() === t)
          hit?.click()
          return !!hit
        },
        selector,
        text
      ),
    { timeoutMsg: `no "${text}" in ${selector}` }
  )
}

/** Click a button of the open dialog by its text. */
export const clickButton = (text: string): Promise<void> => clickText('.modal-container button', text)

/** Pick an item of the open menu by its title. */
export const menuItem = (title: string): Promise<void> => clickText('.menu .menu-item', title)

/**
 * Right-click the first element matching `selector` in the active tab whose
 * text contains `text` (any, when empty), `x` px in from its left edge.
 * `scroll` brings it on screen first.
 */
export async function rightClick(selector: string, text = '', { x = 5, scroll = false }: { x?: number; scroll?: boolean } = {}): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute(
        (sel, t, dx, sc) => {
          const hit = [...document.querySelectorAll<HTMLElement>(`.workspace-leaf.mod-active ${sel}`)].find((e) => e.innerText.includes(t))
          if (!hit) return false
          if (sc) hit.scrollIntoView({ block: 'nearest', inline: 'nearest' })
          const r = hit.getBoundingClientRect()
          hit.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + dx, clientY: r.top + 5 }))
          return true
        },
        selector,
        text,
        x,
        scroll
      ),
    { timeoutMsg: `nothing to right-click: "${text}" in ${selector}` }
  )
}

/** Right-click (as {@link rightClick}) and pick menu items in turn: the second from the menu the first opens. */
export async function contextMenu(selector: string, text: string, ...items: string[]): Promise<void> {
  await rightClick(selector, text)
  for (const item of items) await menuItem(item)
}

/** Click the board toolbar button (active tab) whose tooltip starts with `title`. */
export async function toolbar(title: string): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute((t) => {
        const b = [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .board-toolbar button')].find((x) => x.title.startsWith(t))
        b?.click()
        return !!b
      }, title),
    { timeoutMsg: `no toolbar button "${title}"` }
  )
}

/** Pick an item of the board's show/hide menu, 👀 (#72). */
export async function showMenu(item: string): Promise<void> {
  await toolbar('Show or hide rows')
  await menuItem(item)
}

/**
 * Add lines to a note's frontmatter, after its first `key:` line (`title` on a
 * card's note, `colour` on a character), writing the file directly.
 */
export async function addFrontmatterLines(path: string, after: string, lines: string): Promise<void> {
  await browser.executeObsidian(
    async ({ app }, p, key, extra) => {
      const text = await app.vault.adapter.read(p)
      await app.vault.adapter.write(p, text.replace(new RegExp(`^(${key}: .*)$`, 'm'), `$1\n${extra}`))
    },
    path,
    after,
    lines
  )
}

/** Type a date into the open Date form's first box and press Save date. */
export async function saveDate(value: string): Promise<void> {
  await browser.waitUntil(() => browser.execute(() => !!document.querySelector('.modal.zyx-date-form input[type="text"]')), { timeoutMsg: 'no Date form' })
  await browser.execute((v) => {
    const input = document.querySelector<HTMLInputElement>('.modal.zyx-date-form input[type="text"]')!
    input.value = v
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }, value)
  await clickText('.modal.zyx-date-form button', 'Save date')
  await browser.$('.modal.zyx-date-form').waitForExist({ reverse: true })
}

/** Whether a notice saying `text` is showing; waits for it. */
export async function noticeShowing(text: string): Promise<void> {
  await browser.waitUntil(
    () => browser.execute((t) => [...document.querySelectorAll<HTMLElement>('.notice')].some((n) => n.innerText.includes(t)), text),
    { timeoutMsg: `no notice saying "${text}"` }
  )
}
