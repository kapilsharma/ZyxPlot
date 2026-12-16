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
import { cardSpan, dateWarnings, lifeChangeWarning, lifeOf, type DatedCard, type Span } from './dates'

/** Every dated card on the board, with its column position and title. */
function datedCards(data: BoardData, calendars: readonly Calendar[]): (DatedCard & { cardId: string; rowId: string; noteId: string })[] {
  const order = new Map(orderedLeaves(data.colGroups, data.timeline).map((u, i) => [u.id, i]))
  const byUid = new Map(data.notes.filter((n) => n.uid).map((n) => [n.uid!, n]))
  const out: (DatedCard & { cardId: string; rowId: string; noteId: string })[] = []
  for (const card of data.board.cards) {
    if (isManuscriptCard(card)) continue
    const note = byUid.get(card.noteUid)
    const span = note ? cardSpan(note, calendars) : null
    const col = order.get(card.colStart)
    if (!note || !span || col === undefined) continue
    out.push({ cardId: card.id, rowId: card.rowId, noteId: note.id, title: note.title, col, span })
  }
  return out
}

/** The row a card sits in, as a person whose life can be checked, or null (plot rows have none). */
function personOf(data: BoardData, rowId: string, calendars: readonly Calendar[]): { name: string; born: number | null; died: number | null } | null {
  const c = data.characters.find((x) => x.id === rowId)
  if (!c || c.rowKind === 'plot') return null
  return { name: c.name, ...lifeOf(c, calendars) }
}

/** Notices for the cards of the note whose date was just saved. Never blocking. */
export function noteDateNotices(data: BoardData, noteId: string, calendars: readonly Calendar[]): string[] {
  const dated = datedCards(data, calendars)
  // #61: a calendar row's cards are periods (eras, books) that span many columns,
  // so column order means nothing for them: they are left out of that check.
  const periodRows = new Set(data.characters.filter(isCalendarRow).map((c) => c.id))
  const notices: string[] = []
  for (const card of dated.filter((d) => d.noteId === noteId)) {
    const others = periodRows.has(card.rowId) ? [] : dated.filter((d) => d.noteId !== noteId && !periodRows.has(d.rowId))
    for (const n of dateWarnings(card, personOf(data, card.rowId, calendars), others)) if (!notices.includes(n)) notices.push(n)
  }
  return notices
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
    const gap = year < d.span.start ? d.span.start - year : year > d.span.end ? year - d.span.end : 0
    if (!best || gap < best.gap) best = { col: d.col, gap }
  }
  return leaves[best?.col ?? 0].id
}
