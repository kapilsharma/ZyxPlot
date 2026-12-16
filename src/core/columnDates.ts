/**
 * Dates on columns (#73): when each part of the story happens. No Obsidian
 * dependency, so it is unit-tested.
 *
 * A column (a timeline unit, `timeline/*.md`) or a column group
 * (`colgroups/*.md`) may have `date` and `end` in its frontmatter, Gregorian
 * years like a card's (#59). They ride in the keys StoryLine keeps but doesn't
 * know (a unit's `custom`, a group's `extra`), so StoryLine's mappers don't
 * change and keep them on save.
 *
 * A group with no dates of its own spans its dated children, marked as derived;
 * its own dates win when set. Cards never take their column's dates (#60).
 */
import type { ColumnGroup, TimelineUnit } from '@shared/types'
import type { Calendar } from './calendars'
import { cardSpan, type Span } from './dates'

export interface ColumnDates {
  date?: string
  end?: string
}

/** A `date` / `end` value as text: YAML reads `date: 1875` as a number, `1875-06-01` as a Date. */
function yearText(v: unknown): string | undefined {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v.toISOString().slice(0, 10)
  if (typeof v === 'number') return String(v)
  if (typeof v === 'string' && v.trim()) return v.trim()
  return undefined
}

/** The dates kept in a column's or group's unknown keys (`custom` / `extra`). */
export function storedColumnDates(bag: Record<string, unknown> | undefined): ColumnDates {
  const out: ColumnDates = {}
  const date = yearText(bag?.date)
  const end = yearText(bag?.end)
  if (date) out.date = date
  if (end) out.end = end
  return out
}

/** The unknown keys with new dates in them (undefined clears one); undefined when nothing is left. */
export function withColumnDates(bag: Record<string, unknown> | undefined, dates: ColumnDates): Record<string, unknown> | undefined {
  const next: Record<string, unknown> = { ...(bag ?? {}) }
  delete next.date
  delete next.end
  if (dates.date) next.date = dates.date
  if (dates.date && dates.end) next.end = dates.end
  return Object.keys(next).length ? next : undefined
}

export const unitDates = (u: TimelineUnit): ColumnDates => storedColumnDates(u.custom)
export const groupDates = (g: ColumnGroup): ColumnDates => storedColumnDates(g.extra)

/** A column's or group's span, and whether it was worked out from its children rather than set. */
export interface ColumnSpan {
  span: Span
  derived: boolean
}

/** Spans of every dated column and group, by id: their own, or for a group, its dated children's. */
export function columnSpans(timeline: readonly TimelineUnit[], colGroups: readonly ColumnGroup[], calendars: readonly Calendar[]): Map<string, ColumnSpan> {
  const out = new Map<string, ColumnSpan>()
  for (const u of timeline) {
    const span = cardSpan(unitDates(u), calendars)
    if (span) out.set(u.id, { span, derived: false })
  }
  const children = new Map<string, string[]>()
  for (const x of [...timeline, ...colGroups]) {
    if (!x.parent) continue
    const list = children.get(x.parent)
    if (list) list.push(x.id)
    else children.set(x.parent, [x.id])
  }
  const groupIds = new Set(colGroups.map((g) => g.id))
  const byId = new Map(colGroups.map((g) => [g.id, g]))
  const visiting = new Set<string>()
  const resolve = (id: string): ColumnSpan | undefined => {
    if (out.has(id) || !groupIds.has(id)) return out.get(id)
    if (visiting.has(id)) return undefined // a loop in hand-edited files: give up on it
    visiting.add(id)
    const own = cardSpan(groupDates(byId.get(id)!), calendars)
    let result: ColumnSpan | undefined
    if (own) result = { span: own, derived: false }
    else {
      const spans = (children.get(id) ?? []).map(resolve).filter((s): s is ColumnSpan => !!s)
      if (spans.length)
        result = {
          span: {
            start: Math.min(...spans.map((s) => s.span.start)),
            end: Math.max(...spans.map((s) => s.span.end)),
            approx: spans.some((s) => s.span.approx)
          },
          derived: true
        }
    }
    visiting.delete(id)
    if (result) out.set(id, result)
    return result
  }
  for (const g of colGroups) resolve(g.id)
  return out
}

/** Whether any column or group has a date of its own: only then is there a Dates row. */
export function anyColumnDated(timeline: readonly TimelineUnit[], colGroups: readonly ColumnGroup[]): boolean {
  return timeline.some((u) => !!unitDates(u).date) || colGroups.some((g) => !!groupDates(g).date)
}

/**
 * The dates a card in this column should fall within: the column's own, or
 * else those of the nearest group above it that has its own (a derived span is
 * only its children's, so it says nothing more). Null when there are none.
 */
export function boundsOfUnit(unit: TimelineUnit, colGroups: readonly ColumnGroup[], calendars: readonly Calendar[]): { span: Span; label: string } | null {
  const own = cardSpan(unitDates(unit), calendars)
  if (own) return { span: own, label: unit.label }
  const byId = new Map(colGroups.map((g) => [g.id, g]))
  const seen = new Set<string>()
  let parent = unit.parent
  while (parent && !seen.has(parent)) {
    seen.add(parent)
    const g = byId.get(parent)
    if (!g) break
    const span = cardSpan(groupDates(g), calendars)
    if (span) return { span, label: g.label }
    parent = g.parent
  }
  return null
}
