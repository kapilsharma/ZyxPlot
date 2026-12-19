/**
 * Date warnings over a board (#59, were #62): which cards to compare, in which
 * column order. No Obsidian dependency, so it is unit-tested. The checks
 * themselves are in `dates.ts`; this only gathers what they need.
 */
import type { BoardData } from '@shared/ipc'
import { orderedLeaves } from '@shared/columns'
import { isCalendarRow } from '@shared/types'
import { isManuscriptCard } from '@shared/manuscript'
import type { Calendar } from './calendars'
import { cardSpan, comparePoints, dateWarnings, formatSpan, fromOf, joinSpans, lifeChangeWarning, lifeOf, toOf, type DatedCard, type Life, type Span } from './dates'
import { boundsOfUnit } from './columnDates'
import type { TimelineUnit } from '@shared/types'

type BoardCard = DatedCard & { cardId: string; rowId: string; noteId: string; /** Position of the column it ends in. */ last: number }

/** Every dated card on the board, with its column positions and title. */
function datedCards(data: BoardData, calendars: readonly Calendar[]): BoardCard[] {
  const order = new Map(orderedLeaves(data.colGroups, data.timeline).map((u, i) => [u.id, i]))
  const byUid = new Map(data.notes.filter((n) => n.uid).map((n) => [n.uid!, n]))
  const out: BoardCard[] = []
  for (const card of data.board.cards) {
    if (isManuscriptCard(card)) continue
    const note = byUid.get(card.noteUid)
    const span = note ? cardSpan(note, calendars) : null
    const col = order.get(card.colStart)
    if (!note || !span || col === undefined) continue
    const end = order.get(card.colEnd) ?? col
    out.push({ cardId: card.id, rowId: card.rowId, noteId: note.id, title: note.title, col: Math.min(col, end), last: Math.max(col, end), span })
  }
  return out
}

/**
 * #73: the dates a card's columns allow (each column's own, or its nearest
 * dated group's), joined across the columns it spans; null when none are dated.
 */
function columnBounds(leaves: readonly TimelineUnit[], card: BoardCard, data: BoardData, calendars: readonly Calendar[]): { span: Span; labels: string[] } | null {
  const found = leaves
    .slice(card.col, card.last + 1)
    .map((u) => boundsOfUnit(u, data.colGroups, calendars))
    .filter((b): b is { span: Span; label: string } => !!b)
  if (found.length === 0) return null
  const labels = [...new Set(found.map((b) => b.label))]
  return {
    span: joinSpans(found.map((b) => b.span)),
    labels
  }
}

/** Compared at the coarser precision (#103): a card dated `2027` is not outside a column dated `2027-03`. */
const outside = (card: Span, bounds: Span): boolean => comparePoints(fromOf(card), fromOf(bounds)) < 0 || comparePoints(toOf(card), toOf(bounds)) > 0

/** The notice for a card dated outside its columns' dates (#73), or null. */
function columnNotice(leaves: readonly TimelineUnit[], card: BoardCard, data: BoardData, calendars: readonly Calendar[]): string | null {
  const b = columnBounds(leaves, card, data, calendars)
  if (!b || !outside(card.span, b.span)) return null
  const where = b.labels.length === 1 ? `“${b.labels[0]}”` : `“${b.labels[0]}” to “${b.labels[b.labels.length - 1]}”`
  return `Dated outside its column's dates (${where}: ${formatSpan(b.span, null)}).`
}

/** The row a card sits in, as a person whose life can be checked, or null (plot rows have none). */
function personOf(data: BoardData, rowId: string, calendars: readonly Calendar[]): ({ name: string } & Life) | null {
  const c = data.characters.find((x) => x.id === rowId)
  if (!c || c.rowKind === 'plot') return null
  return { name: c.name, ...lifeOf(c, calendars) }
}

/** Notices for the cards of the note whose date was just saved. Never blocking. */
export function noteDateNotices(data: BoardData, noteId: string, calendars: readonly Calendar[]): string[] {
  const dated = datedCards(data, calendars)
  const leaves = orderedLeaves(data.colGroups, data.timeline)
  // #61: a calendar row's cards are periods (eras, books) that span many columns,
  // so column order means nothing for them: they are left out of that check.
  const periodRows = new Set(data.characters.filter(isCalendarRow).map((c) => c.id))
  const notices: string[] = []
  for (const card of dated.filter((d) => d.noteId === noteId)) {
    const others = periodRows.has(card.rowId) ? [] : dated.filter((d) => d.noteId !== noteId && !periodRows.has(d.rowId))
    for (const n of dateWarnings(card, personOf(data, card.rowId, calendars), others)) if (!notices.includes(n)) notices.push(n)
    // #73: a period on a calendar row may well reach past its columns.
    const n = periodRows.has(card.rowId) ? null : columnNotice(leaves, card, data, calendars)
    if (n && !notices.includes(n)) notices.push(n)
  }
  return notices
}

/**
 * A notice when a column's or group's new dates (#73) leave cards in it dated
 * outside them, or null. Cards on calendar rows are left out, as above.
 */
export function columnDateNotice(data: BoardData, kind: 'timeline' | 'colgroup', id: string, calendars: readonly Calendar[]): string | null {
  const leaves = orderedLeaves(data.colGroups, data.timeline)
  const periodRows = new Set(data.characters.filter(isCalendarRow).map((c) => c.id))
  // The columns this one covers: itself, or every column under the group.
  const under = (u: TimelineUnit): boolean => {
    if (kind === 'timeline') return u.id === id
    const seen = new Set<string>()
    let p = u.parent
    while (p && !seen.has(p)) {
      if (p === id) return true
      seen.add(p)
      p = data.colGroups.find((g) => g.id === p)?.parent
    }
    return false
  }
  const covered = new Set(leaves.map((u, i) => (under(u) ? i : -1)).filter((i) => i >= 0))
  const off = datedCards(data, calendars).filter((c) => {
    if (periodRows.has(c.rowId)) return false
    let touches = false
    for (let i = c.col; i <= c.last; i++) if (covered.has(i)) touches = true
    return touches && columnNotice(leaves, c, data, calendars) !== null
  })
  if (off.length === 0) return null
  const label = kind === 'timeline' ? data.timeline.find((u) => u.id === id)?.label : data.colGroups.find((g) => g.id === id)?.label
  const n = off.length
  return `${n} ${n === 1 ? 'card' : 'cards'} in “${label ?? id}” ${n === 1 ? 'is' : 'are'} dated outside its dates: ${off.slice(0, 3).map((c) => `“${c.title}”`).join(', ')}${n > 3 ? '…' : ''}.`
}

/** A notice when a character's `birthday` / `died` leaves dated cards in their row outside their life, or null. */
export function characterLifeNotice(data: BoardData, characterId: string, calendars: readonly Calendar[]): string | null {
  const person = personOf(data, characterId, calendars)
  if (!person) return null
  const spans: Span[] = datedCards(data, calendars)
    .filter((d) => d.rowId === characterId)
    .map((d) => d.span)
  return lifeChangeWarning(person.name, person, spans)
}

/**
 * The column a card made at `year` on the calendar should go in (#61): the
 * column of the dated card nearest in time on the board, or the first column.
 * Only a suggestion: the author picks.
 */
export function suggestColumn(data: BoardData, year: number, calendars: readonly Calendar[]): string | null {
  const leaves = orderedLeaves(data.colGroups, data.timeline)
  if (leaves.length === 0) return null
  let best: { col: number; gap: number } | null = null
  for (const d of datedCards(data, calendars)) {
    // In whole years: a click on the calendar view is a year (#103 compares at the coarser precision).
    const first = fromOf(d.span).year
    const last = toOf(d.span).year
    const gap = year < first ? first - year : year > last ? year - last : 0
    if (!best || gap < best.gap) best = { col: d.col, gap }
  }
  return leaves[best?.col ?? 0].id
}
