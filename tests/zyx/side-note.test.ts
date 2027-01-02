import { afterEach, beforeEach, describe, it, expect } from 'vitest'
import { Platform, TFile, type App, type WorkspaceLeaf } from 'obsidian'
import { NoteOpener } from '../../src/plugin/notes'

/**
 * Issue #6: leaving the board (its tab switched to Characters, or closed)
 * closes the note it opened to the side, so the next view gets the whole width.
 * Obsidian's workspace is a stand-in that tracks which tabs are open.
 */

interface FakeLeaf {
  name: string
  detached: boolean
  /** What the tab shows: a note ('markdown') until something else opens in it. */
  view: { type: string; getViewType(): string }
  detach(): void
  openFile(): Promise<void>
  getViewState(): { pinned?: boolean }
  pinned?: boolean
}

function workspace() {
  const leaves: FakeLeaf[] = []
  const leaf = (name: string): FakeLeaf => {
    const view = { type: name.startsWith('board') ? 'zyx-plot-board' : 'markdown', getViewType: () => view.type }
    const l: FakeLeaf = {
      name,
      detached: false,
      view,
      detach: () => {
        l.detached = true
        leaves.splice(leaves.indexOf(l), 1)
      },
      openFile: async () => {
        view.type = 'markdown'
      },
      getViewState: () => ({ pinned: l.pinned })
    }
    leaves.push(l)
    return l
  }
  let recent: FakeLeaf | null = null
  const app = {
    vault: { getAbstractFileByPath: () => new TFile() },
    workspace: {
      iterateAllLeaves: (fn: (l: FakeLeaf) => void) => [...leaves].forEach(fn),
      getMostRecentLeaf: () => recent,
      getLeaf: () => leaf('side'),
      setActiveLeaf: (l: FakeLeaf) => (recent = l)
    }
  }
  return { app: app as unknown as App, leaf, focus: (l: FakeLeaf) => (recent = l) }
}

const asLeaf = (l: FakeLeaf): WorkspaceLeaf => l as unknown as WorkspaceLeaf

describe('closing the side note when its board goes away (#6)', () => {
  it('closes the side note the board opened', async () => {
    const ws = workspace()
    const board = ws.leaf('board')
    ws.focus(board)
    const opener = new NoteOpener(ws.app, () => 'panel')
    await opener.openFile('P/boards/main/notes/a.md')
    const side = opener.openSideLeaf as unknown as FakeLeaf
    expect(side.name).toBe('side')

    expect(opener.closeSideFrom(asLeaf(board))).toBe(true)
    expect(side.detached).toBe(true)
    expect(opener.openSideLeaf).toBeNull()
  })

  it('leaves a side note opened from another board', async () => {
    const ws = workspace()
    const boardA = ws.leaf('board A')
    const boardB = ws.leaf('board B')
    ws.focus(boardA)
    const opener = new NoteOpener(ws.app, () => 'panel')
    await opener.openFile('P/boards/main/notes/a.md')

    expect(opener.closeSideFrom(asLeaf(boardB))).toBe(false)
    expect(opener.openSideLeaf).not.toBeNull()
  })

  it('does nothing when no side note is open, or the user already closed it', async () => {
    const ws = workspace()
    const board = ws.leaf('board')
    ws.focus(board)
    const opener = new NoteOpener(ws.app, () => 'panel')
    expect(opener.closeSideFrom(asLeaf(board))).toBe(false)

    await opener.openFile('P/boards/main/notes/a.md')
    ;(opener.openSideLeaf as unknown as FakeLeaf).detach()
    expect(opener.closeSideFrom(asLeaf(board))).toBe(false)
  })
})

// #157: another project's board opened in the side note's tab (its .zyxp
// clicked there): that tab is a board now, so notes no longer go into it.
describe('a side tab that now shows a board (#157)', () => {
  it('is no longer the side note: the next note opens a new side tab', async () => {
    const ws = workspace()
    const board = ws.leaf('board')
    ws.focus(board)
    const opener = new NoteOpener(ws.app, () => 'panel')
    await opener.openFile('P/boards/main/notes/a.md')
    const side = opener.openSideLeaf as unknown as FakeLeaf
    expect(opener.sideOf(asLeaf(side))).toEqual({ origin: board })

    side.view.type = 'zyx-plot-board'
    expect(opener.openSideLeaf).toBeNull()
    // Still known as the tab Zyx Plot opened, so a project opened in it can find the board it came from.
    expect(opener.sideOf(asLeaf(side))).toEqual({ origin: board })
    ws.focus(side)
    await opener.openFile('Q/boards/main/notes/b.md')
    expect(opener.openSideLeaf).not.toBe(side as unknown as WorkspaceLeaf)
    expect(opener.openSideLeaf).not.toBeNull()
  })
})

// #195: Back on a phone returns to the board only if the note took the board's tab.
describe('a note opened on a phone (#195)', () => {
  const platform = Platform as { isPhone: boolean }
  const was = platform.isPhone
  beforeEach(() => (platform.isPhone = true))
  afterEach(() => (platform.isPhone = was))

  it.each(['tab', 'panel'] as const)('opens in the board’s own tab (%s), which Escape then leaves alone', async (mode) => {
    const ws = workspace()
    const board = ws.leaf('board')
    ws.focus(board)
    const opener = new NoteOpener(ws.app, () => mode)
    await opener.openFile('P/boards/main/notes/a.md')
    expect(board.view.type).toBe('markdown')
    expect(opener.openSideLeaf).toBeNull()
    expect(opener.closeSide()).toBe(false)
    expect(board.detached).toBe(false)
  })

  it('leaves a pinned board where it is', async () => {
    const ws = workspace()
    const board = ws.leaf('board')
    board.pinned = true
    ws.focus(board)
    const opener = new NoteOpener(ws.app, () => 'tab')
    await opener.openFile('P/boards/main/notes/a.md')
    expect(board.view.type).toBe('zyx-plot-board')
    expect(opener.openSideLeaf).not.toBeNull()
  })
})
