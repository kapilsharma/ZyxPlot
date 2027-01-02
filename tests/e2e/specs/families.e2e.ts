import { browser, expect } from '@wdio/globals'
import { Key } from 'webdriverio'
import { PROJECT, clickText, command, contextMenu, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const PROJECT_FILE = `${PROJECT}/project.json`
const SEWARD = `${PROJECT}/characters/john-seward.md`
const HARKER = `${PROJECT}/characters/jonathan-harker.md`

/** Each character's family as the open project has it, by id ('' for none). */
const families = (): Promise<Record<string, string>> =>
  browser.executeObsidian(({ plugins }) =>
    Object.fromEntries(plugins.zyxPlot.store!.board(null)!.characters.map((c) => [c.id, c.family ?? '']))
  )

/** A family only from the `family` field (#108), and the one-time upgrade that keeps older trees. */
describe('Families', function () {
  describe('in a current project', function () {
    before(async function () {
      await freshStart()
      await openBoard()
    })

    it('come only from the family field, never from a last name', async function () {
      const f = await families()
      expect(f['jonathan-harker']).toBe('Harker')
      expect(f['lucy-westenra']).toBe('Westenra')
      // A two-word name with no family field has no family.
      expect(f['john-seward']).toBe('')
      expect(f['abraham-van-helsing']).toBe('')
    })

    it('opening it writes nothing', async function () {
      expect(await readVaultFile(SEWARD)).not.toContain('family:')
    })

    it('makes a new tree from the Family tab, saved in the project', async function () {
      await command('show-family')
      const tab = (text: string): Promise<boolean> =>
        browser.execute(
          (t) => {
            const b = [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .family-view .tabs .tab')].find((e) => e.textContent === t || e.title === t)
            b?.click()
            return !!b
          },
          text
        )
      await browser.waitUntil(() => tab('New tree'), { timeoutMsg: 'no + tab for a new tree' })
      const name = browser.$('.modal-container input[type="text"]')
      await name.waitForDisplayed()
      await name.setValue('Everyone e2e')
      await browser.$('.modal-container button.mod-cta').click()
      await browser.$('.modal-container').waitForExist({ reverse: true })
      // Its tab is the selected one, and it draws people.
      await browser.waitUntil(
        () =>
          browser.execute(
            () =>
              document.querySelector('.workspace-leaf.mod-active .family-view .tabs .tab[aria-selected="true"]')?.textContent === 'Everyone e2e'
          ),
        { timeoutMsg: 'the new tree is not selected' }
      )
      await expect(browser.$$('.workspace-leaf.mod-active .family-view .name')).toBeElementsArrayOfSize({ gte: 2 })
      const saved = await browser.executeObsidian(async ({ app }, dir) => {
        for (const f of (await app.vault.adapter.list(dir)).files) {
          if ((JSON.parse(await app.vault.adapter.read(f)) as { name?: string }).name === 'Everyone e2e') return true
        }
        return false
      }, `${PROJECT}/views`)
      expect(saved).toBe(true)
    })

    it('logs no errors', async function () {
      expect(await zyxErrors()).toEqual([])
    })
  })

  // #210: several people selected with a rectangle or Shift + click, and moved together.
  describe('moving several people', function () {
    const VIEW = `${PROJECT}/views/the-two-families.json`
    const TREE = '.workspace-leaf.mod-active .family-view'
    type Box = { left: number; top: number; right: number; bottom: number; x: number; y: number }
    const box = (id: string): Promise<Box> =>
      browser.execute((sel) => {
        const r = document.querySelector(sel)!.getBoundingClientRect()
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
      }, `${TREE} .node[data-id="${id}"]`)
    /** Where someone is in the canvas: the toolbar above it can take another line after a move. */
    const place = async (id: string): Promise<[number, number]> => {
      const [b, top] = [await box(id), await browser.execute((sel) => document.querySelector(sel)!.getBoundingClientRect().top, `${TREE} .viewport`)]
      return [Math.round(b.left), Math.round(b.top - top)]
    }
    const picked = (): Promise<string[]> => browser.execute((sel) => [...document.querySelectorAll<HTMLElement>(sel)].map((n) => n.dataset.id!).sort(), `${TREE} .node.picked`)
    const saved = (): Promise<{ arranged: boolean; members: string[]; overrides: Record<string, { x: number; y: number }>; edgeRoutes: Record<string, { x: number; y: number }[]> }> =>
      browser.executeObsidian(({ plugins }) => {
        const v = plugins.zyxPlot.store!.board(null)!.views.find((w) => w.id === 'the-two-families')!
        return JSON.parse(JSON.stringify({ arranged: v.arranged, members: v.members, overrides: v.overrides, edgeRoutes: v.edgeRoutes }))
      })
    const drag = async (from: { x: number; y: number }, to: { x: number; y: number }, shift = false): Promise<void> => {
      const mouse = browser
        .action('pointer')
        .pause(20)
        .move({ x: Math.round(from.x), y: Math.round(from.y) })
        .down()
        .move({ x: Math.round(to.x), y: Math.round(to.y), duration: 200 })
        .up()
        .pause(20)
      // Step by step beside the mouse: Shift goes down before it and up after it.
      const key = browser.action('key').down(Key.Shift).pause(20).pause(20).pause(20).pause(20).up(Key.Shift)
      await browser.actions(shift ? [key, mouse] : [mouse])
    }
    /** An empty spot in the canvas's bottom left corner. */
    const empty = (): Promise<{ x: number; y: number }> =>
      browser.execute((sel) => {
        const r = document.querySelector(sel)!.getBoundingClientRect()
        return { x: Math.round(r.left + 12), y: Math.round(r.bottom - 12) }
      }, `${TREE} .viewport`)
    const button = (text: string): ReturnType<typeof browser.$> => browser.$(`${TREE} .tree-tools`).$(`button=${text}`)
    const couple = ['jonathan-harker', 'mina-harker']
    let line: string

    before(async function () {
      await freshStart()
      await openBoard()
      await command('show-family')
      await browser.$(`${TREE} .node`).waitForExist()
      // Their line gets a bend, as if bent by hand; zoomed out, so there is empty space all round.
      line = await browser.execute((sel) => document.querySelector<SVGElement>(sel)!.dataset.edgeId!, `${TREE} [data-edge-id^="partner:"]`)
      await browser.executeObsidian(
        async ({ app }, path, id) => {
          const v = JSON.parse(await app.vault.adapter.read(path)) as Record<string, unknown>
          const f = app.vault.getFileByPath(path)!
          await app.vault.modify(f, JSON.stringify({ ...v, zoom: 0.6, panX: 300, panY: 200, edgeRoutes: { [id]: [{ x: 0, y: -60 }] } }, null, 2))
        },
        VIEW,
        line
      )
      await browser.waitUntil(async () => !!(await saved()).edgeRoutes[line], { timeoutMsg: 'the bend was not read' })
    })

    it('selects with Shift and a rectangle, and moves them and their line in one drag', async function () {
      const was = await saved()
      const [a, b] = [await box(couple[0]), await box(couple[1])]
      const places = (): Promise<[number, number][]> => Promise.all([...couple, 'quincey-harker'].map(place))
      const before = await places()
      await drag({ x: Math.min(a.left, b.left) - 15, y: a.top - 15 }, { x: Math.max(a.right, b.right) - 10, y: a.bottom + 5 }, true)
      expect(await picked()).toEqual(couple)
      await expect(browser.$(`${TREE} .selection-bar strong`)).toHaveText('2 selected')

      await drag(a, { x: a.x - 60, y: a.y + 30 })
      await browser.waitUntil(async () => (await saved()).arranged, { timeoutMsg: 'the move was not saved' })
      const now = await saved()
      // In the tree's own units: 0.6 of a pixel each.
      expect(now.edgeRoutes[line][0].x - was.edgeRoutes[line][0].x).toBeCloseTo(-100, 0)
      expect(now.edgeRoutes[line][0].y - was.edgeRoutes[line][0].y).toBeCloseTo(50, 0)
      const moved = (await places()).map(([x, y], i) => [Math.round(x - before[i][0]), Math.round(y - before[i][1])])
      expect(moved).toEqual([[-60, 30], [-60, 30], [0, 0]])
      // Still selected, for another drag.
      expect(await picked()).toEqual(couple)

      await button('Undo move').click()
      await browser.waitUntil(async () => !(await saved()).arranged, { timeoutMsg: 'the move was not undone' })
      expect(await saved()).toEqual(was)
      await expect(button('Undo move')).not.toBeExisting()
    })

    it('Esc and a click on empty space clear the selection, and the traced person', async function () {
      expect(await picked()).toEqual(couple)
      await browser.keys('Escape')
      expect(await picked()).toEqual([])
      const a = await box(couple[0])
      await drag(a, a)
      await expect(browser.$(`${TREE} .node.selected`)).toBeExisting()
      const e = await empty()
      await drag(e, e)
      await expect(browser.$(`${TREE} .node.selected`)).not.toBeExisting()
    })

    it('selects from a person’s menu: children, descendants, family, everyone to the right', async function () {
      const NODE = '.family-view .node'
      await contextMenu(NODE, 'Jonathan Harker', 'Select…', 'Children')
      await browser.waitUntil(async () => (await picked()).join() === 'jonathan-harker,quincey-harker')
      // On someone selected already, it adds.
      await contextMenu(NODE, 'Jonathan Harker', 'Select…', 'Spouse')
      await browser.waitUntil(async () => (await picked()).join() === 'jonathan-harker,mina-harker,quincey-harker')
      // On someone else, it starts again.
      await contextMenu(NODE, 'Lucy Westenra', 'Select…', 'Whole family')
      await browser.waitUntil(async () => (await picked()).join() === 'lucy-westenra,mrs-westenra')
      await browser.keys('Escape')
      const from = (await box(couple[0])).x
      const right = (await Promise.all(['mina-harker', 'quincey-harker', 'mrs-westenra', 'lucy-westenra'].map(async (id) => ({ id, x: (await box(id)).x })))).filter((p) => p.x > from)
      await contextMenu(NODE, 'Jonathan Harker', 'Select…', 'Everyone to the right')
      await browser.waitUntil(async () => (await picked()).join() === [couple[0], ...right.map((p) => p.id)].sort().join())
      await browser.keys('Escape')
      expect(await picked()).toEqual([])
    })

    it('Select picks people with a click, and Hand traces again', async function () {
      await button('Select').click()
      for (const id of [couple[0], 'quincey-harker', couple[0]]) {
        const p = await box(id)
        await drag(p, p)
      }
      expect(await picked()).toEqual(['quincey-harker'])
      // Someone outside the selection moves alone; the selection stays.
      const a = await box(couple[0])
      const kid = await place('quincey-harker')
      await drag(a, { x: a.x, y: a.y - 40 })
      await browser.waitUntil(async () => (await saved()).arranged)
      expect(await place('quincey-harker')).toEqual(kid)
      expect(await picked()).toEqual(['quincey-harker'])
      // Undo is only for the last move: gone once a line changes.
      await expect(button('Undo move')).toBeExisting()
      await clickText(`${TREE} .tree-toolbar button`, 'Reset 1 line')
      await button('Undo move').waitForExist({ reverse: true })
      await button('Hand').click()
      await drag(await box(couple[1]), await box(couple[1]))
      await expect(browser.$(`${TREE} .node.selected`)).toBeExisting()
    })

    it('has nothing to select with while the project is locked', async function () {
      await command('toggle-lock')
      await browser.$(`${TREE} .tree-tools`).waitForExist({ reverse: true })
      expect(await picked()).toEqual([])
      await command('toggle-lock')
      await browser.$(`${TREE} .tree-tools`).waitForExist()
    })

    it('logs no errors', async function () {
      expect(await zyxErrors()).toEqual([])
    })
  })

  // #183: each ruler of a timeline tree has its own calendar, kept on this device.
  describe('on a timeline tree', function () {
    const VIEW = `${PROJECT}/views/the-two-families.json`
    const picker = (side: string): string => `.workspace-leaf.mod-active .family-view select.year-ruler-calendar.${side}`
    const look = (): Promise<{ left: string[]; right: string[]; lucy: string | undefined; quincey: string | undefined; picked: string[] }> =>
      browser.execute(() => {
        const root = document.querySelector('.workspace-leaf.mod-active .family-view')!
        const labels = (side: string): string[] => [...root.querySelectorAll(`.year-ruler.${side} .year-label`)].map((e) => e.textContent ?? '')
        const dates = (id: string): string | undefined => root.querySelector(`.node[data-id="${id}"] .dates`)?.textContent ?? undefined
        return {
          left: labels('left'),
          right: labels('right'),
          lucy: dates('lucy-westenra'),
          quincey: dates('quincey-harker'),
          picked: [...root.querySelectorAll<HTMLSelectElement>('select.year-ruler-calendar')].map((s) => s.selectedOptions[0].text)
        }
      })
    let file: string | null

    before(async function () {
      await freshStart()
      await browser.executeObsidian(
        async ({ app }, calendars, tree) => {
          await app.vault.adapter.write(calendars, JSON.stringify({ calendars: [{ name: 'Elder', short: 'EC', start: '1801', yearLength: 1 }] }))
          const view = JSON.parse(await app.vault.adapter.read(tree)) as Record<string, unknown>
          await app.vault.adapter.write(tree, JSON.stringify({ ...view, mode: 'timeline', zoom: 1, panX: 300, panY: 200 }, null, 2))
        },
        `${PROJECT}/calendars.json`,
        VIEW
      )
      await openBoard()
      await command('show-family')
      await browser.$(picker('left')).waitForDisplayed()
      file = await readVaultFile(VIEW)
    })

    it('counts in the project’s calendar on the left and Gregorian on the right', async function () {
      const now = await look()
      expect(now.picked).toEqual(['EC', 'AD/BC'])
      expect(now.left).toContain('80')
      expect(now.right).toContain('1880')
      // The dates under the names follow the left ruler.
      expect(now.lucy).toBe('74 EC – 93 EC')
      if (process.env.E2E_SHOTS) await browser.saveScreenshot(`${process.env.E2E_SHOTS}/tree-rulers.png`)
    })

    it('lets each ruler pick its own calendar, and remembers it without changing the tree’s file', async function () {
      await browser.$(picker('left')).selectByVisibleText('AD/BC')
      await browser.waitUntil(async () => (await look()).left.includes('1880'), { timeoutMsg: 'the left ruler did not change' })
      await browser.$(picker('right')).selectByVisibleText('EC')
      await browser.waitUntil(async () => (await look()).right.includes('80'), { timeoutMsg: 'the right ruler did not change' })
      const now = await look()
      expect(now.picked).toEqual(['AD/BC', 'EC'])
      expect(now.lucy).toBe('1874 – 20 Sep 1893')
      expect(now.quincey).toBe('b. 6 Nov 1894')
      const saved = await browser.executeObsidian(({ plugins }) => (plugins.zyxPlot.prefs as unknown as { treeRulers: Record<string, unknown> }).treeRulers)
      expect(saved).toEqual({ [`${PROJECT}::the-two-families`]: { left: 'Gregorian', right: 'Elder' } })
      expect(await readVaultFile(VIEW)).toBe(file)
    })

    it('shows “Show missing people” as a full-size checkbox, ticked and not (#206)', async function () {
      const box = browser.$('.workspace-leaf.mod-active .tree-toolbar input[type="checkbox"]')
      const size = async (): Promise<{ width: number; height: number }> => {
        const { width, height } = await box.getSize()
        return { width: Math.round(width), height: Math.round(height) }
      }
      const was = await box.isSelected()
      const before = await size()
      expect(before.width).toBeGreaterThanOrEqual(12)
      expect(before.width).toBe(before.height)
      await box.click()
      await browser.waitUntil(async () => (await box.isSelected()) === !was, { timeoutMsg: 'the click did not change the checkbox' })
      expect(await size()).toEqual(before)
      await box.click()
      await browser.waitUntil(async () => (await box.isSelected()) === was, { timeoutMsg: 'the second click did not change it back' })
    })

    it('a press on the list does not drag the tree', async function () {
      const panning = await browser.execute((sel) => {
        document.querySelector(sel)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }))
        return !!document.querySelector('.workspace-leaf.mod-active .family-view .viewport.panning')
      }, picker('left'))
      expect(panning).toBe(false)
    })

    it('logs no errors', async function () {
      expect(await zyxErrors()).toEqual([])
    })
  })

  describe('in a project from before 2.4.0', function () {
    before(async function () {
      await freshStart()
      // Take the mark away, as a project last opened by 2.3 has none.
      await browser.executeObsidian(
        async ({ app }, path) => {
          const project = JSON.parse(await app.vault.adapter.read(path)) as Record<string, unknown>
          delete project.familiesFromNames
          await app.vault.adapter.write(path, JSON.stringify(project, null, 2) + '\n')
        },
        PROJECT_FILE
      )
      await openBoard()
    })

    it('writes the family each person used to get from their name, and marks the project', async function () {
      await browser.waitUntil(async () => JSON.parse((await readVaultFile(PROJECT_FILE)) ?? '{}').familiesFromNames === true, {
        timeoutMsg: 'the project was not marked'
      })
      await browser.waitUntil(async () => /^family: Seward$/m.test((await readVaultFile(SEWARD)) ?? ''), { timeoutMsg: 'Seward got no family' })
      const f = await families()
      expect(f['john-seward']).toBe('Seward')
      expect(f['abraham-van-helsing']).toBe('Helsing')
      // A family already set stays as it is.
      expect(f['jonathan-harker']).toBe('Harker')
      expect(await readVaultFile(HARKER)).toMatch(/^family: Harker$/m)
    })

    it('logs no errors', async function () {
      expect(await zyxErrors()).toEqual([])
    })
  })
})
