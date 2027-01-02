import { browser, expect } from '@wdio/globals'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { ACTIVE, afterOwnWrite, clickButton, clickText, command, contextMenu, freshStart, menuItem, readVaultFile, rightClick, saveDate, zyxErrors } from '../helpers'

/**
 * The tutorial (docs/tutorial/, #99), step by step, in a throwaway vault. Each
 * test is one step of a chapter and checks what the chapter says you should
 * see. `npm run tutorial:shots` saves the screenshots to docs/tutorial/images/;
 * other runs, `npm run test:e2e` among them, to a temporary folder (or TUTORIAL_SHOTS).
 *
 * `npm run test:e2e` runs it with the others. When the tutorial changes, change
 * this spec with it.
 */

// The tutorial's own folder only from `npm run tutorial:shots` (npm names the script it runs);
// from `npm run test:e2e` and other runs, a temporary one.
const SHOTS = resolve(
  process.env.TUTORIAL_SHOTS ?? (process.env.npm_lifecycle_event === 'tutorial:shots' ? 'docs/tutorial/images' : join(tmpdir(), 'zyx-plot-tutorial-shots'))
)
const shot = async (name: string): Promise<void> => {
  // Notices ("Created …") come and go: keep them out of the pictures.
  await browser.execute(() => document.querySelectorAll('.notice').forEach((n) => n.remove()))
  await browser.pause(400)
  await browser.saveScreenshot(`${SHOTS}/${name}.png`)
}

const opened = (): Promise<string | null> => browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root ?? null)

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

/** Name a new family tree and press Create. */
async function answerTree(name: string): Promise<void> {
  const input = browser.$('.modal-container input[type="text"]')
  await input.waitForDisplayed()
  await input.setValue(name)
  await clickText('.modal-container button', 'Create')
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
 * Set frontmatter on a vault note, as typing in Properties would, a moment
 * after Zyx Plot's own write to it.
 */
async function frontmatter(path: string, values: Record<string, unknown>): Promise<void> {
  await afterOwnWrite()
  await browser.executeObsidian(
    async ({ app }, p, v) => {
      const file = app.vault.getFileByPath(p)!
      await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => Object.assign(fm, v))
    },
    path,
    values
  )
}

/** Right-click as a reader would: the element is scrolled on screen first. */
const rightClickOnScreen = (selector: string, text: string): Promise<void> => rightClick(selector, text, { scroll: true })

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
      // A new vault has no folders, so it doesn't ask for one (#207).
      await answer('Thettana')
      await browser.waitUntil(async () => (await opened()) === 'Thettana', { timeoutMsg: 'Thettana did not open' })
      expect(await readVaultFile('Thettana/project.json')).not.toBeNull()
      expect(await readVaultFile('Thettana.zyxp')).not.toBeNull()
      const tabs = await browser.execute(() => [...document.querySelectorAll('.workspace-leaf.mod-active nav.tabs .tab')].map((e) => e.textContent))
      expect(tabs).toEqual(['Boards', 'Characters', 'Family', 'Places', 'Chapters', 'Settings'])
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
    /** The names on the open family tree. */
    const onTree = (): Promise<string[]> =>
      browser.execute(() => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .tree-body .node .name')].map((e) => e.textContent ?? '').sort())
    // With a family set, a tree shows the full name.
    const FAMILY = ['Aeri', 'Kenera', 'Marvaana', 'Ootana', 'Reni', 'Sumi', 'Tini'].map((n) => `${n} Seer`)

    /** Press a tree's tab and wait for the people in view (those off screen are not drawn). */
    const showTree = async (name: string, people: string[]): Promise<void> => {
      await clickText(`${ACTIVE} .family-view .tabs .tab`, name)
      await browser.waitUntil(
        () =>
          browser.execute((n) => document.querySelector('.workspace-leaf.mod-active .family-view .tabs .tab[aria-selected="true"]')?.textContent === n, name),
        { timeoutMsg: `the tree ${name} is not selected` }
      )
      await browser.waitUntil(
        async () => {
          const shown = await onTree()
          return people.every((p) => shown.includes(p))
        },
        { timeoutMsg: `${name} does not show ${people.join(', ')}` }
      )
      await browser.pause(500)
    }

    /** Fit the tree to the window, as a double-click on empty space does. */
    const fitTree = async (): Promise<void> => {
      await browser.execute(() => document.querySelector('.workspace-leaf.mod-active .family-view .viewport')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
      await browser.pause(500)
    }

    it('Aeri and Kenera share their parents, Ootana and Reni; Ootana has his own', async function () {
      const people = await browser.executeObsidian(({ plugins }) =>
        Object.fromEntries(plugins.zyxPlot.store!.snapshot!.characters.map((c) => [c.id, { family: c.family, father: c.father, mother: c.mother, spouse: c.spouse }]))
      )
      for (const who of ['aeri', 'kenera', 'tini']) expect(people[who]).toMatchObject({ family: 'Seer', father: 'ootana', mother: 'reni' })
      expect(people.ootana).toMatchObject({ father: 'marvaana', mother: 'sumi', spouse: ['reni'] })
      // "Olwen Drask is one dragon's name": no family.
      expect(people['olwen-drask'].family).toBeFalsy()
    })

    it('the FreeFlowing tree: three generations', async function () {
      await clickText(`${ACTIVE} nav.tabs .tab`, 'Family')
      await browser.$(`${ACTIVE} .tree-toolbar`).waitForExist()
      await showTree('FreeFlowing', FAMILY)
      expect(await onTree()).toEqual(FAMILY)
      await fitTree()
      await shot('05-family-tree')
    })

    it('the Everyone tree: a timeline, its rulers in VC and AD/BC', async function () {
      await showTree('Everyone', ['Aeri Seer', 'Kenera Seer'])
      const rulers = await browser.execute(() => [...document.querySelectorAll<HTMLSelectElement>('.workspace-leaf.mod-active select.year-ruler-calendar')].map((s) => s.selectedOptions[0].text))
      expect(rulers).toEqual(['VC', 'AD/BC'])
      // Years per row: 100, then fit: everyone is in view.
      await browser.execute(() => {
        const field = [...document.querySelectorAll('.workspace-leaf.mod-active .tree-toolbar label')].find((l) => l.textContent?.startsWith('Years per row'))!.querySelector('select')!
        field.value = '100'
        field.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await browser.waitUntil(
        () => browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store!.snapshot!.views.find((v) => v.id === 'everyone')?.yearsPerRow === 100),
        { timeoutMsg: 'Years per row was not saved' }
      )
      await fitTree()
      expect(await onTree()).toHaveLength(11)
      await shot('05b-timeline-tree')
    })

    it('+ makes a tree of everyone', async function () {
      await clickText(`${ACTIVE} .family-view .tabs .tab`, '+')
      await answerTree('My tree')
      await browser.waitUntil(async () => (await onTree()).includes('Senkor') && (await onTree()).includes('Ootana Seer'), { timeoutMsg: 'the new tree does not show everyone' })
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
      await rightClickOnScreen('.board-card', 'She first find the issue')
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
      await rightClickOnScreen('.col-head', 'Act 1 Short Stories')
      await menuItem('Set date…')
      await saveDate('8327.5 VC')
      await browser.$(`${ACTIVE} .dates-head`).waitForExist({ timeoutMsg: 'no Dates row' })
    })

    it('8327.5 depends on 1 VC: an arrow between the bars', async function () {
      await rightClickOnScreen('.board-card.band-card', '8327.5')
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
      await browser.$('.modal-container').waitForExist({ reverse: true })
    })

    it('exports a Markdown note that says where each short happens', async function () {
      await clickText(`${ACTIVE} .board-toolbar button`, '📤')
      await browser.$('.modal-container').waitForDisplayed()
      await clickText('.modal-container button', 'Export')
      await browser.$('.modal-container').waitForExist({ reverse: true })
      await browser.waitUntil(async () => (await readVaultFile('Zyx Stories - Thettana.md'))?.includes('The Last Calculation\n\n**Place:** 🏠 Home') ?? false, {
        timeoutMsg: 'the exported note does not give the place'
      })
      await command('open-project')
      await clickText('.prompt .suggestion-item', 'Zyx Stories')
      await browser.$(`${ACTIVE} .board-card`).waitForExist()
    })
  })

  describe('9. Places', function () {
    const NOTES = 'Zyx Stories/boards/thettana/notes'
    const placed = (note: string, id: string): Promise<unknown> =>
      browser.waitUntil(async () => (await readVaultFile(`${NOTES}/${note}.md`))?.includes(`places:\n  - ${id}`) ?? false, { timeoutMsg: `${note} is not in ${id}` })
    const titles = (): Promise<string[]> =>
      browser.execute(() =>
        [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .board-card')].filter((c) => c.querySelector('.card-place-icon')).map((c) => c.innerText.replace(/\s+/g, ' '))
      )

    it('the example has five places', async function () {
      await clickText(`${ACTIVE} nav.tabs .tab`, 'Places')
      await clickText(`${ACTIVE} .places-layout .entity-row span`, "Senkor's office")
      await browser.waitUntil(async () => (await browser.$(`${ACTIVE} .zyx-place-name`).isExisting()) && (await browser.$(`${ACTIVE} .zyx-place-name`).getValue()) === "Senkor's office")
      expect(await browser.$$(`${ACTIVE} .places-layout .entity-row`).length).toBe(5)
      await shot('09-places')
    })

    it('Place… on Senkor’s card', async function () {
      await clickText(`${ACTIVE} nav.tabs .tab`, 'Boards')
      await clickText(`${ACTIVE} .board-tab`, 'Thettana')
      await browser.$(`${ACTIVE} .board-card`).waitForExist()
      await contextMenu('.board-card', 'Asked to review data', 'Place…', "📲 Senkor's office")
      await placed('asked-to-review-data-of-last-7-years', 'senkor-s-office')
    })

    it('the Place row says where each column happens (#122)', async function () {
      const cells = (): Promise<{ text: string; tip: string }[]> =>
        browser.execute(() => [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .places-cell')].map((c) => ({ text: c.innerText.trim(), tip: c.title })))
      await browser.waitUntil(async () => (await cells()).some((c) => c.tip.includes('Asked to review data')), { timeoutMsg: 'Senkor’s card is not in the Place row' })
      const office = (await cells()).find((c) => c.tip.includes('Asked to review data'))!
      expect(office.text).toContain("📲 Senkor's office")
      expect(office.tip).toContain('Summoned by Senkor (Aeri)')
      await shot('09c-place-row')
    })

    it('New place… from a card', async function () {
      await browser.execute(() => {
        const board = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-scroll')!
        board.scrollLeft = board.scrollWidth
      })
      await contextMenu('.board-card', 'Presentation in council meeting', 'Place…', 'New place…')
      const name = browser.$('.modal-container .zyx-place-name')
      await name.waitForDisplayed()
      await name.setValue('Council hall')
      // WebDriver can't type every emoji, so set it as a paste would.
      await browser.execute(() => {
        const input = document.querySelector<HTMLInputElement>('.modal-container .status-icon-input')!
        input.value = '🏛️'
        input.dispatchEvent(new Event('input'))
      })
      await clickButton('Create')
      await browser.$('.modal-container').waitForExist({ reverse: true })
      await placed('presentation-in-council-meeting', 'council-hall')
      expect(await readVaultFile('Zyx Stories/places/council-hall.md')).toContain('icon: 🏛️')
    })

    it('the filter shows what happens in Senkor’s office', async function () {
      await browser.execute(() => {
        document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-scroll')!.scrollLeft = 0
      })
      await clickText(`${ACTIVE} .board-toolbar button`, '🔍')
      await clickText(`${ACTIVE} .filter-select-btn`, 'Place: All ▾')
      await clickText(`${ACTIVE} .filter-popover-actions button`, 'Clear')
      await clickText(`${ACTIVE} .filter-check`, "📲 Senkor's office")
      await browser.waitUntil(async () => (await titles()).length > 0 && (await titles()).every((t) => t.includes('📲')), { timeoutMsg: 'cards of other places are shown' })
      expect((await titles()).join('|')).toContain('Asked to review data')
      // The Manuscript row is left alone.
      expect(await browser.execute(() => document.querySelector('.workspace-leaf.mod-active .board-grid')?.textContent?.includes('Status Report'))).toBe(true)
      await shot('09b-place-filter')
      await clickText(`${ACTIVE} .board-filter-bar .chip`, 'Clear filters ✕')
    })
  })

  describe('10. Story structure', function () {
    const BOARD = 'Zyx Stories/boards/thettana/board.json'
    const STRUCTURE = '.modal-container .zyx-board-structure'
    type Saved = { structure?: string; structures?: { id: string; beats: { id: string; colStart?: string; colEnd?: string }[] }[] }
    const catalyst = async () => {
      const b = JSON.parse((await readVaultFile(BOARD))!) as Saved
      return b.structures?.find((s) => s.id === 'save-the-cat')?.beats.find((x) => x.id === 'catalyst')
    }
    const beats = (): Promise<string[]> => browser.execute((a) => [...document.querySelectorAll<HTMLElement>(`${a} .structure-beat`)].map((n) => n.innerText.trim()), ACTIVE)
    const editBoard = async (value: string): Promise<void> => {
      await contextMenu('.board-tab', 'Thettana', 'Edit board…')
      await browser.$(STRUCTURE).waitForDisplayed()
      await browser.$(STRUCTURE).selectByAttribute('value', value)
    }
    const save = async (): Promise<void> => {
      await clickButton('Save')
      await browser.$('.modal-container').waitForExist({ reverse: true })
    }

    it('choose Save the Cat: Acts and Beats above the Manuscript row', async function () {
      // Chapter 9 ends with the filter bar open: close it, so it isn't in the pictures.
      if (await browser.$(`${ACTIVE} .board-filter-bar`).isExisting()) await clickText(`${ACTIVE} .board-toolbar button`, '🔍')
      await browser.$(`${ACTIVE} .board-filter-bar`).waitForExist({ reverse: true })
      await browser.$(`${ACTIVE} .filter-popover`).waitForExist({ reverse: true })
      await editBoard('save-the-cat')
      await save()
      await browser.waitUntil(async () => (await beats()).includes('Catalyst'), { timeoutMsg: 'no beats on the board' })
      // With 15 shorts, the Catalyst (about a tenth of the way in) lands on Status Report.
      expect(await catalyst()).toMatchObject({ colStart: 'status-report', colEnd: 'status-report' })
      expect(await browser.$(`${ACTIVE} .structure-acts-head`).getText()).toContain('Save the Cat')
      const acts = await browser.execute((a) => [...document.querySelectorAll<HTMLElement>(`${a} .structure-act`)].map((n) => n.innerText.trim()), ACTIVE)
      expect(acts[0]).toBe('Act 1')
      await shot('10-structure')
    })

    it('drag the Catalyst onto Summon', async function () {
      await browser.execute((a) => {
        const bar = [...document.querySelectorAll<HTMLElement>(`${a} .structure-beat`)].find((n) => n.innerText.trim() === 'Catalyst')!
        const col = document.querySelector<HTMLElement>(`${a} .col-head[data-slot="1"]`)!.getBoundingClientRect().width
        const r = bar.getBoundingClientRect()
        const at = (x: number) => ({ bubbles: true, button: 0, clientX: x, clientY: r.top + r.height / 2, pointerId: 1 })
        const x = r.left + r.width / 2
        bar.dispatchEvent(new PointerEvent('pointerdown', at(x)))
        window.dispatchEvent(new PointerEvent('pointermove', at(x + col)))
        window.dispatchEvent(new PointerEvent('pointerup', at(x + col)))
      }, ACTIVE)
      await browser.waitUntil(async () => (await catalyst())?.colStart === 'summon', { timeoutMsg: 'the Catalyst did not move to Summon' })
      expect(await catalyst()).toMatchObject({ colStart: 'summon', colEnd: 'summon' })
    })

    it('try the Hero’s Journey, and come back to your Save the Cat', async function () {
      await editBoard('heros-journey')
      await save()
      await browser.waitUntil(async () => (await beats()).includes('Ordinary World'), { timeoutMsg: 'no Hero’s Journey stages' })

      await editBoard('save-the-cat')
      const label = await browser.execute((sel) => document.querySelector<HTMLSelectElement>(sel)!.selectedOptions[0].textContent, STRUCTURE)
      expect(label).toBe('Save the Cat (15 beats) · your changes kept')
      await shot('10b-edit-board')
      await save()
      await browser.waitUntil(async () => (await beats()).includes('Catalyst'), { timeoutMsg: 'Save the Cat did not come back' })
      expect(await catalyst()).toMatchObject({ colStart: 'summon' })
    })

    it('👀 → Story structure hides the rows, and shows them again', async function () {
      await clickText(`${ACTIVE} .board-toolbar button`, '👀')
      await menuItem('Story structure')
      await browser.$(`${ACTIVE} .structure-head`).waitForExist({ reverse: true })
      await clickText(`${ACTIVE} .board-toolbar button`, '👀')
      await menuItem('Story structure')
      await browser.$(`${ACTIVE} .structure-head`).waitForExist()
    })
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
