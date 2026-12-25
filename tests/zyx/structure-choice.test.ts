import { describe, expect, it } from 'vitest'
import type { Board, Project } from '@shared/types'
import { shownStructure } from '@shared/structure'
import { applyMeta, readMeta } from '@shared/project'
import {
  defaultStructureOf,
  renamedBeat,
  structureChoiceLabel,
  structureChoices,
  withBeat,
  withStructureChosen,
  withStructureReset
} from '../../src/core/structures'

// #143: choosing a structure per board, switching without losing changes, Reset, and the project default.

const cols = Array.from({ length: 10 }, (_, i) => `ch-${i + 1}`)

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

const catalystLabel = (b: Board) => shownStructure(b)!.beats.find((x) => x.id === 'catalyst')?.label

describe('choosing a structure', () => {
  it('spreads a structure used for the first time over the columns', () => {
    const b = withStructureChosen(board(), 'save-the-cat', cols)
    expect(b.structure).toBe('save-the-cat')
    expect(shownStructure(b)!.beats.find((x) => x.id === 'catalyst')).toMatchObject({ colStart: 'ch-2', colEnd: 'ch-2' })
  })

  it('Save the Cat → Hero’s Journey → Save the Cat gives back Save the Cat as it was left', () => {
    let b = withStructureChosen(board(), 'save-the-cat', cols)
    b = withBeat(b, 'catalyst', (x) => renamedBeat(x, 'Inciting incident'))
    b = withStructureChosen(b, 'heros-journey', cols)
    expect(b.structure).toBe('heros-journey')
    expect(b.structures!.map((s) => s.id)).toEqual(['save-the-cat', 'heros-journey'])
    b = withStructureChosen(b, 'save-the-cat', cols)
    expect(catalystLabel(b)).toBe('Inciting incident')
    expect(b.structures).toHaveLength(2)
  })

  it('None hides the rows and keeps every saved structure', () => {
    const cat = withBeat(withStructureChosen(board(), 'save-the-cat', cols), 'catalyst', (x) => renamedBeat(x, 'Mine'))
    const none = withStructureChosen(cat, null, cols)
    expect(none).not.toHaveProperty('structure')
    expect(none.structures).toEqual(cat.structures)
    expect(catalystLabel(withStructureChosen(none, 'save-the-cat', cols))).toBe('Mine')
  })

  it('leaves a board alone for an id that is neither saved nor built in', () => {
    const b = board()
    expect(withStructureChosen(b, 'nope', cols)).toBe(b)
  })

  it('a board with no columns gets the beats unplaced', () => {
    const b = withStructureChosen(board(), 'heros-journey', [])
    expect(shownStructure(b)!.beats.every((x) => x.colStart === undefined)).toBe(true)
  })
})

describe('Reset', () => {
  const edited = () => {
    let b = withStructureChosen(board(), 'save-the-cat', cols)
    b = withBeat(b, 'catalyst', (x) => renamedBeat(x, 'Mine'))
    b = withStructureChosen(b, 'heros-journey', cols)
    return withBeat(b, 'ordeal', (x) => renamedBeat(x, 'Big test'))
  }

  it('spreads the shown structure afresh and keeps the others', () => {
    const b = withStructureReset(edited(), 'heros-journey', cols)
    expect(shownStructure(b)!.beats.find((x) => x.id === 'ordeal')!.label).toBe('The Ordeal')
    expect(b.structures!.find((s) => s.id === 'save-the-cat')!.beats.find((x) => x.id === 'catalyst')!.label).toBe('Mine')
  })

  it('forgets one that isn’t shown, so it is spread afresh when next chosen', () => {
    const b = withStructureReset(edited(), 'save-the-cat', cols)
    expect(b.structures!.map((s) => s.id)).toEqual(['heros-journey'])
    expect(catalystLabel(withStructureChosen(b, 'save-the-cat', cols))).toBe('Catalyst')
  })

  it('drops the key when nothing is left, and leaves unknown ids alone', () => {
    const only = withStructureChosen(withStructureChosen(board(), 'save-the-cat', cols), null, cols)
    expect(withStructureReset(only, 'save-the-cat', cols)).not.toHaveProperty('structures')
    const hand = board({ structure: 'mine', structures: [{ id: 'mine', name: 'Mine', acts: [], beats: [] }] })
    expect(withStructureReset(hand, 'mine', cols)).toBe(hand)
  })
})

describe('the Structure dropdown', () => {
  it('offers None and the built-in structures, marking the ones the board has used', () => {
    const b = withStructureChosen(board(), 'save-the-cat', cols)
    expect(structureChoices(b).map((c) => [c.value, structureChoiceLabel(c)])).toEqual([
      ['', 'None'],
      ['heros-journey', "Hero's Journey (12 stages)"],
      ['save-the-cat', 'Save the Cat (15 beats) · your changes kept']
    ])
    expect(structureChoices(null).every((c) => !c.saved)).toBe(true)
  })

  it('keeps a structure written by hand selectable', () => {
    const hand = board({ structures: [{ id: 'mine', name: 'My acts', acts: [], beats: [] }] })
    expect(structureChoices(hand).at(-1)).toEqual({ value: 'mine', label: 'My acts', saved: true })
  })
})

describe('the project’s default structure', () => {
  const project = (extra: Partial<Project> = {}): Project => ({
    schemaVersion: 5,
    name: 'P',
    timelineLabel: 'Chapter',
    boards: ['main'],
    created: '',
    lastOpened: '',
    families: {},
    ...extra
  })

  it('preselects a known structure only', () => {
    expect(defaultStructureOf(project({ defaultStructure: 'save-the-cat' }))).toBe('save-the-cat')
    expect(defaultStructureOf(project({ defaultStructure: 'nope' }))).toBeNull()
    expect(defaultStructureOf(project())).toBeNull()
    expect(defaultStructureOf(null)).toBeNull()
  })

  it('is edited in project settings, and None is the absent key', () => {
    const p = project({ defaultStructure: 'heros-journey' })
    expect(readMeta(p).defaultStructure).toBe('heros-journey')
    expect(applyMeta(p, { ...readMeta(p), defaultStructure: 'save-the-cat' }).defaultStructure).toBe('save-the-cat')
    const none = applyMeta(p, { ...readMeta(p), defaultStructure: null })
    expect(JSON.parse(JSON.stringify(none))).not.toHaveProperty('defaultStructure')
    // A project that never set one round-trips without the key.
    expect(JSON.parse(JSON.stringify(applyMeta(project(), readMeta(project()))))).not.toHaveProperty('defaultStructure')
  })
})
