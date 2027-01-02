import { browser, expect } from '@wdio/globals'
import { PROJECT, clickButton, contextMenu, freshStart, openBoard, readVaultFile, zyxErrors } from '../helpers'

const NOTES = `${PROJECT}/boards/dracula/notes`

/** A card as the board holds it, found by its note's title; null when the board has none. */
async function storedCard(title: string): Promise<{ id: string; rowId: string; colStart: string; colEnd: string } | null> {
  return browser.executeObsidian(({ plugins }, t) => {
    const data = plugins.zyxPlot.store?.board(null)
    const note = data?.notes.find((n) => n.title === t)
    const card = note && data!.board.cards.find((c) => c.noteUid === note.uid)
    return card ? { id: card.id, rowId: card.rowId, colStart: card.colStart, colEnd: card.colEnd } : null
  }, title)
}

/** Whether the board.json on disk still has a card with this id. */
const cardInFile = async (id: string): Promise<boolean> => (await readVaultFile(`${PROJECT}/boards/dracula/board.json`))!.includes(`"${id}"`)

const dialogClosed = (): Promise<unknown> => browser.$('.modal-container').waitForExist({ reverse: true })

/** Deleting and moving cards on the normal (not swapped) board (#118). */
describe('Editing cards', function () {
  before(async function () {
    await freshStart()
    await openBoard()
  })

  // ── Delete card (#97) ──

  it('Cancel deletes nothing', async function () {
    const card = (await storedCard('Leaves the West behind'))!
    await contextMenu('.board-card', 'Leaves the West behind', 'Delete card')
    await browser.$('.modal-container').waitForDisplayed()
    expect(await browser.$('.modal-container').getText()).toContain('“Leaves the West behind” stays in the project folder')
    await clickButton('Cancel')
    await dialogClosed()
    expect(await storedCard('Leaves the West behind')).not.toBeNull()
    expect(await cardInFile(card.id)).toBe(true)
  })

  it('Delete card takes the card off the board and keeps its note', async function () {
    const card = (await storedCard('Climbs down the castle wall'))!
    await contextMenu('.board-card', 'Climbs down the castle wall', 'Delete card')
    await clickButton('Delete card')
    await dialogClosed()
    await browser.waitUntil(async () => !(await cardInFile(card.id)), { timeoutMsg: 'the card is still in board.json' })
    expect(await readVaultFile(`${NOTES}/climbs-down-the-castle-wall.md`)).toContain('title: Climbs down the castle wall')
    expect(await storedCard('Climbs down the castle wall')).toBeNull()
  })

  it('Delete card and note sends the note to the trash too', async function () {
    const card = (await storedCard('A guest with no servants to serve him'))!
    await contextMenu('.board-card', 'A guest with no servants to serve him', 'Delete card')
    await clickButton('Delete card and note')
    await dialogClosed()
    await browser.waitUntil(async () => (await readVaultFile(`${NOTES}/a-guest-with-no-servants-to-serve-him.md`)) === null, { timeoutMsg: 'the note is still there' })
    expect(await cardInFile(card.id)).toBe(false)
    // In the trash, not gone for good.
    const trashed = await browser.executeObsidian(async ({ app }) => {
      const local = (await app.vault.adapter.exists('.trash')) ? (await app.vault.adapter.list('.trash')).files : []
      return local.some((f) => f.endsWith('a-guest-with-no-servants-to-serve-him.md')) || (app.vault as unknown as { getConfig(key: string): unknown }).getConfig('trashOption') !== 'local'
    })
    expect(trashed).toBe(true)
  })

  // ── Moving and stretching a card on the normal board ──

  it('moves a card by dropping it on another character’s cell', async function () {
    const before = (await storedCard('A prisoner in the castle'))!
    expect(before.rowId).toBe('jonathan-harker')
    const dropped = await browser.execute((cardId) => {
      const cell = document.querySelector<HTMLElement>('.workspace-leaf.mod-active .cell[data-row="mina-harker"][data-col="ch02-enter-freely"]')
      if (!cell) return false
      const dt = new DataTransfer()
      dt.setData('text/plain', cardId)
      cell.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
      cell.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
      return true
    }, before.id)
    expect(dropped).toBe(true)
    await browser.waitUntil(async () => (await storedCard('A prisoner in the castle'))?.rowId === 'mina-harker', { timeoutMsg: 'the card did not move' })
    const after = (await storedCard('A prisoner in the castle'))!
    expect(after).toMatchObject({ id: before.id, colStart: 'ch02-enter-freely', colEnd: 'ch02-enter-freely' })
    // Saved, not only drawn.
    const saved = JSON.parse((await readVaultFile(`${PROJECT}/boards/dracula/board.json`))!) as { cards: { id: string; rowId: string; colStart: string }[] }
    expect(saved.cards.find((c) => c.id === before.id)).toMatchObject({ rowId: 'mina-harker', colStart: 'ch02-enter-freely' })
  })

  it('stretches a card over more chapters by dragging its right edge', async function () {
    const before = (await storedCard('Leaves the West behind'))!
    expect(before.colEnd).toBe(before.colStart)
    await browser.execute(() => {
      const leaf = document.querySelector('.workspace-leaf.mod-active')!
      const card = [...leaf.querySelectorAll<HTMLElement>('.board-card')].find((c) => c.innerText.includes('Leaves the West behind'))!
      const handle = card.querySelector<HTMLElement>('.resize-handle.right')!
      const r = handle.getBoundingClientRect()
      // Two chapter columns further right.
      const col = leaf.querySelector<HTMLElement>('.cell[data-col="ch02-enter-freely"]')!.getBoundingClientRect().width
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }))
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: x + col * 2, clientY: y }))
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: x + col * 2, clientY: y }))
    })
    await browser.waitUntil(async () => (await storedCard('Leaves the West behind'))!.colEnd !== before.colEnd, { timeoutMsg: 'the span did not change' })
    const after = (await storedCard('Leaves the West behind'))!
    expect(after).toMatchObject({ rowId: before.rowId, colStart: 'ch01-the-borgo-pass', colEnd: 'ch03-the-castle-closes' })
  })

  it('does not stretch a card when a touch on its edge turns into a scroll (#204)', async function () {
    const before = await storedCard('Leaves the West behind')
    /** Press the edge and move, then end as `how` says; then tap somewhere else. */
    const press = (how: 'pointercancel' | 'nothing'): Promise<boolean> =>
      browser.execute((end) => {
        const leaf = document.querySelector('.workspace-leaf.mod-active')!
        const card = [...leaf.querySelectorAll<HTMLElement>('.board-card')].find((c) => c.innerText.includes('Leaves the West behind'))!
        const r = card.querySelector<HTMLElement>('.resize-handle.right')!.getBoundingClientRect()
        const at = (x: number, id: number): PointerEventInit => ({ bubbles: true, pointerType: 'touch', pointerId: id, clientX: x, clientY: r.top + 5 })
        card.querySelector('.resize-handle.right')!.dispatchEvent(new PointerEvent('pointerdown', at(r.left + 3, 7)))
        window.dispatchEvent(new PointerEvent('pointermove', at(r.left - 300, 7)))
        if (end === 'pointercancel') window.dispatchEvent(new PointerEvent('pointercancel', at(r.left - 300, 7)))
        document.body.dispatchEvent(new PointerEvent('pointerdown', at(5, 8)))
        window.dispatchEvent(new PointerEvent('pointermove', at(5, 8)))
        document.body.dispatchEvent(new PointerEvent('pointerup', at(5, 8)))
        return true
      }, how)
    for (const how of ['pointercancel', 'nothing'] as const) {
      await press(how)
      await browser.pause(400)
      expect(await storedCard('Leaves the West behind')).toEqual(before)
    }
  })

  it('logs no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
