/**
 * "Depends on" (#75): a card's note can say which cards it depends on, as
 * links in its frontmatter, and the timeline band draws a Gantt arrow from the
 * end of each earlier bar to the start of the bar that depends on it. No
 * Obsidian dependency, so it is unit-tested.
 *
 *   dependsOn:
 *     - "[[the-war-begins|The war begins]]"
 *
 * Links, so a rename in Obsidian keeps them pointing at the right note. The key
 * rides in the note's unknown keys (`extra`), which StoryLine keeps on save.
 */
import type { Note } from '@shared/types'
import { isCalendarRow } from '@shared/types'
import type { BoardData } from '@shared/ipc'
import type { PlacedCard } from '@renderer/components/board/grid-utils'

/** The raw `dependsOn` entries of a note: a list, or a single value typed by hand. */
export function readDependsOn(note: Pick<Note, 'extra'>): string[] {
  const raw = note.extra?.dependsOn
  const list = Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw]
  return list.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim())
}

/** What a link points at: `[[path/to/note#heading|label]]` → `{ path: 'path/to/note', label }`. Plain text is a path too. */
export function parseLink(text: string): { path: string; label: string | null } {
  const m = /^\[\[([^\]]*)\]\]$/.exec(text.trim())
  const inner = m ? m[1] : text.trim()
  const bar = inner.indexOf('|')
  const target = (bar < 0 ? inner : inner.slice(0, bar)).split('#')[0].trim()
  const label = bar < 0 ? null : inner.slice(bar + 1).trim() || null
  return { path: target, label }
}

/** One dependency of a note, matched against the board's notes; `noteId` null when it points at none of them. */
export interface Dependency {
  text: string
  /** What to call it: the note's title, the link's label, or the link itself. */
  name: string
  noteId: string | null
}

/**
 * A note's dependencies, matched to the board's notes by file name (a card
 * note's id is its file name), or else by title, case aside.
 */
export function resolveDependsOn(note: Pick<Note, 'extra'>, notes: readonly Pick<Note, 'id' | 'title'>[]): Dependency[] {
  return readDependsOn(note).map((text) => {
    const { path, label } = parseLink(text)
    const stem = (path.split('/').pop() ?? '').replace(/\.md$/i, '')
    const found = notes.find((n) => n.id === stem) ?? notes.find((n) => n.title.toLowerCase() === stem.toLowerCase())
    return { text, name: found?.title ?? label ?? (path || text), noteId: found?.id ?? null }
  })
}

/** A line to draw: from the end of `from` (the earlier bar) to the start of `to` (the bar that depends on it). */
export interface DependsLine {
  from: PlacedCard
  to: PlacedCard
  /** The dependent bar starts before the earlier one ends, in board order: plotted on later events. */
  late: boolean
}

/** Where a bar starts and ends along the board, in slots (a slot plus the share of it). */
export const barStart = (pc: PlacedCard): number => pc.startSlot + pc.startFrac
export const barEnd = (pc: PlacedCard): number => pc.endSlot + pc.endFrac

/**
 * The lines between the bars on screen: both ends must be drawn bars in the
 * timeline band (`inBand`). Anything else is not drawn; the hover tip lists it.
 */
export function dependsLines(cards: readonly PlacedCard[], inBand: (pc: PlacedCard) => boolean, notes: readonly Pick<Note, 'id' | 'title' | 'extra'>[]): DependsLine[] {
  const bars = cards.filter((pc) => pc.note && inBand(pc))
  const byNote = new Map<string, PlacedCard[]>()
  for (const pc of bars) {
    const list = byNote.get(pc.note!.id)
    if (list) list.push(pc)
    else byNote.set(pc.note!.id, [pc])
  }
  const out: DependsLine[] = []
  for (const to of bars) {
    for (const dep of resolveDependsOn(to.note!, notes)) {
      if (!dep.noteId || dep.noteId === to.note!.id) continue
      for (const from of byNote.get(dep.noteId) ?? []) out.push({ from, to, late: barStart(to) < barEnd(from) })
    }
  }
  return out
}

/** Whether some card on a calendar row says it depends on something: only then is there a depends-on switch. */
export function dependsOnBars(data: Pick<BoardData, 'board' | 'characters' | 'notes'>): boolean {
  const periods = new Set(data.characters.filter(isCalendarRow).map((c) => c.id))
  const byUid = new Map(data.notes.map((n) => [n.uid, n]))
  return data.board.cards.some((c) => periods.has(c.rowId) && readDependsOn(byUid.get(c.noteUid) ?? {}).length > 0)
}

/** A note's unknown keys with new `dependsOn` links (none: the key goes); undefined when nothing is left. */
export function withDependsOn(extra: Record<string, unknown> | undefined, links: readonly string[]): Record<string, unknown> | undefined {
  const next: Record<string, unknown> = { ...(extra ?? {}) }
  delete next.dependsOn
  if (links.length) next.dependsOn = [...links]
  return Object.keys(next).length ? next : undefined
}
