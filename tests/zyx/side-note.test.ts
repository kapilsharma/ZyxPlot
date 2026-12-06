import { describe, it, expect } from 'vitest'
import { TFile, type App, type WorkspaceLeaf } from 'obsidian'
import { NoteOpener } from '../../src/plugin/notes'

/**
 * Issue #6: leaving the board (its tab switched to Characters, or closed)
 * closes the note it opened to the side, so the next view gets the whole width.
 * Obsidian's workspace is a stand-in that tracks which tabs are open.
 */

interface FakeLeaf {
  name: string
  detached: boolean
  detach(): void
  openFile(): Promise<void>
}

function workspace() {
  const leaves: FakeLeaf[] = []
  const leaf = (name: string): FakeLeaf => {
    const l: FakeLeaf = {
      name,
      detached: false,
      detach: () => {
        l.detached = true
        leaves.splice(leaves.indexOf(l), 1)
      },
      openFile: async () => {}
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
