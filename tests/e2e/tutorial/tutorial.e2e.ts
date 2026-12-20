import { browser, expect } from '@wdio/globals'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { command, freshStart, readVaultFile, zyxErrors } from '../helpers'

/**
 * The tutorial (docs/tutorial/, #99), step by step, in a throwaway vault. Each
 * test is one step of a chapter and checks what the chapter says you should
 * see. The screenshots go to docs/tutorial/images/ (or TUTORIAL_SHOTS).
 *
 * Run it with `npm run tutorial:shots`. When the tutorial changes, change this
 * spec with it.
 */

const SHOTS = resolve(process.env.TUTORIAL_SHOTS ?? 'docs/tutorial/images')
const shot = async (name: string): Promise<void> => {
  // Notices ("Created …") come and go: keep them out of the pictures.
  await browser.execute(() => document.querySelectorAll('.notice').forEach((n) => n.remove()))
  await browser.pause(400)
  await browser.saveScreenshot(`${SHOTS}/${name}.png`)
}

const ACTIVE = '.workspace-leaf.mod-active'
const opened = (): Promise<string | null> => browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root ?? null)

/** Click the button, menu item or tab in `selector` whose text is `text`. */
async function clickText(selector: string, text: string): Promise<void> {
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

/** Pick the vault root in the folder picker. */
const pickVaultRoot = (): Promise<void> => clickText('.prompt .suggestion-item', '/')

/** Type into the one text box of a prompt, then Enter. */
async function answer(text: string): Promise<void> {
  const input = browser.$('.modal-container input[type="text"]')
  await input.waitForDisplayed()
  await input.setValue(text)
  await browser.keys('Enter')
  await browser.$('.modal-container').waitForExist({ reverse: true })
}

/** Paste into the textarea of an "Add multiple" dialog and press Add. */
async function paste(text: string): Promise<void> {
  const area = browser.$('.modal-container textarea')
  await area.waitForDisplayed()
  await browser.execute((t) => {
    const a = document.querySelector<HTMLTextAreaElement>('.modal-container textarea')!
    a.value = t
    a.dispatchEvent(new Event('input'))
  }, text)
  const add = await browser.$$('.modal-container button.mod-cta')
  await add[add.length - 1].click()
  await browser.$('.modal-container').waitForExist({ reverse: true })
}

/** Ids of a row and a column of the open board, by name. */
async function cellIds(row: string, col: string): Promise<{ row: string; col: string }> {
  return browser.executeObsidian(
    ({ plugins }, r, c) => {
      const store = plugins.zyxPlot.store!
      const board = store.snapshot!.boards[0]
      return {
        row: board.characters.find((x) => x.name === r)!.id,
        col: board.timeline.find((x) => x.label === c)!.id
      }
    },
    row,
    col
  )
}

/** Click an empty cell and give the new card its title. */
async function makeCard(row: string, col: string, title: string): Promise<void> {
  const ids = await cellIds(row, col)
  await browser.waitUntil(
    async () => {
      const ok = await browser.execute(
        (r, c) => {
          document.querySelectorAll('[data-e2e]').forEach((e) => e.removeAttribute('data-e2e'))
          const cell = document.querySelector<HTMLElement>(`.workspace-leaf.mod-active .cell[data-row="${r}"][data-col="${c}"]`)
          cell?.setAttribute('data-e2e', 'target')
          return !!cell
        },
        ids.row,
        ids.col
      )
      if (!ok) return false
      try {
        await browser.$('[data-e2e="target"]').click()
        return true
      } catch {
        return false
      }
    },
    { timeoutMsg: `no empty cell for ${row} / ${col}` }
  )
  await answer(title)
  await browser.waitUntil(
    () => browser.execute((t) => [...document.querySelectorAll('.workspace-leaf.mod-active .board-card')].some((e) => e.textContent?.includes(t)), title),
    { timeoutMsg: `the card "${title}" did not appear` }
  )
}

/**
 * Set frontmatter on a vault note, as typing in Properties would. Waits first:
 * a change within 2.5 s of Zyx Plot's own write to the file is taken as its own.
 */
async function frontmatter(path: string, values: Record<string, unknown>): Promise<void> {
  await browser.pause(3000)
  await browser.executeObsidian(
    async ({ app }, p, v) => {
      const file = app.vault.getFileByPath(p)!
      await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => Object.assign(fm, v))
    },
    path,
    values
  )
}

/** Right-click the first element in `selector` (in the active tab) whose text has `text` in it. */
async function rightClick(selector: string, text: string): Promise<void> {
  await browser.waitUntil(
    () =>
      browser.execute(
        (sel, t) => {
          const hit = [...document.querySelectorAll<HTMLElement>(`.workspace-leaf.mod-active ${sel}`)].find((e) => e.innerText.includes(t))
          if (!hit) return false
          hit.scrollIntoView({ block: 'nearest', inline: 'nearest' })
          const r = hit.getBoundingClientRect()
          hit.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }))
          return true
        },
        selector,
        text
      ),
    { timeoutMsg: `nothing to right-click: "${text}" in ${selector}` }
  )
}

/** Pick an item of the open menu. */
const menuItem = (title: string): Promise<void> => clickText('.menu .menu-item-title', title)

/** Fill in the Date form's first box and press Save date. */
async function saveDate(value: string): Promise<void> {
  await browser.waitUntil(() => browser.execute(() => !!document.querySelector('.modal.zyx-date-form input[type="text"]')), { timeoutMsg: 'no Date form' })
  await browser.execute((v) => {
    const input = document.querySelector<HTMLInputElement>('.modal.zyx-date-form input[type="text"]')!
    input.value = v
    input.dispatchEvent(new Event('input'))
  }, value)
  await clickText('.modal.zyx-date-form button', 'Save date')
  await browser.$('.modal.zyx-date-form').waitForExist({ reverse: true })
}

describe('Tutorial', function () {
  before(async function () {
    await freshStart()
    // The reader starts with a vault that has no Zyx Plot project.
    await browser.executeObsidian(async ({ app }) => {
      const folder = app.vault.getFolderByPath('Dracula')
      if (folder) await app.vault.delete(folder, true)
      const link = app.vault.getFileByPath('Dracula.zyxp')
      if (link) await app.vault.delete(link)
    })
    // The same size every run, so the pictures stay alike (WebDriver can't resize Electron).
    await browser.execute(() => {
      const req = (window as unknown as { require: (m: string) => { remote?: { getCurrentWindow(): { unmaximize(): void; setContentSize(w: number, h: number): void } } } }).require
      const win = req('electron').remote?.getCurrentWindow()
      win?.unmaximize()
      win?.setContentSize(1440, 900)
    })
    await browser.pause(500)
    mkdirSync(SHOTS, { recursive: true })
  })

  describe('1. Your first project', function () {
    it('the ribbon icon opens the welcome tab', async function () {
      await command('open-project')
      const welcome = browser.$(`${ACTIVE} .zyx-no-project`)
      await welcome.waitForExist()
      expect(await welcome.getText()).toContain('Welcome to Zyx Plot')
      // "Its tutorial link opens this tutorial" (#112).
      expect(await browser.$(`${ACTIVE} .zyx-no-project-help a`).getText()).toBe('tutorial')
      await shot('01-welcome')
    })

    it('Create project… makes "Thettana" and opens its board', async function () {
      await clickText(`${ACTIVE} .zyx-no-project button`, 'Create project…')
      await pickVaultRoot()
      await answer('Thettana')
      await browser.waitUntil(async () => (await opened()) === 'Thettana', { timeoutMsg: 'Thettana did not open' })
      expect(await readVaultFile('Thettana/project.json')).not.toBeNull()
      expect(await readVaultFile('Thettana.zyxp')).not.toBeNull()
      const tabs = await browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active nav.tabs .tab')].map((e) => e.textContent))
      expect(tabs).toEqual(['Boards', 'Characters', 'Family', 'Chapters', 'Settings'])
    })
  })

  describe('2. Characters and chapters', function () {
    it('two column levels: Act and Short', async function () {
      await clickText(`${ACTIVE} nav.tabs .tab`, 'Settings')
      await clickText('.modal-container button', '+ Level above')
      await browser.execute(() => {
        const items = [...document.querySelectorAll<HTMLElement>('.modal-container .setting-item')]
        const set = (name: string, value: string): void => {
          const input = items.find((i) => i.querySelector('.setting-item-name')?.textContent === name)!.querySelector<HTMLInputElement>('input[type="text"]')!
          input.value = value
          input.dispatchEvent(new Event('input'))
        }
        set('Level 1', 'Act')
        set('Level 2', 'Short')
      })
      await clickText('.modal-container button', 'Save project settings')
      await browser.$('.modal-container').waitForExist({ reverse: true })
      const project = JSON.parse((await readVaultFile('Thettana/project.json'))!)
      expect(project.timelineLevelLabels).toEqual(['Act', 'Short'])
    })

    it('paste the outline: one act, four shorts', async function () {
      await command('add-outline')
      await paste('The Great Exodus\n    The Last Calculation\n    Status Report\n    Summon\n    Promotion')
      await browser.waitUntil(
        async () => (await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store!.snapshot!.boards[0].timeline.map((t) => t.label).join('|'))) === 'The Last Calculation|Status Report|Summon|Promotion',
        { timeoutMsg: 'the columns did not appear' }
      )
    })

    it('paste the rows: Aeri, Kenera, Senkor', async function () {
      await command('add-characters')
      await paste('Name, Species\nAeri,\nKenera, Dragon\nSenkor, Dragon')
      await browser.waitUntil(
        () => browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active .row-head')].map((e) => e.textContent).join('|').includes('Senkor')),
        { timeoutMsg: 'the rows did not appear' }
      )
      await shot('02-rows-and-columns')
    })
  })

  describe('3. Cards', function () {
    it('click an empty cell, type a title', async function () {
      await makeCard('Aeri', 'The Last Calculation', 'She first find the issue, stars will collide')
      await makeCard('Kenera', 'The Last Calculation', 'Introduced')
      await makeCard('Aeri', 'Status Report', 'Sent her status report')
      await makeCard('Aeri', 'Summon', 'Summoned by Senkor')
      await makeCard('Senkor', 'Summon', 'Asked to review data of last 7 years')
      await makeCard('Kenera', 'Summon', 'Silently taking care - arranged heater for Aeri')
      expect(await readVaultFile('Thettana/boards/main/notes/introduced.md')).toContain('Introduced')
    })

    it('status, % complete, colour and hover text are kept in the note', async function () {
      const note = 'Thettana/boards/main/notes/she-first-find-the-issue-stars-will-collide.md'
      await frontmatter(note, { status: 'draft', progress: 50, hover: 'Opening scene. Aeri is alone with the numbers:\nnobody else has seen it yet.' })
      await frontmatter('Thettana/boards/main/notes/summoned-by-senkor.md', { color: 'blue' })
      await browser.waitUntil(
        () => browser.execute(() => !!document.querySelector('.workspace-leaf.mod-active .board-card [aria-label="Has hover text"]')),
        { timeoutMsg: 'the hover-text icon did not appear' }
      )
      await shot('03-cards')
    })
  })

  describe('4. Compare: the example', function () {
    it('Create example project… writes Zyx Stories and opens it', async function () {
      await command('create-example-project')
      await pickVaultRoot()
      await browser.waitUntil(async () => (await opened()) === 'Zyx Stories', { timeoutMsg: 'the example did not open' })
      await browser.$(`${ACTIVE} .board-card`).waitForExist()
      const tabs = await browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active .board-tab:not(.add)')].map((e) => e.textContent?.trim()))
      expect(tabs.map((t) => t?.replace(/\d+%$/, ''))).toEqual(['Thettana', 'World'])
      await shot('04-example-board')
    })
  })

  describe('5. People and family trees', function () {
    it('a tree of everyone, with Kenera as Aeri’s mother', async function () {
      // TODO(author): the relation is a placeholder until the author confirms it.
      await frontmatter('Zyx Stories/characters/aeri.md', { mother: 'kenera' })
      await clickText(`${ACTIVE} nav.tabs .tab`, 'Family')
      await clickText(`${ACTIVE} button`, 'Create the first tree')
      await clickText('.modal-container button', 'Create')
      await browser.$('.modal-container').waitForExist({ reverse: true })
      await browser.$(`${ACTIVE} .tree-toolbar`).waitForExist()
      await shot('05-family-tree')
    })
  })

  describe('6. Time', function () {
    it('Convert a date: 8327.5 VC is 210110 BC', async function () {
      await command('convert-date')
      const input = browser.$('.modal-container input[type="text"]')
      await input.waitForDisplayed()
      await input.setValue('8327.5 VC')
      await browser.waitUntil(() => browser.execute(() => document.querySelector<HTMLElement>('.modal-container')?.innerText.includes('210110 BC') ?? false), {
        timeoutMsg: 'the conversion does not show 210110 BC'
      })
      await browser.keys('Escape')
      await browser.$('.modal-container').waitForExist({ reverse: true })
    })

    it('date a card: Aeri, 8327.5 VC', async function () {
      await clickText(`${ACTIVE} nav.tabs .tab`, 'Boards')
      await clickText(`${ACTIVE} .board-tab`, 'Thettana')
      await browser.$(`${ACTIVE} .board-card`).waitForExist()
      await rightClick('.board-card', 'She first find the issue')
      await menuItem('Set date…')
      await saveDate('8327.5 VC')
      await browser.waitUntil(async () => /date: .?210110 BC/.test((await readVaultFile('Zyx Stories/boards/thettana/notes/she-first-find-the-issue-stars-will-collide.md')) ?? ''), {
        timeoutMsg: 'the card note has no date'
      })
    })

    it('the World board: calendar rows, the timeline band', async function () {
      await clickText(`${ACTIVE} nav.tabs .tab`, 'Boards')
      await clickText(`${ACTIVE} .board-tab`, 'World')
      await browser.waitUntil(
        () => browser.execute(() => document.querySelector('.workspace-leaf.mod-active .board-grid')?.textContent?.includes('Visok Calendar') ?? false),
        { timeoutMsg: 'the World board did not show its calendar rows' }
      )
      await shot('06-world-board')
    })

    it('date a column: a Dates row appears', async function () {
      await rightClick('.col-head', 'Act 1 Short Stories')
      await menuItem('Set date…')
      await saveDate('8327.5 VC')
      await browser.$(`${ACTIVE} .dates-head`).waitForExist({ timeoutMsg: 'no Dates row' })
    })

    it('8327.5 depends on 1 VC: an arrow between the bars', async function () {
      await rightClick('.board-card.band-card', '8327.5')
      await menuItem('Depends on…')
      await browser.waitUntil(() => browser.execute(() => !!document.querySelector('.modal.zyx-depends-form .zyx-depends-option')), { timeoutMsg: 'no Depends on form' })
      await browser.execute(() => {
        const row = [...document.querySelectorAll<HTMLElement>('.modal.zyx-depends-form .zyx-depends-option')].find((o) => o.querySelector('.setting-item-name')?.textContent === '1 VC')!
        row.querySelector<HTMLElement>('.checkbox-container')!.click()
      })
      await clickText('.modal.zyx-depends-form button', 'Save')
      await browser.waitUntil(() => browser.execute(() => document.querySelectorAll('.workspace-leaf.mod-active svg.zyx-depends path.zyx-dep-line').length > 0), {
        timeoutMsg: 'no depends-on line'
      })
    })

    it('the calendar view', async function () {
      await clickText(`${ACTIVE} .board-toolbar button`, '🗓')
      await browser.pause(800)
      await shot('06b-calendar-view')
      await clickText(`${ACTIVE} .board-toolbar button`, '🗓')
    })
  })

  describe('8. Export', function () {
    it('the export dialog', async function () {
      await clickText(`${ACTIVE} .board-tab`, 'Thettana')
      await clickText(`${ACTIVE} .board-toolbar button`, '📤')
      await browser.$('.modal-container').waitForDisplayed()
      await shot('08-export')
      await browser.keys('Escape')
    })
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
