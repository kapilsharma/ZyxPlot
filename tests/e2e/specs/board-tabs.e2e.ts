import { browser, expect } from '@wdio/globals'
import { PROJECT, command, freshStart, openBoard, zyxErrors } from '../helpers'

/** Ten boards with long names: more than fit on a narrow board. */
const NAMES = ['The First Book of the Long Night', 'Second Book: The Crossing', 'Third Book: Ashes of the Old City', 'Fourth Book: A Quiet Harbour',
  'Fifth Book: The Northern Road', 'Sixth Book: What the River Knew', 'Seventh Book: The Last Lighthouse', 'Eighth Book: Salt and Iron',
  'Ninth Book: The Long Way Home']

/** The tab row and each tab, as laid out. */
const layout = (): Promise<{ cls: string; row: { scroll: number; width: number; left: number }; tabs: { name: string; whole: boolean; title: string; active: boolean; left: number; right: number }[] }> =>
  browser.execute(() => {
    const row = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-tabs')!
    const box = row.getBoundingClientRect()
    return {
      cls: row.className,
      row: { scroll: row.scrollLeft, width: row.clientWidth, left: box.left },
      tabs: [...row.querySelectorAll<HTMLElement>('.board-tab:not(.add)')].map((t) => {
        const name = t.querySelector<HTMLElement>('.board-tab-name')!
        const r = t.getBoundingClientRect()
        return { name: name.textContent ?? '', whole: name.scrollWidth <= name.clientWidth + 1, title: t.title.split('\n')[0], active: t.classList.contains('active'), left: r.left - box.left, right: r.right - box.left }
      })
    }
  })

/** Board tabs that don't fit (#155): full names on a row that scrolls, or tabs that shrink. */
describe('Board tabs', function () {
  before(async function () {
    await freshStart()
    // A narrow window, and nine more boards with long names.
    await browser.execute(() => {
      const req = (window as unknown as { require: (m: string) => { remote?: { getCurrentWindow(): { unmaximize(): void; setContentSize(w: number, h: number): void } } } }).require
      const win = req('electron').remote?.getCurrentWindow()
      win?.unmaximize()
      win?.setContentSize(900, 700)
    })
    await browser.executeObsidian(async ({ app }, root, names) => {
      const ids: string[] = []
      for (const [i, name] of names.entries()) {
        const id = `book-${i + 1}`
        ids.push(id)
        await app.vault.createFolder(`${root}/boards/${id}`)
        const board = { id, name, cards: [], hiddenRows: [], hiddenCols: [], presets: [], rowOrder: [], rowGroupOrder: [], colOrder: [], collapsedRowGroups: [], collapsedColGroups: [], zoom: 1, views: [] }
        await app.vault.create(`${root}/boards/${id}/board.json`, JSON.stringify(board, null, 2))
      }
      const file = app.vault.getFileByPath(`${root}/project.json`)!
      const project = JSON.parse(await app.vault.read(file)) as { boards: string[] }
      project.boards = [...project.boards, ...ids]
      await app.vault.modify(file, JSON.stringify(project, null, 2))
    }, PROJECT, NAMES)
    await openBoard()
    await browser.waitUntil(async () => (await layout()).tabs.length === 10, { timeoutMsg: 'the boards did not all get a tab' })
  })

  after(async function () {
    await browser.executeObsidian(({ plugins }) => {
      plugins.zyxPlot.prefs.boardTabs = 'scroll'
    })
  })

  it('by default shows every name whole, on a row that scrolls, with the name first in the tooltip', async function () {
    const { cls, tabs } = await layout()
    expect(cls).toContain('tabs-scroll')
    expect(tabs.every((t) => t.whole)).toBe(true)
    expect(tabs.map((t) => t.title)).toEqual(tabs.map((t) => t.name))
    // More than fits: the last tab is past the right edge.
    const { row } = await layout()
    expect(tabs[tabs.length - 1].right).toBeGreaterThan(row.width)
  })

  it('scrolls the tabs with the mouse wheel', async function () {
    await browser.execute(() => {
      const row = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-tabs')!
      row.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, bubbles: true, cancelable: true }))
    })
    await browser.waitUntil(async () => (await layout()).row.scroll > 0, { timeoutMsg: 'the wheel did not scroll the tabs' })
  })

  it('brings a newly chosen board’s tab into view', async function () {
    await browser.execute(() => {
      const row = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .board-tabs')!
      row.scrollLeft = 0
      ;[...row.querySelectorAll<HTMLElement>('.board-tab:not(.add)')].pop()!.click()
    })
    await browser.waitUntil(
      async () => {
        const { row, tabs } = await layout()
        const active = tabs.find((t) => t.active)
        return !!active && active.name === NAMES[NAMES.length - 1] && active.left >= -1 && active.right <= row.width + 1
      },
      { timeoutMsg: 'the chosen board’s tab is not in view' }
    )
  })

  it('shrinks the tabs instead after "Switch board tabs", cutting long names off', async function () {
    await command('switch-board-tabs')
    await browser.waitUntil(async () => (await layout()).cls.includes('tabs-shrink'), { timeoutMsg: 'the tabs did not switch' })
    const { row, tabs } = await layout()
    // Every tab fits, and long names are cut off; the tooltip still has them whole.
    expect(tabs[tabs.length - 1].right).toBeLessThanOrEqual(row.width + 1)
    expect(tabs.some((t) => !t.whole)).toBe(true)
    expect(tabs.map((t) => t.title)).toEqual(tabs.map((t) => t.name))
    expect(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.prefs.boardTabs)).toBe('shrink')
  })

  it('logs no Zyx Plot errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
