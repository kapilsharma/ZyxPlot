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
