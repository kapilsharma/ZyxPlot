import { browser, expect } from '@wdio/globals'
import { PROJECT, command, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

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
