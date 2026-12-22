import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ensureBoardDirs, readBoard, writeBoard } from '@main/data/repository'
import { boardManuscriptLevel } from '@shared/manuscript'
import type { Board, Card, ColumnGroup, TimelineUnit } from '@shared/types'
import { MANUSCRIPT_ROW_ID } from '@shared/types'
import { buildBoardLayout } from '@renderer/components/board/grid-utils'
import { boardsOnProjectLevel, cardsHiddenByLevel, manuscriptLevelChoices } from '../../src/core/manuscriptLevelChange'

// #106: each board can have its own Manuscript level; without one it uses the project's.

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

describe('a board’s Manuscript level', () => {
  it('is its own when it has one, else the project’s', () => {
    expect(boardManuscriptLevel({ manuscriptLevel: 0 }, { manuscriptLevel: 1 })).toBe(0)
    expect(boardManuscriptLevel({}, { manuscriptLevel: 1 })).toBe(1)
    expect(boardManuscriptLevel({}, {})).toBeNull()
  })

  it('gives a board a row even when the project has none', () => {
    expect(boardManuscriptLevel({ manuscriptLevel: 1 }, {})).toBe(1)
  })

  it('takes a broken value as none, so the project’s counts', () => {
    expect(boardManuscriptLevel({ manuscriptLevel: -1 }, { manuscriptLevel: 1 })).toBe(1)
    expect(boardManuscriptLevel({ manuscriptLevel: 1.5 }, { manuscriptLevel: 0 })).toBe(0)
    expect(boardManuscriptLevel({ manuscriptLevel: 'off' as unknown as number }, { manuscriptLevel: 0 })).toBe(0)
  })
})

describe('the Manuscript level in board.json (#106)', () => {
  it('round-trips, is never written when not set, and drops a broken value', async () => {
    const root = mkdtempSync(join(tmpdir(), 'zyx-mslevel-')).replace(/\\/g, '/')
    try {
      await ensureBoardDirs(root, 'main')
      const file = join(root, 'boards', 'main', 'board.json')
      await writeBoard(root, board({ manuscriptLevel: 0 }))
      expect((await readBoard(root, 'main')).value.manuscriptLevel).toBe(0)

      await writeBoard(root, board())
      expect(readFileSync(file, 'utf8')).not.toContain('manuscriptLevel')
      expect((await readBoard(root, 'main')).value).not.toHaveProperty('manuscriptLevel')

      writeFileSync(file, JSON.stringify({ ...board(), manuscriptLevel: 'off' }))
      expect((await readBoard(root, 'main')).value).not.toHaveProperty('manuscriptLevel')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('leaves a board without one exactly as it was', async () => {
    const root = mkdtempSync(join(tmpdir(), 'zyx-mslevel-')).replace(/\\/g, '/')
    try {
      await ensureBoardDirs(root, 'main')
      const file = join(root, 'boards', 'main', 'board.json')
      // A board.json as Zyx Plot writes it: read once, saved back.
      await writeBoard(root, board({ hideManuscriptRow: true }))
      await writeBoard(root, (await readBoard(root, 'main')).value)
      const before = readFileSync(file, 'utf8')
      expect(before).not.toContain('manuscriptLevel')
      await writeBoard(root, (await readBoard(root, 'main')).value)
      expect(readFileSync(file, 'utf8')).toBe(before)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

// Part One › Chapter 1 › Scene 1, Scene 2.
const colGroups: ColumnGroup[] = [
  { id: 'part-1', type: 'colgroup', label: 'Part One', order: 1 },
  { id: 'ch-1', type: 'colgroup', label: 'Chapter 1', parent: 'part-1', order: 1 }
]
const timeline: TimelineUnit[] = [
  { id: 's1', label: 'Scene 1', order: 1, parent: 'ch-1' },
  { id: 's2', label: 'Scene 2', order: 2, parent: 'ch-1' }
]
const msCard = (id: string, node: string): Card => ({ id, noteUid: `n_${id}`, rowId: MANUSCRIPT_ROW_ID, colStart: 's1', colEnd: 's2', cell: { kind: 'node', id: node } })

describe('drawing a board at its own level', () => {
  it('shows the cells and cards of that level', () => {
    const b = board({ cards: [msCard('p', 'part-1'), msCard('c', 'ch-1')] })
    const at = (level: number) => {
      const l = buildBoardLayout(b, [], timeline, [], colGroups, level)
      return { cells: l.manuscript!.cells.map((c) => c.label), cards: l.fullCards.map((pc) => pc.card.id) }
    }
    expect(at(0)).toEqual({ cells: ['Part One'], cards: ['p'] })
    expect(at(1)).toEqual({ cells: ['Chapter 1'], cards: ['c'] })
  })
})

describe('warning before a level change hides cards', () => {
  const data = (extra: Partial<Board>) => ({ board: board({ cards: [msCard('c', 'ch-1')], ...extra }), colGroups, timeline })

  it('counts, for the project’s level, only the boards that follow it', () => {
    const boards = [data({}), data({ id: 'own', manuscriptLevel: 1 })]
    expect(boardsOnProjectLevel(boards).map((b) => b.board.id)).toEqual(['main'])
    expect(cardsHiddenByLevel(boardsOnProjectLevel(boards), 1, 0)).toBe(1)
  })

  it('counts, for one board, its own cards', () => {
    expect(cardsHiddenByLevel([data({ manuscriptLevel: 1 })], 1, 0)).toBe(1)
    expect(cardsHiddenByLevel([data({})], 0, 1)).toBe(0)
  })
})

describe('the level dropdown', () => {
  it('names each level, and keeps a saved level the project no longer has', () => {
    expect(manuscriptLevelChoices(['Part', 'Chapter'], 0)).toEqual([
      { value: '0', label: 'Part' },
      { value: '1', label: 'Chapter' }
    ])
    expect(manuscriptLevelChoices(['Chapter'], 2).at(-1)).toEqual({ value: '2', label: 'Level 3' })
  })
})
