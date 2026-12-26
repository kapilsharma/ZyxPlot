/**
 * Sorting the Characters tab's list (#159): by a first key, then by a second
 * within it, from the characters' own fields. With 50 or 100+ characters the
 * plain list is hard to scan; sorted by Group or Family, with a heading per
 * value, it reads like a cast list.
 *
 * No Obsidian dependency, so it is unit-tested.
 */
import type { Character } from '@shared/types'
import { isCalendarRow, isPlotRow } from '@shared/types'
import { familyOf } from '@shared/families'
import type { Calendar } from './calendars'
import { atOf, lifeOf } from './dates'

/** A sort key: a field, `none`, or a custom property (`custom:<name>`). */
export type SortKey = 'none' | 'name' | 'group' | 'role' | 'family' | 'species' | 'gender' | 'age' | 'born' | 'died' | 'kind' | `custom:${string}`

export interface CharacterSort {
  first: SortKey
  then: SortKey
}

/** As the list always was: by name, nothing after. */
export const DEFAULT_SORT: CharacterSort = { first: 'name', then: 'none' }

const BUILT_IN: { key: SortKey; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'group', label: 'Group' },
  { key: 'role', label: 'Role' },
  { key: 'family', label: 'Family' },
  { key: 'species', label: 'Species' },
  { key: 'gender', label: 'Gender' },
  { key: 'age', label: 'Age' },
  { key: 'born', label: 'Born' },
  { key: 'died', label: 'Died' },
  { key: 'kind', label: 'Row type' }
]

/**
 * The keys the dropdowns offer: None, the built-in fields, then every custom
 * property any of these characters has (with a plain value), by name.
 */
export function sortKeys(characters: readonly Character[]): { key: SortKey; label: string }[] {
  const custom = new Set<string>()
  for (const c of characters) {
    for (const [k, v] of Object.entries(c.custom ?? {})) if (plain(v) !== null) custom.add(k)
  }
  return [
    { key: 'none', label: 'None' },
    ...BUILT_IN,
    ...[...custom].sort((a, b) => a.localeCompare(b)).map((k) => ({ key: `custom:${k}` as SortKey, label: k }))
  ]
}

/** A saved key, or `fallback` when it isn't one (a hand-edited setting, say). */
export function asSortKey(value: unknown, fallback: SortKey): SortKey {
  if (typeof value !== 'string') return fallback
  if (BUILT_IN.some((k) => k.key === value) || value === 'none') return value as SortKey
  return value.startsWith('custom:') && value.length > 'custom:'.length ? (value as SortKey) : fallback
}

/** What sorting needs to know beyond the character itself. */
export interface SortContext {
  /** The project's calendars, to read Born and Died written in one of them. */
  calendars: readonly Calendar[]
  /** The project's word for rows, plural ("Characters", "Threads"), for the Row type heading. */
  rows?: string
}

type Value = { num: number } | { text: string } | null

/** A custom property's value as text or a number; null for lists, objects and blanks. */
function plain(v: unknown): string | number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  if (typeof v === 'string' && v.trim() !== '') return v.trim()
  return null
}

const text = (s: string | undefined | null): Value => (s && s.trim() ? { text: s.trim() } : null)

const KIND_ORDER: Record<string, number> = { character: 0, plot: 1, calendar: 2 }
const kindOf = (c: Character): 'character' | 'plot' | 'calendar' => (isCalendarRow(c) ? 'calendar' : isPlotRow(c) ? 'plot' : 'character')

/** The character's value for `key`: a number, text, or null when it has none. */
function valueOf(c: Character, key: SortKey, ctx: SortContext): Value {
  switch (key) {
    case 'none':
      return null
    case 'name':
      return text(c.name)
    case 'group':
      return text(c.group)
    case 'role':
      return text(c.role)
    case 'family':
      return text(familyOf(c))
    case 'species':
      return text(c.species)
    case 'gender':
      return text(c.gender)
    case 'age':
      return typeof c.age === 'number' && Number.isFinite(c.age) ? { num: c.age } : null
    case 'born':
    case 'died': {
      const life = lifeOf(c, ctx.calendars)
      const p = key === 'born' ? life.born : life.died
      return p ? { num: atOf(p) } : null
    }
    case 'kind':
      return { num: KIND_ORDER[kindOf(c)] }
    default: {
      const v = plain(c.custom?.[key.slice('custom:'.length)])
      if (v === null) return null
      if (typeof v === 'number') return { num: v }
      const n = Number(v)
      return Number.isFinite(n) && /^-?\d/.test(v) ? { num: n } : { text: v }
    }
  }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Characters without a value go last; numbers before text; numbers by size, text as a person reads it. */
function compareValues(a: Value, b: Value): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1
  if ('num' in a && 'num' in b) return a.num - b.num
  if ('num' in a) return -1
  if ('num' in b) return 1
  return collator.compare(a.text, b.text)
}

/**
 * The characters in the order chosen: by `first`, then by `then` within equal
 * firsts, then as they were. `none` first keeps the project's own order (by id).
 */
export function sortCharacters(characters: readonly Character[], sort: CharacterSort, ctx: SortContext): Character[] {
  if (sort.first === 'none') return [...characters]
  const keyed = characters.map((c, i) => ({ c, i, a: valueOf(c, sort.first, ctx), b: sort.then === 'none' ? null : valueOf(c, sort.then, ctx) }))
  keyed.sort((x, y) => compareValues(x.a, y.a) || (sort.then === 'none' ? 0 : compareValues(x.b, y.b)) || x.i - y.i)
  return keyed.map((k) => k.c)
}

/**
 * The heading a character falls under when the list is sorted by `key`: its
 * value (`Researchers`, `Seer`, `Plot`), or "No group" and the like. Name and
 * None don't group. Numbers (Age, Born, Died, a number property) only get a
 * heading for those without one: a heading per value would be one per person.
 */
export function sectionOf(c: Character, key: SortKey, ctx: SortContext, label: string): string | null {
  if (key === 'none' || key === 'name') return null
  if (key === 'kind') return { character: ctx.rows ?? 'Characters', plot: 'Plot', calendar: 'Calendar' }[kindOf(c)]
  const v = valueOf(c, key, ctx)
  if (v === null) return `No ${label.toLowerCase()}`
  return 'num' in v ? null : v.text
}
