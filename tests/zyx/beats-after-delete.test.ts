import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { promises as fs } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { replyReader } from '../storyline/replies'
import type { ProjectSnapshot } from '@shared/ipc'
import { beatAfterDelete, shownStructure, structuresAfterDelete, type BoardStructure, type StructureBeat } from '@shared/structure'

// #144: beats stay on the board when the chapters under them are deleted.

const order = ['ch-1', 'ch-2', 'ch-3', 'ch-4', 'ch-5']
const gone = (...ids: string[]) => new Set(ids)
const beat = (extra: Partial<StructureBeat> = {}): StructureBeat => ({ id: 'b', label: 'B', colStart: 'ch-2', colEnd: 'ch-4', ...extra })

describe('a beat when chapters are deleted', () => {
  it('a middle chapter: nothing to change, the span shrinks by itself', () => {
    const b = beat({ startAt: 30 })
    expect(beatAfterDelete(b, gone('ch-3'), order)).toBe(b)
  })

  it('a chapter outside it: nothing to change', () => {
    const b = beat()
    expect(beatAfterDelete(b, gone('ch-1', 'ch-5'), order)).toBe(b)
  })

  it('its first chapter: the start moves to the next one and loses its inset; the end keeps its own', () => {
    expect(beatAfterDelete(beat({ startAt: 30, endAt: 60 }), gone('ch-2'), order)).toEqual(beat({ colStart: 'ch-3', endAt: 60 }))
  })

  it('its last chapter: the end moves to the one before', () => {
    expect(beatAfterDelete(beat({ startAt: 30, endAt: 60 }), gone('ch-4'), order)).toEqual(beat({ colEnd: 'ch-3', startAt: 30 }))
  })

  it('both ends: what is left of the span', () => {
    expect(beatAfterDelete(beat(), gone('ch-2', 'ch-4'), order)).toEqual(beat({ colStart: 'ch-3', colEnd: 'ch-3' }))
  })

  it('its only chapter: the next chapter, whole', () => {
    expect(beatAfterDelete(beat({ colStart: 'ch-2', colEnd: 'ch-2', startAt: 20, endAt: 50 }), gone('ch-2'), order)).toEqual(beat({ colStart: 'ch-3', colEnd: 'ch-3' }))
  })

  it('every chapter it covered: the next one after it', () => {
    expect(beatAfterDelete(beat(), gone('ch-2', 'ch-3', 'ch-4'), order)).toEqual(beat({ colStart: 'ch-5', colEnd: 'ch-5' }))
  })

  it('at the end of the book: the one before it', () => {
    expect(beatAfterDelete(beat({ colStart: 'ch-5', colEnd: 'ch-5' }), gone('ch-5'), order)).toEqual(beat({ colStart: 'ch-4', colEnd: 'ch-4' }))
    expect(beatAfterDelete(beat({ colStart: 'ch-4', colEnd: 'ch-5' }), gone('ch-4', 'ch-5'), order)).toEqual(beat({ colStart: 'ch-3', colEnd: 'ch-3' }))
  })

  it('no chapters left: unplaced, keeping its name and hint', () => {
    expect(beatAfterDelete(beat({ hint: 'h', act: 'a' }), gone(...order), order)).toEqual({ id: 'b', label: 'B', hint: 'h', act: 'a' })
  })

  it('a span written the wrong way round is read the right way, without insets', () => {
    expect(beatAfterDelete(beat({ colStart: 'ch-4', colEnd: 'ch-2', startAt: 40 }), gone('ch-4'), order)).toEqual(beat({ colStart: 'ch-2', colEnd: 'ch-3' }))
  })

  it('leaves an unplaced beat, or one on a column it can’t find, as it is', () => {
    const off: StructureBeat = { id: 'b', label: 'B' }
    expect(beatAfterDelete(off, gone('ch-2'), order)).toBe(off)
    const lost = beat({ colStart: 'elsewhere' })
    expect(beatAfterDelete(lost, gone('ch-4'), order)).toBe(lost)
  })
})

describe('every saved structure', () => {
  const s = (id: string, beats: StructureBeat[]): BoardStructure => ({ id, name: id, acts: [], beats })

  it('updates the shown one and the saved ones alike', () => {
    const next = structuresAfterDelete([s('a', [beat()]), s('b', [beat({ colStart: 'ch-4' })])], gone('ch-4'), order)!
    expect(next.map((x) => [x.beats[0].colStart, x.beats[0].colEnd])).toEqual([
      ['ch-2', 'ch-3'],
      ['ch-5', 'ch-5']
    ])
  })

  it('gives back the same objects when nothing moved', () => {
    const list = [s('a', [beat()])]
    expect(structuresAfterDelete(list, gone('ch-3'), order)).toBe(list)
    expect(structuresAfterDelete(undefined, gone('ch-3'), order)).toBeUndefined()
  })
})

// ── Through the real delete handlers, on disk ────────────────────────────────

const { handlers } = vi.hoisted(() => ({ handlers: new Map<string, (...a: unknown[]) => unknown>() }))

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => handlers.set(ch, fn) },
  app: { getPath: () => require('os').tmpdir() },
  dialog: { showOpenDialog: vi.fn() },
  BrowserWindow: class {
    isDestroyed(): boolean {
      return false
    }
    webContents = { send: (): void => {} }
  }
}))

import { registerIpc } from '@main/ipc'
import { createProject } from '@main/projectService'
import { readBoard, writeBoard } from '@main/data/repository'

let root: string
const asSnapshot = replyReader()
const invoke = <T = ProjectSnapshot>(channel: string, ...args: unknown[]): Promise<T> => {
  const fn = handlers.get(channel)
  if (!fn) throw new Error(`no handler registered for ${channel}`)
  return Promise.resolve(fn({}, ...args) as T).then(asSnapshot)
}

beforeEach(async () => {
  root = (await fs.mkdtemp(join(tmpdir(), 'zyx-beats-delete-'))).replace(/\\/g, '/')
  await createProject(root)
  handlers.clear()
  registerIpc({} as never)
})
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

describe('deleting columns on a board with a structure', () => {
  /** Part One › c1, c2; then c3, c4. With a shown and a saved structure on c2. */
  async function setUp(): Promise<void> {
    await invoke('colgroup:save', root, 'main', { id: '', type: 'colgroup', label: 'Part One', order: 0 })
    for (const [label, parent] of [['c1', 'part-one'], ['c2', 'part-one'], ['c3'], ['c4']] as const) {
      await invoke('timeline:save', root, 'main', { id: '', label, order: 0, ...(parent ? { parent } : {}) })
    }
    const { value: board } = await readBoard(root, 'main')
    const one = (id: string, b: Partial<StructureBeat>): BoardStructure => ({ id, name: id, acts: [], beats: [{ id: 'x', label: 'X', ...b }] })
    await writeBoard(root, {
      ...board,
      cards: [{ id: 'card', noteUid: 'n_1', rowId: 'someone', colStart: 'c2', colEnd: 'c3' }],
      structure: 'shown',
      structures: [one('shown', { colStart: 'c2', colEnd: 'c3', startAt: 50 }), one('saved', { colStart: 'c2', colEnd: 'c2' })]
    })
  }
  const beats = async () => (await readBoard(root, 'main')).value.structures!.map((s) => s.beats[0])

  it('moves a beat’s first chapter inward, in the shown and the saved structure, while the card goes', async () => {
    await setUp()
    await invoke('timeline:delete', root, 'main', 'c2')
    const after = (await readBoard(root, 'main')).value
    expect(after.cards).toEqual([])
    expect(after.structure).toBe('shown')
    expect(await beats()).toEqual([
      { id: 'x', label: 'X', colStart: 'c3', colEnd: 'c3' },
      { id: 'x', label: 'X', colStart: 'c3', colEnd: 'c3' }
    ])
  })

  it('handles a deleted column group as its chapters', async () => {
    await setUp()
    await invoke('colgroup:delete', root, 'main', 'part-one')
    expect(await beats()).toEqual([
      { id: 'x', label: 'X', colStart: 'c3', colEnd: 'c3' },
      { id: 'x', label: 'X', colStart: 'c3', colEnd: 'c3' }
    ])
  })

  it('leaves a board without a structure exactly as before', async () => {
    await invoke('timeline:save', root, 'main', { id: '', label: 'c1', order: 0 })
    const before = (await readBoard(root, 'main')).value
    await invoke('timeline:delete', root, 'main', 'c1')
    const after = (await readBoard(root, 'main')).value
    expect(after).not.toHaveProperty('structures')
    expect(shownStructure(after)).toBeNull()
    expect({ ...after, colOrder: before.colOrder.filter((c) => c !== 'c1') }).toEqual({ ...before, colOrder: after.colOrder })
  })
})
