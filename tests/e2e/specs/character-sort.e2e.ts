import { browser, expect } from '@wdio/globals'
import { command, freshStart, openBoard, zyxErrors } from '../helpers'

/** #159: the Characters tab's list sorted by a first key, then a second, with a heading per value. */
describe('Sorting the Characters list', function () {
  /** The list as shown: headings as `# …`, characters by name. */
  const list = (): Promise<string[]> =>
    browser.execute(() =>
      [...document.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .entity-list li')].map((li) =>
        li.classList.contains('entity-section') ? `# ${li.innerText.trim()}` : (li.querySelector('.entity-row span:nth-child(2)')?.textContent ?? '').trim()
      )
    )

  /** Pick a value in the Sort by (0) or then by (1) dropdown. */
  const pick = (which: 0 | 1, value: string): Promise<void> =>
    browser.execute(
      (i, v) => {
        const select = document.querySelectorAll<HTMLSelectElement>('.workspace-leaf.mod-active .entity-sort select')[i]
        select.value = v
        select.dispatchEvent(new Event('change'))
      },
      which,
      value
    )

  const saved = (): Promise<unknown> => browser.executeObsidian(({ plugins }) => (plugins.zyxPlot.prefs as unknown as { characterSort: Record<string, unknown> }).characterSort.Dracula ?? null)

  before(async function () {
    await freshStart()
    await openBoard()
    await command('show-characters')
    await browser.$('.workspace-leaf.mod-active .entity-row').waitForExist()
  })

  it('sorts by name by default, with no headings', async function () {
    const shown = await list()
    expect(shown.some((s) => s.startsWith('#'))).toBe(false)
    expect(shown.slice(0, 3)).toEqual(['Abraham Van Helsing', 'Arthur Holmwood', 'Count Dracula'])
    expect(shown[shown.length - 1]).toBe('The Three Women')
  })

  it('sorts by group, then name, with a heading per group and those without one last', async function () {
    await pick(0, 'group')
    await browser.waitUntil(async () => (await list())[0] === '# Carfax Asylum', { timeoutMsg: 'the list was not sorted by group' })
    const shown = await list()
    expect(shown.filter((s) => s.startsWith('#'))).toEqual(['# Carfax Asylum', '# The Hunters', '# The Un-Dead', '# Whitby', '# No group'])
    expect(shown[1]).toBe('R. M. Renfield')
    expect(shown.slice(shown.indexOf('# The Un-Dead') + 1, shown.indexOf('# Whitby'))).toEqual(['Count Dracula', 'The Three Women'])
    expect(shown[shown.length - 1]).toBe('Quincey Harker')
  })

  it('remembers the choice for the project, and forgets it when set back to name', async function () {
    expect(await saved()).toEqual({ first: 'group', then: 'none' })
    await pick(0, 'name')
    await browser.waitUntil(async () => !(await list()).some((s) => s.startsWith('#')), { timeoutMsg: 'the headings stayed' })
    expect(await saved()).toBeNull()
  })

  it('logs no Zyx Plot errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
