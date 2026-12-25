import { browser, expect } from '@wdio/globals'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PROJECT, command, freshStart, openBoard, zyxErrors } from '../helpers'

/**
 * #149: when Obsidian's file watcher misses an edit made outside Obsidian, no
 * vault event comes and the board stays as it was. Reopening the project, or
 * Reload project from disk, reads it from disk again.
 *
 * The missed event is made by marking the file as Zyx Plot's own recent write,
 * which the live reload skips, before changing it on disk.
 */
describe('Reload project from disk', function () {
  let file = ''
  let unitId = ''

  before(async function () {
    await freshStart()
    await openBoard()
    const base = await browser.executeObsidian(({ app }) => (app.vault.adapter as unknown as { basePath: string }).basePath)
    const dir = join(base, PROJECT, 'boards', 'dracula', 'timeline')
    const name = readdirSync(dir).filter((f) => f.endsWith('.md')).sort()[0]
    file = join(dir, name)
    unitId = name.replace(/\.md$/, '')
  })

  /** Change the column's label on disk without Zyx Plot hearing of it. */
  async function relabelUnheard(label: string): Promise<void> {
    await browser.executeObsidian(({ plugins }, path) => {
      ;(plugins.zyxPlot as unknown as { noteOwnWrite(p: string): void }).noteOwnWrite(path)
    }, `${PROJECT}/boards/dracula/timeline/${unitId}.md`)
    writeFileSync(file, readFileSync(file, 'utf8').replace(/^label: .*$/m, `label: '${label}'`))
    await browser.pause(1500)
  }
  const label = (): Promise<string | undefined> =>
    browser.executeObsidian(({ plugins }, id) => plugins.zyxPlot.store?.snapshot?.boards.find((b) => b.board.id === 'dracula')?.timeline.find((u) => u.id === id)?.label, unitId)

  it('a change Obsidian didn’t report stays unseen', async function () {
    const before = await label()
    await relabelUnheard('Missed 1')
    expect(await label()).toBe(before)
  })

  it('Reload project from disk reads it', async function () {
    await command('reload-project')
    await browser.waitUntil(async () => (await label()) === 'Missed 1', { timeoutMsg: 'the command did not reread the file' })
  })

  it('opening the open project again reads it too', async function () {
    await relabelUnheard('Missed 2')
    expect(await label()).toBe('Missed 1')
    await browser.executeObsidian(async ({ plugins }, root) => {
      await (plugins.zyxPlot as unknown as { open(r: string): Promise<void> }).open(root)
    }, PROJECT)
    await browser.waitUntil(async () => (await label()) === 'Missed 2', { timeoutMsg: 'reopening did not reread the file' })
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
