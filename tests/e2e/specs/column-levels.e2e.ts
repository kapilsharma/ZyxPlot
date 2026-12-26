import { browser, expect } from '@wdio/globals'
import { PROJECT, command, freshStart, openBoard, zyxErrors } from '../helpers'

/**
 * #167: in the Chapters tab, "+ <level>" adds a group of that level. With the
 * levels Book › Part › Chapter, "+ Part" makes a Part inside a Book, not a
 * Book; the form says "New part" and "Part name", and follows its Inside choice.
 */
describe('Adding column groups by level', function () {
  const click = (text: string): Promise<void> =>
    browser.execute((t) => [...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .entity-list-actions button')].find((x) => x.textContent === t)!.click(), text)
  const form = (): Promise<{ heading: string; placeholder: string; inside: string }> =>
    browser.execute(() => {
      const f = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .entity-form')!
      const insideRow = [...f.querySelectorAll<HTMLElement>('.setting-item')].find((s) => s.querySelector('.setting-item-name')?.textContent === 'Inside')
      const select = insideRow?.querySelector<HTMLSelectElement>('select')
      return {
        heading: f.querySelector('h3')?.textContent ?? '',
        placeholder: f.querySelector<HTMLInputElement>('input[type="text"]')?.placeholder ?? '',
        inside: select ? select.options[select.selectedIndex].text : ''
      }
    })
  const groupFile = async (label: string): Promise<string | null> =>
    browser.executeObsidian(async ({ app }, dir, l) => {
      for (const f of app.vault.getFiles().filter((x) => x.path.startsWith(dir))) {
        const text = await app.vault.read(f)
        if (text.includes(`label: ${l}`) || text.includes(`label: '${l}'`)) return text
      }
      return null
    }, `${PROJECT}/boards/dracula/colgroups/`, label)

  before(async function () {
    await freshStart()
    // Three levels: the book's Parts become Books, and Parts sit inside them.
    await browser.executeObsidian(async ({ app }, root) => {
      const file = app.vault.getFileByPath(`${root}/project.json`)!
      const project = JSON.parse(await app.vault.read(file)) as Record<string, unknown>
      project.timelineLevelLabels = ['Book', 'Part', 'Chapter']
      await app.vault.modify(file, JSON.stringify(project, null, 2))
    }, PROJECT)
    await openBoard()
    await command('show-timeline')
    await browser.$('.workspace-leaf.mod-active .entity-list-actions').waitForExist()
  })

  it('"+ Book" adds a top-level group', async function () {
    await click('+ Book')
    await browser.waitUntil(async () => (await form()).heading === 'New book', { timeoutMsg: 'no New book form' })
    const f = await form()
    expect(f.placeholder).toBe('Book name')
    expect(f.inside).toBe('Top level')
  })

  it('"+ Part" opens a Part inside the last Book, saying so', async function () {
    await click('+ Part')
    await browser.waitUntil(async () => (await form()).heading === 'New part', { timeoutMsg: 'no New part form' })
    const f = await form()
    expect(f.placeholder).toBe('Part name')
    expect(f.inside).toBe('Part Six: The Pursuit East')
  })

  it('creates it inside that Book', async function () {
    await browser.execute(() => {
      const input = document.querySelector<HTMLInputElement>('.workspace-leaf.mod-active .entity-form input[type="text"]')!
      input.value = 'The Last Chase'
      input.dispatchEvent(new Event('input'))
      ;[...document.querySelectorAll<HTMLButtonElement>('.workspace-leaf.mod-active .entity-form button')].find((b) => b.textContent === 'Create')!.click()
    })
    await browser.waitUntil(async () => (await groupFile('The Last Chase')) !== null, { timeoutMsg: 'the part was not saved' })
    expect(await groupFile('The Last Chase')).toContain('parent: part-six-the-pursuit-east')
  })

  it('the form follows its Inside choice: at the top level it is a Book', async function () {
    await click('+ Part')
    await browser.waitUntil(async () => (await form()).heading === 'New part', { timeoutMsg: 'no New part form' })
    await browser.execute(() => {
      const f = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .entity-form')!
      const select = [...f.querySelectorAll<HTMLElement>('.setting-item')].find((s) => s.querySelector('.setting-item-name')?.textContent === 'Inside')!.querySelector<HTMLSelectElement>('select')!
      select.value = ''
      select.dispatchEvent(new Event('change'))
    })
    await browser.waitUntil(async () => (await form()).heading === 'New book', { timeoutMsg: 'the heading did not follow' })
    expect((await form()).placeholder).toBe('Book name')
  })

  it('logs no Zyx Plot errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
