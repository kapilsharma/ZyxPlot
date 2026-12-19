/**
 * The test gate for month and day dates (#93, ZyxPlotDocs "Design - Month and
 * day dates"): everything a board's dates produce, as plain data, so a board
 * whose dates are all years can be compared before and after each change.
 *
 * Only what the author sees or what decides it is recorded: text, positions,
 * lanes, warnings. Never the inner `Span` shape, which #103 changes, so this
 * file may be adapted to a new API but its output must stay the same.
 */
import type { BoardData } from '@shared/ipc'
import { isManuscriptCard } from '@shared/manuscript'
import { orderedLeaves } from '@shared/columns'
import { noteForCard } from '@renderer/components/board/grid-utils'
import type { Calendar } from '../../src/core/calendars'
import { GREGORIAN, cardDateLine, cardSpan, fromOf, lifeOf, readStoredYear, spanLines, storedDateProblems } from '../../src/core/dates'
import { columnSpans } from '../../src/core/columnDates'
import { characterLifeNotice, columnDateNotice, noteDateNotices, suggestColumn } from '../../src/core/boardDates'
import { ageAt, calendarLayout, withCalendarRowsHidden } from '../../src/core/calendarLayout'
import { DEFAULT_BREAKS, foldLabel, rulerTicks, type Breaks } from '../../src/core/timeScale'

/** Numbers to 6 decimals, so float noise in the last bits isn't a difference. */
const r = (n: number): number => Math.round(n * 1e6) / 1e6

const lines = (span: Parameters<typeof spanLines>[0], calendars: readonly Calendar[]): string[] => spanLines(span, calendars).map((l) => `${l.name}: ${l.text}`)

/** True when a character's birthday or death is written to the month or day (`1984-06`, `1984-06-12`). */
const hasMonth = (c: { birthday?: string; died?: string }): boolean => [c.birthday, c.died].some((d) => /^~?\d{4}-\d{2}/.test(d?.trim() ?? ''))

/** The calendar view of a board, at one setting. */
function layoutOf(data: BoardData, calendars: readonly Calendar[], name: (cardId: string) => string, opts: { breaks: Breaks; swapped: boolean; hideCalendarRows: boolean }): unknown {
  const board = opts.hideCalendarRows ? withCalendarRowsHidden(data.board, data.characters) : data.board
  const layout = calendarLayout(data, board, calendars, { ppy: null, breaks: opts.breaks, fitWidth: 1200, swapped: opts.swapped })
  const scale = layout.scale
  const byId = new Map(data.characters.map((c) => [c.id, c]))
  return {
    scale: scale && {
      ppy: r(scale.ppy),
      width: r(scale.width),
      pieces: scale.pieces.map((p) => ({ from: r(p.from), to: r(p.to), x: r(p.x), folded: p.folded, ...(p.folded ? { label: foldLabel(p) } : {}) })),
      ticks: [null, ...calendars].map((c) => ({ calendar: c?.name ?? GREGORIAN, ticks: rulerTicks(scale, c).map((t) => `${r(t.x)} ${t.label}`) }))
    },
    lines: layout.lines.map((l) => {
      const char = l.line.kind === 'row' ? l.line.char : null
      const born = char ? lifeOf(byId.get(char.id) ?? char, calendars).born : null
      return {
        line: l.line.kind === 'row' ? `row:${l.line.char.id}` : l.line.kind === 'groupHeader' ? `group:${l.line.index}` : l.line.kind,
        pinned: l.pinned,
        lanes: l.lanes,
        // A birthday or death with a month or day moves its lifespan bar to that day,
        // on purpose (#103, design section 8): recorded as such, never as numbers.
        life: l.life && (char && hasMonth(byId.get(char.id) ?? char) ? 'month or day: changes on purpose' : { t: r(l.life.t), len: r(l.life.len) }),
        items: l.items.map((i) => ({
          card: name(i.cardId),
          t: r(i.t),
          len: r(i.len),
          point: i.point,
          lane: i.lane,
          tip: lines(i.span, calendars),
          age: ageAt(born, fromOf(i.span))
        }))
      }
    }),
    undated: layout.undated.map((u) => name(u.cardId)).sort()
  }
}

/** Everything one board's dates produce. */
export function boardGolden(data: BoardData, calendars: readonly Calendar[]): unknown {
  const shown = [GREGORIAN, ...calendars.map((c) => c.name)]
  const leaves = orderedLeaves(data.colGroups, data.timeline)

  // Cards by note title (card ids are random in a fresh board), `#2` on a repeat.
  const names = new Map<string, string>()
  const seen = new Map<string, number>()
  for (const card of [...data.board.cards].sort((a, b) => a.id.localeCompare(b.id))) {
    const title = noteForCard(data.notes, card.noteUid)?.title ?? '(no note)'
    const n = (seen.get(title) ?? 0) + 1
    seen.set(title, n)
    names.set(card.id, n === 1 ? title : `${title} #${n}`)
  }
  const name = (cardId: string): string => names.get(cardId) ?? cardId

  const cards = [...data.board.cards]
    .filter((c) => !isManuscriptCard(c))
    .sort((a, b) => name(a.id).localeCompare(name(b.id)))
    .map((card) => {
      const note = noteForCard(data.notes, card.noteUid)
      const span = note ? cardSpan(note, calendars) : null
      return {
        card: name(card.id),
        stored: note ? { date: note.date ?? null, end: note.end ?? null } : null,
        dateLine: span ? cardDateLine(span, calendars, shown) : '',
        tip: span ? lines(span, calendars) : [],
        problems: note ? storedDateProblems(note, calendars).map((p) => p.message) : []
      }
    })

  const spans = columnSpans(data.timeline, data.colGroups, calendars)
  const columns = [...data.timeline.map((u) => ({ id: u.id, label: u.label })), ...data.colGroups.map((g) => ({ id: g.id, label: g.label }))]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((c) => {
      const cs = spans.get(c.id)
      return { id: c.id, label: c.label, derived: cs?.derived ?? null, dateLine: cs ? cardDateLine(cs.span, calendars, shown) : '', tip: cs ? lines(cs.span, calendars) : [] }
    })

  const noteIds = [...new Set(data.board.cards.map((c) => noteForCard(data.notes, c.noteUid)?.id).filter((id): id is string => !!id))].sort()
  const warnings = {
    notes: Object.fromEntries(noteIds.map((id) => [id, noteDateNotices(data, id, calendars)]).filter(([, n]) => n.length)),
    columns: Object.fromEntries(
      [...data.timeline.map((u) => ['timeline', u.id] as const), ...data.colGroups.map((g) => ['colgroup', g.id] as const)]
        .map(([kind, id]) => [`${kind}:${id}`, columnDateNotice(data, kind, id, calendars)])
        .filter(([, n]) => n !== null)
    ),
    characters: Object.fromEntries(
      [...data.characters]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((c) => [c.id, characterLifeNotice(data, c.id, calendars)])
        .filter(([, n]) => n !== null)
    )
  }

  // Where a card made on the calendar view would go, at each dated card's start year.
  const years = [...new Set(cards.map((c) => (c.stored?.date ? readStoredYear(c.stored.date, calendars) : null)).flatMap((y) => (y && (y.kind === 'ok' || y.kind === 'calendar') ? [y.astro] : [])))].sort((a, b) => a - b)
  const suggested = Object.fromEntries(years.map((y) => [String(y), suggestColumn(data, y, calendars)]))

  return {
    board: data.board.id,
    columnOrder: leaves.map((u) => u.id),
    cards,
    columns,
    warnings,
    suggested,
    calendarView: {
      fit: layoutOf(data, calendars, name, { breaks: DEFAULT_BREAKS, swapped: false, hideCalendarRows: false }),
      noFolds: layoutOf(data, calendars, name, { breaks: { mode: 'off' }, swapped: false, hideCalendarRows: false }),
      swappedNoCalendarRows: layoutOf(data, calendars, name, { breaks: DEFAULT_BREAKS, swapped: true, hideCalendarRows: true })
    }
  }
}
