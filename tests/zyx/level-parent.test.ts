import { describe, expect, it } from 'vitest'
import type { ColumnGroup, TimelineUnit } from '@shared/types'
import { buildColumnTree } from '@shared/columns'
import { parentForLevel } from '../../src/core/levelParent'

/**
 * #167: a new column group goes inside a group of the level above. Levels:
 * Range (0) › Culture (1) › Century (2) › Year (columns).
 */
const g = (id: string, order: number, parent?: string): ColumnGroup => ({ id, type: 'colgroup', label: id, order, ...(parent ? { parent } : {}) })
const u = (id: string, order: number, parent?: string): TimelineUnit => ({ id, type: 'timeline', label: id, order, ...(parent ? { parent } : {}) }) as TimelineUnit

const groups = [g('stone-age', 1), g('bronze-age', 2), g('harappa', 1, 'bronze-age'), g('egypt', 2, 'bronze-age'), g('c-30-bc', 1, 'egypt')]
const tree = buildColumnTree(groups, [u('3000-bc', 1, 'c-30-bc'), u('loose', 9)])

describe('parentForLevel (#167)', () => {
  it('puts the top level at the top', () => {
    expect(parentForLevel(tree, 0, null)).toBeNull()
  })

  it('with nothing selected, uses the last group of the level above', () => {
    expect(parentForLevel(tree, 1, null)).toBe('bronze-age')
    expect(parentForLevel(tree, 2, null)).toBe('egypt')
  })

  it('uses the group of the level above that holds the selection', () => {
    // A year selected: its Culture for a new Century, its Range for a new Culture.
    expect(parentForLevel(tree, 2, { kind: 'unit', id: '3000-bc' })).toBe('egypt')
    expect(parentForLevel(tree, 1, { kind: 'unit', id: '3000-bc' })).toBe('bronze-age')
    // The group itself, when it is of the level above.
    expect(parentForLevel(tree, 2, { kind: 'node', id: 'harappa' })).toBe('harappa')
  })

  it('with a group higher up selected, uses the last group of the level above inside it', () => {
    expect(parentForLevel(tree, 2, { kind: 'node', id: 'bronze-age' })).toBe('egypt')
  })

  it('falls back to the last group of the level above when the selection has none', () => {
    expect(parentForLevel(tree, 2, { kind: 'node', id: 'stone-age' })).toBe('egypt')
    expect(parentForLevel(tree, 1, { kind: 'unit', id: 'loose' })).toBe('bronze-age')
  })

  it('has nowhere to go when the level above has no group yet', () => {
    expect(parentForLevel(tree, 3, null)).toBe('c-30-bc')
    expect(parentForLevel(tree, 4, null)).toBeUndefined()
    const empty = buildColumnTree([], [])
    expect(parentForLevel(empty, 1, null)).toBeUndefined()
    expect(parentForLevel(empty, 0, null)).toBeNull()
  })
})
