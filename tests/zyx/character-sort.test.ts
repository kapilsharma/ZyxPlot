import { describe, expect, it } from 'vitest'
import type { Character } from '@shared/types'
import { DEFAULT_SORT, asSortKey, sectionOf, sortCharacters, sortKeys } from '../../src/core/characterSort'

/** #159: sorting the Characters tab's list by a first key, then a second. */

const ch = (id: string, name: string, extra: Partial<Character> = {}): Character => ({ id, type: 'character', name, colour: '#888', ...extra })
const ctx = { calendars: [], rows: 'Threads' }
const names = (list: Character[]): string[] => list.map((c) => c.name)

const cast = [
  ch('zed', 'Zed', { group: 'Researchers', role: 'Lead', age: 40, birthday: '1985' }),
  ch('aeri', 'aeri', { group: 'Family', age: 20, birthday: '210160 BC', custom: { rank: 3 } }),
  ch('kenera', 'Kenera', { group: 'Family', age: 22, custom: { rank: 10 } }),
  ch('senkor', 'Senkor', { group: 'Researchers', role: 'Director', custom: { rank: 'high' } }),
  ch('item-10', 'Item 10'),
  ch('item-2', 'Item 2')
]

describe('sortCharacters (#159)', () => {
  it('by default sorts by name, as a person reads it: case aside, numbers by size', () => {
    expect(names(sortCharacters(cast, DEFAULT_SORT, ctx))).toEqual(['aeri', 'Item 2', 'Item 10', 'Kenera', 'Senkor', 'Zed'])
  })

  it('None first keeps the project’s own order', () => {
    expect(names(sortCharacters(cast, { first: 'none', then: 'name' }, ctx))).toEqual(names(cast))
  })

  it('sorts by the first key, then the second within it; those without a value go last', () => {
    expect(names(sortCharacters(cast, { first: 'group', then: 'name' }, ctx))).toEqual(['aeri', 'Kenera', 'Senkor', 'Zed', 'Item 2', 'Item 10'])
    expect(names(sortCharacters(cast, { first: 'group', then: 'none' }, ctx))).toEqual(['aeri', 'Kenera', 'Zed', 'Senkor', 'Item 10', 'Item 2'])
  })

  it('sorts numbers by size, and Born by its year, BC first', () => {
    expect(names(sortCharacters(cast, { first: 'age', then: 'none' }, ctx)).slice(0, 3)).toEqual(['aeri', 'Kenera', 'Zed'])
    expect(names(sortCharacters(cast, { first: 'born', then: 'none' }, ctx)).slice(0, 2)).toEqual(['aeri', 'Zed'])
  })

  it('sorts a custom property, numbers before text', () => {
    expect(names(sortCharacters(cast, { first: 'custom:rank', then: 'none' }, ctx)).slice(0, 3)).toEqual(['aeri', 'Kenera', 'Senkor'])
  })

  it('sorts by row type: characters, then plot rows, then calendar rows', () => {
    const rows = [ch('cal', 'Calendar', { rowKind: 'plot', calendarRow: true }), ch('plot', 'Plot', { rowKind: 'plot' }), ch('p', 'Person')]
    expect(names(sortCharacters(rows, { first: 'kind', then: 'none' }, ctx))).toEqual(['Person', 'Plot', 'Calendar'])
  })
})

describe('sectionOf (#159)', () => {
  it('heads text keys by value, and those without one as "No …"', () => {
    expect(sectionOf(cast[0], 'group', ctx, 'Group')).toBe('Researchers')
    expect(sectionOf(cast[4], 'group', ctx, 'Group')).toBe('No group')
  })

  it('gives numbers no heading of their own, only "No …" for those without one', () => {
    expect(sectionOf(cast[0], 'age', ctx, 'Age')).toBeNull()
    expect(sectionOf(cast[3], 'age', ctx, 'Age')).toBe('No age')
  })

  it('does not group by name, and names row types with the project’s word', () => {
    expect(sectionOf(cast[0], 'name', ctx, 'Name')).toBeNull()
    expect(sectionOf(cast[0], 'kind', ctx, 'Row type')).toBe('Threads')
  })
})

describe('sort keys (#159)', () => {
  it('offers None, the fields, then the custom properties the characters have', () => {
    const keys = sortKeys(cast).map((k) => k.key)
    expect(keys[0]).toBe('none')
    expect(keys).toContain('group')
    expect(keys[keys.length - 1]).toBe('custom:rank')
  })

  it('reads a saved key, and anything unknown as the fallback', () => {
    expect(asSortKey('family', 'name')).toBe('family')
    expect(asSortKey('custom:rank', 'name')).toBe('custom:rank')
    expect(asSortKey('shoe size', 'name')).toBe('name')
    expect(asSortKey(undefined, 'none')).toBe('none')
  })
})
