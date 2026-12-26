import { browser, expect } from '@wdio/globals'
import { PROJECT, command, freshStart, readVaultFile, zyxErrors } from '../helpers'

/**
 * #161 (#162–#166): several projects open at once, each in its own tabs. Two
 * projects: the test vault's Dracula and the built-in example, Zyx Stories.
 * The side note following its board across projects is in project-switch.e2e.ts.
 */
const EXAMPLE = 'Zyx Stories'

/** Make the board tab of `root` the active one. */
const showBoard = (root: string): Promise<void> =>
  browser.executeObsidian(({ app }, r) => {
    const leaf = app.workspace.getLeavesOfType('zyx-plot-board').find((l) => (l.view as unknown as { root: string }).root === r)!
    app.workspace.setActiveLeaf(leaf, { focus: true })
  }, root)

/** The board tabs, by project, with how many cards each draws and whether it shows the old one-project notice. */
const boards = (): Promise<{ root: string; cards: number; notice: boolean }[]> =>
  browser.executeObsidian(({ app }) =>
    app.workspace
      .getLeavesOfType('zyx-plot-board')
      .map((l) => ({
        root: (l.view as unknown as { root: string }).root,
        cards: l.view.containerEl.querySelectorAll('.board-card').length,
        notice: l.view.containerEl.innerText.includes('Another project is open')
      }))
      .sort((a, b) => a.root.localeCompare(b.root))
  )

/** The open projects' folders. */
const openProjects = (): Promise<string[]> =>
  browser.executeObsidian(({ plugins }) => plugins.zyxPlot.projects.all().map((s) => s.root).sort())

/** The first board's zoom as saved in its board.json. */
async function savedZoom(root: string): Promise<number> {
  const id = await browser.executeObsidian(({ plugins }, r) => plugins.zyxPlot.storeFor(r)!.board(null)!.board.id, root)
  return (JSON.parse((await readVaultFile(`${root}/boards/${id}/board.json`))!) as { zoom: number }).zoom
}

describe('Several projects open at once', function () {
  before(async function () {
    await freshStart()
    await browser.executeObsidian(async ({ app, plugins }, root) => {
      const p = plugins.zyxPlot as unknown as { createExample(parent: string): Promise<string | null>; open(root: string): Promise<void> }
      await p.createExample('')
      app.workspace.iterateAllLeaves((l) => {
        if (l.getRoot() === app.workspace.rootSplit) l.detach()
      })
      await p.open(root)
    }, PROJECT)
    await browser.executeObsidian(async ({ plugins }, root) => {
      await (plugins.zyxPlot as unknown as { open(root: string): Promise<void> }).open(root)
    }, EXAMPLE)
  })

  it('both open, each in its own tab, both drawn', async function () {
    await browser.waitUntil(async () => {
      const b = await boards()
      return b.length === 2 && b.every((x) => x.cards > 0)
    }, { timeoutMsg: 'expected two drawn boards' })
    const b = await boards()
    expect(b.map((x) => x.root)).toEqual([PROJECT, EXAMPLE])
    expect(b.some((x) => x.notice)).toBe(false)
    expect(await openProjects()).toEqual([PROJECT, EXAMPLE])
  })

  it('a command acts on the active tab’s project, and its edit lands in that project’s files', async function () {
    const [dracula, example] = [await savedZoom(PROJECT), await savedZoom(EXAMPLE)]
    await showBoard(PROJECT)
    expect(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root)).toBe(PROJECT)
    await command('zoom-in')
    await browser.waitUntil(async () => (await savedZoom(PROJECT)) > dracula, { timeoutMsg: 'Dracula’s zoom was not saved' })
    expect(await savedZoom(EXAMPLE)).toBe(example)

    await showBoard(EXAMPLE)
    expect(await browser.executeObsidian(({ plugins }) => plugins.zyxPlot.store?.root)).toBe(EXAMPLE)
    const draculaNow = await savedZoom(PROJECT)
    await command('zoom-in')
    await browser.waitUntil(async () => (await savedZoom(EXAMPLE)) > example, { timeoutMsg: 'the example’s zoom was not saved' })
    expect(await savedZoom(PROJECT)).toBe(draculaNow)
  })

  it('an outside change reloads only the project it is in', async function () {
    // Mark the example's snapshot, then change a Dracula note in the vault.
    await browser.executeObsidian(({ plugins }, r) => {
      ;(window as unknown as { __mark: unknown }).__mark = plugins.zyxPlot.storeFor(r)!.snapshot
    }, EXAMPLE)
    const unit = await browser.executeObsidian(async ({ app, plugins }, r) => {
      const data = plugins.zyxPlot.storeFor(r)!.board(null)!
      const u = data.timeline[0]
      const path = `${r}/boards/${data.board.id}/timeline/${u.id}.md`
      const file = app.vault.getFileByPath(path)!
      await app.vault.modify(file, (await app.vault.read(file)).replace(/^label: .*$/m, "label: 'Changed outside'"))
      return u.id
    }, PROJECT)
    await browser.waitUntil(
      async () =>
        (await browser.executeObsidian(({ plugins }, [r, id]) => plugins.zyxPlot.storeFor(r)!.board(null)!.timeline.find((u) => u.id === id)?.label, [PROJECT, unit] as const)) ===
        'Changed outside',
      { timeoutMsg: 'Dracula did not pick up the outside change' }
    )
    expect(
      await browser.executeObsidian(({ plugins }, r) => plugins.zyxPlot.storeFor(r)!.snapshot === (window as unknown as { __mark: unknown }).__mark, EXAMPLE)
    ).toBe(true)
  })

  it('a link in a note of one project to a card of the other shows it on that project’s board', async function () {
    // A Dracula note, in a tab of its own.
    const notePath = await browser.executeObsidian(async ({ app, plugins }, r) => {
      const data = plugins.zyxPlot.storeFor(r)!.board(null)!
      const path = `${r}/boards/${data.board.id}/notes/${data.notes[0].id}.md`
      await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(path)!)
      return path
    }, PROJECT)
    const target = await browser.executeObsidian(({ plugins }, r) => {
      const data = plugins.zyxPlot.storeFor(r)!.board(null)!
      const card = data.board.cards.find((c) => data.notes.some((n) => n.uid === c.noteUid))!
      return { board: data.board.name, title: data.notes.find((n) => n.uid === card.noteUid)!.title }
    }, EXAMPLE)
    await browser.executeObsidian(({ app }, [link, from]) => app.workspace.openLinkText(link, from, false), [
      `${EXAMPLE}.zyxp#${target.board}#card:${target.title}`,
      notePath
    ] as const)
    // The example's board outlines the card; the note tab now shows that card's note.
    await browser.waitUntil(
      async () =>
        browser.executeObsidian(({ app }, r) => {
          const leaf = app.workspace.getLeavesOfType('zyx-plot-board').find((l) => (l.view as unknown as { root: string }).root === r)
          return !!leaf?.view.containerEl.querySelector('.board-card.zyx-link-target')
        }, EXAMPLE),
      { timeoutMsg: 'the example’s board did not show the card' }
    )
    const notes = await browser.executeObsidian(({ app }) =>
      app.workspace.getLeavesOfType('markdown').map((l) => (l.view as unknown as { file?: { path: string } }).file?.path ?? '')
    )
    expect(notes).toHaveLength(1)
    expect(notes[0].startsWith(`${EXAMPLE}/`)).toBe(true)
    // Dracula's board was left alone.
    expect((await boards()).map((b) => b.root)).toEqual([PROJECT, EXAMPLE])
  })

  it('closing the last tab of one frees it; the other keeps working', async function () {
    await browser.executeObsidian(({ app }, r) => {
      app.workspace.iterateAllLeaves((l) => {
        const state = l.getViewState().state as { root?: string } | undefined
        if (state?.root === r) l.detach()
      })
    }, PROJECT)
    await browser.waitUntil(async () => (await openProjects()).join() === EXAMPLE, { timeout: 15000, timeoutMsg: 'Dracula was not freed' })
    await showBoard(EXAMPLE)
    const before = await savedZoom(EXAMPLE)
    await command('zoom-in')
    await browser.waitUntil(async () => (await savedZoom(EXAMPLE)) > before, { timeoutMsg: 'the example stopped working' })
    // Opening Dracula again reads it from disk, with the outside change.
    await browser.executeObsidian(async ({ plugins }, r) => {
      await (plugins.zyxPlot as unknown as { open(root: string): Promise<void> }).open(r)
    }, PROJECT)
    await browser.waitUntil(async () => (await boards()).length === 2 && (await boards()).every((b) => b.cards > 0), { timeoutMsg: 'Dracula did not open again' })
  })

  it('logs no Zyx Plot errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
