import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ensureBoardDirs, readBoard, readProject, writeBoard, writeProject } from '@main/data/repository'
import type { Board, Project } from '@shared/types'
import { actSpans, beatRange, shownStructure, withStructures, type BoardStructure } from '@shared/structure'
import {
  STRUCTURE_TEMPLATES,
  columnsFor,
  respreadStructure,
  spreadBeats,
  structureFromTemplate,
  structureTemplate
} from '../../src/core/structures'

// #140: story structures in board.json, the built-in ones, and spreading beats.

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
  members: [],
  views: [],
  ...extra
})

const cols = (n: number): string[] => Array.from({ length: n }, (_, i) => `ch-${i + 1}`)
const positionsOf = (ids: string[]): Map<string, number> => new Map(ids.map((id, i) => [id, i]))

const tmpRoot = (): string => mkdtempSync(join(tmpdir(), 'zyx-structure-')).replace(/\\/g, '/')

const cat = (): BoardStructure => structureFromTemplate(structureTemplate('save-the-cat')!, cols(10))

describe('the built-in structures', () => {
  it('are Hero’s Journey (12 stages, 3 acts) and Save the Cat (15 beats, 4 acts)', () => {
    expect(STRUCTURE_TEMPLATES.map((t) => [t.id, t.acts.length, t.beats.length])).toEqual([
      ['heros-journey', 3, 12],
      ['save-the-cat', 4, 15]
    ])
  })

  it('give every beat an act of their own, a hint, a unique id and a share inside the book', () => {
    for (const t of STRUCTURE_TEMPLATES) {
      const acts = new Set(t.acts.map((a) => a.id))
      expect(new Set(t.beats.map((b) => b.id)).size).toBe(t.beats.length)
      for (const b of t.beats) {
        expect(acts.has(b.act)).toBe(true)
        expect(b.hint.length).toBeGreaterThan(10)
        expect(b.at[0]).toBeGreaterThanOrEqual(0)
        expect(b.at[1]).toBeLessThanOrEqual(100)
        expect(b.at[1]).toBeGreaterThanOrEqual(b.at[0])
      }
    }
  })

  it('cover the book from start to end', () => {
    for (const t of STRUCTURE_TEMPLATES) {
      expect(Math.min(...t.beats.map((b) => b.at[0]))).toBe(0)
      expect(Math.max(...t.beats.map((b) => b.at[1]))).toBe(100)
    }
  })
})

describe('spreading beats over columns', () => {
  it('puts a share of the book on whole columns', () => {
    expect(columnsFor([0, 1], 10)).toEqual([0, 0])
    expect(columnsFor([10, 10], 10)).toEqual([1, 1]) // a moment: the column it falls in
    expect(columnsFor([20, 50], 10)).toEqual([2, 4])
    expect(columnsFor([99, 100], 10)).toEqual([9, 9])
    expect(columnsFor([50, 50], 3)).toEqual([1, 1])
    expect(columnsFor([100, 100], 4)).toEqual([3, 3]) // the very end stays on the board
  })

  it('places Save the Cat by its usual positions', () => {
    const at = Object.fromEntries(spreadBeats(structureTemplate('save-the-cat')!, cols(10)).map((b) => [b.id, [b.colStart, b.colEnd]]))
    expect(at['opening-image']).toEqual(['ch-1', 'ch-1'])
    expect(at['catalyst']).toEqual(['ch-2', 'ch-2'])
    expect(at['fun-and-games']).toEqual(['ch-3', 'ch-5'])
    expect(at['midpoint']).toEqual(['ch-6', 'ch-6'])
    expect(at['final-image']).toEqual(['ch-10', 'ch-10'])
  })

  it('works with fewer columns than beats', () => {
    const beats = spreadBeats(structureTemplate('heros-journey')!, cols(2))
    expect(beats.every((b) => b.colStart && b.colEnd)).toBe(true)
    expect(beats[0].colStart).toBe('ch-1')
    expect(beats.at(-1)!.colEnd).toBe('ch-2')
  })

  it('leaves every beat unplaced on a board with no columns', () => {
    const beats = spreadBeats(structureTemplate('save-the-cat')!, [])
    expect(beats).toHaveLength(15)
    expect(beats.some((b) => 'colStart' in b || 'colEnd' in b)).toBe(false)
    expect(beats[0]).toMatchObject({ label: 'Opening Image', act: 'act-1' })
    expect(beats[0].hint).toBeTruthy()
  })

  it('Spread beats again keeps the author’s labels and hints, and clears hand-made insets', () => {
    const s = cat()
    s.beats[3] = { ...s.beats[3], label: 'Inciting incident', hint: 'mine', colStart: 'ch-7', colEnd: 'ch-8', startAt: 30, endAt: 60 }
    const again = respreadStructure(s, cols(20))
    expect(again.beats[3]).toEqual({ id: 'catalyst', label: 'Inciting incident', act: 'act-1', hint: 'mine', colStart: 'ch-3', colEnd: 'ch-3' })
  })
})

describe('a beat’s range and the acts drawn from beats', () => {
  const pos = positionsOf(cols(10))

  it('measures a beat in column units, with insets', () => {
    expect(beatRange({ id: 'b', label: 'B', colStart: 'ch-3', colEnd: 'ch-5' }, pos)).toEqual({ from: 2, to: 5 })
    expect(beatRange({ id: 'b', label: 'B', colStart: 'ch-3', colEnd: 'ch-5', startAt: 50, endAt: 20 }, pos)).toEqual({ from: 2.5, to: 4.2 })
  })

  it('reads a span either way round, and a same-column bar with no width as the whole column', () => {
    expect(beatRange({ id: 'b', label: 'B', colStart: 'ch-5', colEnd: 'ch-3', startAt: 50 }, pos)).toEqual({ from: 2, to: 5 })
    expect(beatRange({ id: 'b', label: 'B', colStart: 'ch-3', colEnd: 'ch-3', startAt: 60, endAt: 40 }, pos)).toEqual({ from: 2, to: 3 })
  })

  it('has no range when unplaced or on a column that is gone', () => {
    expect(beatRange({ id: 'b', label: 'B' }, pos)).toBeNull()
    expect(beatRange({ id: 'b', label: 'B', colStart: 'gone', colEnd: 'ch-2' }, pos)).toBeNull()
  })

  it('draws each act from its first placed beat to its last, in act order', () => {
    const spans = actSpans(cat(), pos).map((s) => [s.act.id, s.range.from, s.range.to])
    expect(spans).toEqual([
      ['act-1', 0, 2],
      ['act-2a', 2, 6],
      ['act-2b', 5, 8],
      ['act-3', 8, 10]
    ])
  })

  it('leaves out an act with no beat on the board', () => {
    const s = cat()
    s.beats = s.beats.map((b) => (b.act === 'act-3' ? { id: b.id, label: b.label, act: b.act } : b))
    expect(actSpans(s, pos).map((x) => x.act.id)).toEqual(['act-1', 'act-2a', 'act-2b'])
  })
})

describe('reading structures leniently', () => {
  it('keeps a good structure as it is', () => {
    const s = cat()
    expect(withStructures({ structure: 'save-the-cat', structures: [s] })).toEqual({ structure: 'save-the-cat', structures: [s] })
  })

  it('drops broken entries, duplicates and an unknown act; keeps a beat with a missing label', () => {
    const got = withStructures({
      structure: 'x',
      structures: [
        'nonsense',
        { name: 'no id' },
        {
          id: 'x',
          acts: [{ id: 'a1', label: 'One' }, { id: 'a1', label: 'Again' }, { label: 'no id' }],
          beats: [
            { id: 'b1', label: 'B1', act: 'a1' },
            { id: 'b1', label: 'twice' },
            { id: 'b2', act: 'nope', hint: '' },
            { label: 'no id' }
          ]
        },
        { id: 'x', name: 'second x' }
      ]
    })
    expect(got).toEqual({
      structure: 'x',
      structures: [
        {
          id: 'x',
          name: 'x',
          acts: [{ id: 'a1', label: 'One' }],
          beats: [
            { id: 'b1', label: 'B1', act: 'a1' },
            { id: 'b2', label: 'b2' }
          ]
        }
      ]
    })
  })

  it('keeps placement only when whole, and insets only when they mean something', () => {
    const one = (beat: Record<string, unknown>) => withStructures({ structures: [{ id: 's', beats: [{ id: 'b', label: 'B', ...beat }] }] }).structures![0].beats[0]
    expect(one({ colStart: 'ch-1' })).toEqual({ id: 'b', label: 'B' })
    expect(one({ colStart: 'ch-1', colEnd: 'ch-2', startAt: '40%', endAt: 70 })).toEqual({ id: 'b', label: 'B', colStart: 'ch-1', colEnd: 'ch-2', startAt: 40, endAt: 70 })
    expect(one({ colStart: 'ch-1', colEnd: 'ch-2', startAt: 0, endAt: 100 })).toEqual({ id: 'b', label: 'B', colStart: 'ch-1', colEnd: 'ch-2' })
    expect(one({ colStart: 'ch-1', colEnd: 'ch-2', startAt: 'soon' })).toEqual({ id: 'b', label: 'B', colStart: 'ch-1', colEnd: 'ch-2' })
  })

  it('reads a shown id with no saved structure as None, and keeps the saved ones', () => {
    const s = cat()
    expect(withStructures({ structure: 'heros-journey', structures: [s] })).toEqual({ structures: [s] })
    expect(withStructures({ structure: 'save-the-cat' })).toEqual({})
    expect(withStructures({ structure: 3, structures: 'all' })).toEqual({})
  })

  it('finds the shown structure', () => {
    const s = cat()
    expect(shownStructure({ structure: 'save-the-cat', structures: [s] })).toBe(s)
    expect(shownStructure({ structures: [s] })).toBeNull()
    expect(shownStructure({})).toBeNull()
  })
})

describe('structures in board.json', () => {
  it('round-trip, with a saved structure that isn’t shown', async () => {
    const root = tmpRoot()
    try {
      await ensureBoardDirs(root, 'main')
      const hero = structureFromTemplate(structureTemplate('heros-journey')!, cols(4))
      await writeBoard(root, board({ structure: 'save-the-cat', structures: [cat(), hero] }))
      const got = (await readBoard(root, 'main')).value
      expect(got.structure).toBe('save-the-cat')
      expect(got.structures).toEqual([cat(), hero])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('a broken structure is ignored, not an error', async () => {
    const root = tmpRoot()
    try {
      await ensureBoardDirs(root, 'main')
      const file = join(root, 'boards', 'main', 'board.json')
      writeFileSync(file, JSON.stringify({ ...board(), structure: { id: 'x' }, structures: { nope: true } }))
      const got = (await readBoard(root, 'main')).value
      expect(got).not.toHaveProperty('structure')
      expect(got).not.toHaveProperty('structures')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('a board without a structure is written back exactly as before', async () => {
    const root = tmpRoot()
    try {
      await ensureBoardDirs(root, 'main')
      const file = join(root, 'boards', 'main', 'board.json')
      await writeBoard(root, board({ hideManuscriptRow: true, rowGroups: { a: 'Family' } }))
      await writeBoard(root, (await readBoard(root, 'main')).value)
      const before = readFileSync(file, 'utf8')
      expect(before).not.toContain('structure')
      await writeBoard(root, (await readBoard(root, 'main')).value)
      expect(readFileSync(file, 'utf8')).toBe(before)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('the project’s default structure', () => {
  const project = (extra: Partial<Project> = {}): Project => ({
    schemaVersion: 5,
    name: 'P',
    timelineLabel: 'Chapter',
    boards: ['main'],
    created: '2026-12-25',
    lastOpened: '2026-12-25',
    families: {},
    ...extra
  })

  it('round-trips, and is never written when not set', async () => {
    const root = tmpRoot()
    try {
      await writeProject(root, project({ defaultStructure: 'save-the-cat' }))
      expect((await readProject(root)).value.defaultStructure).toBe('save-the-cat')
      await writeProject(root, project())
      expect(readFileSync(join(root, 'project.json'), 'utf8')).not.toContain('defaultStructure')
      writeFileSync(join(root, 'project.json'), JSON.stringify({ ...project(), defaultStructure: 7 }))
      expect((await readProject(root)).value).not.toHaveProperty('defaultStructure')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
