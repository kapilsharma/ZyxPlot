import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureBoardDirs, readBoard, writeBoard } from '@main/data/repository'
import type { Board } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { BOARD_TAB_HINT, boardTabTitle } from '../../src/plugin/board/boardTab'
import { asBoardTabs, loadSettings, switchBoardTabs } from '../../src/plugin/settings'

describe('Board tabs setting (#155)', () => {
  it('is "full names, scroll" by default, and reads anything unknown as that', () => {
    expect(loadSettings(undefined).boardTabs).toBe('scroll')
    expect(loadSettings({ boardTabs: 'shrink' }).boardTabs).toBe('shrink')
    expect(loadSettings({ boardTabs: 'wrap' }).boardTabs).toBe('scroll')
    expect(asBoardTabs(undefined)).toBe('scroll')
  })

  it('the command switches between the two, saying which is on', () => {
    expect(switchBoardTabs('scroll')).toEqual({ next: 'shrink', notice: 'Board tabs now shrink to fit; long names are cut off.' })
    expect(switchBoardTabs('shrink')).toEqual({ next: 'scroll', notice: 'Board tabs now show full names and scroll.' })
  })
})

describe('boardTabTitle (#34)', () => {
  it('is only the hint when the board has no description', () => {
    expect(boardTabTitle({})).toBe(BOARD_TAB_HINT)
    expect(boardTabTitle({ description: '  ' })).toBe(BOARD_TAB_HINT)
  })

  it('puts the description under the hint, after a --- line', () => {
    expect(boardTabTitle({ description: ' Second draft ' })).toBe(`${BOARD_TAB_HINT}\n---\nSecond draft`)
  })

  it('keeps every line of a longer description, as plain text', () => {
    const description = 'Line one\nLine two\nLine three\n**Line four** stays as typed'
    expect(boardTabTitle({ description })).toBe(`${BOARD_TAB_HINT}\n---\n${description}`)
  })

  it('tells how to edit the name and description', () => {
    expect(BOARD_TAB_HINT).toMatch(/double-click or right-click to edit name and description/)
  })

  // #155: a tab shows its name on one line, cut off when long; the tooltip shows it whole.
  it('starts with the board’s full name', () => {
    expect(boardTabTitle({ name: ' Pace and tension ' })).toBe(`Pace and tension\n${BOARD_TAB_HINT}`)
    expect(boardTabTitle({ name: 'Book one', description: 'Second draft', progress: 40 })).toBe(
      `Book one\n${BOARD_TAB_HINT}\n---\nSecond draft\n40% complete`
    )
  })
})

describe('a board’s % complete (#63)', () => {
  it('shows in the tooltip, after the description', () => {
    expect(boardTabTitle({ progress: 40 })).toBe(`${BOARD_TAB_HINT}\n---\n40% complete`)
    expect(boardTabTitle({ description: 'Book one', progress: 0 })).toBe(`${BOARD_TAB_HINT}\n---\nBook one\n0% complete`)
  })
})

// ── On disk: board.json ───────────────────────────────────────────────────────


describe('a board’s % complete in board.json (#63)', () => {
  const board = (extra: Partial<Board> = {}): Board => ({
    id: 'main',
    name: 'Main',
    cards: [],
    hiddenRows: [],
    hiddenCols: [],
    presets: [],
    rowOrder: [],
    rowGroupOrder: [],
    colOrder: [],
    collapsedRowGroups: [],
    collapsedColGroups: [],
    zoom: 1,
    members: null,
    views: [],
    ...extra
  })

  it('round-trips, is never written when not tracked, and reads a hand-edited value', async () => {
    const root = mkdtempSync(join(tmpdir(), 'zyx-progress-')).replace(/\\/g, '/')
    try {
      await ensureBoardDirs(root, 'main')
      const file = join(root, 'boards', 'main', 'board.json')
      await writeBoard(root, board({ progress: 40 }))
      expect((await readBoard(root, 'main')).value.progress).toBe(40)

      await writeBoard(root, board())
      expect(readFileSync(file, 'utf8')).not.toContain('progress')
      expect((await readBoard(root, 'main')).value.progress).toBeUndefined()

      // Hand-edited: "35%" reads as 35; junk reads as not tracked.
      writeFileSync(file, JSON.stringify({ ...board(), progress: '35%' }))
      expect((await readBoard(root, 'main')).value.progress).toBe(35)
      writeFileSync(file, JSON.stringify({ ...board(), progress: 'soon' }))
      expect((await readBoard(root, 'main')).value.progress).toBeUndefined()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
