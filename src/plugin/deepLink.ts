import type { BoardData } from '@shared/ipc'

/**
 * Links to a board, card, chapter or character, and to a heading in its note
 * (#36). Pure (no Obsidian imports), so it is unit-tested.
 *
 * The link is a `.zyxp` link file (#28) with a subpath after it, which Obsidian
 * hands to the view that opens the file:
 *
 *     [[Thettana.zyxp#Act One#card:The Arrival#Aftermath]]
 *                    └ board ┘└───── item ─────┘└ heading ┘
 *
 * Every part is optional from the right. The item may carry a kind prefix
 * (`card:`, `chapter:`, `character:`); without one, cards are tried first, then
 * chapters, then characters. Names are matched first (case and extra spaces
 * ignored), then ids. Whatever is left after the item is the heading, so a
 * nested heading path (`#Part#Scene`) works as it does in Obsidian.
 */

export type ItemKind = 'card' | 'chapter' | 'character'
export const ITEM_KINDS: readonly ItemKind[] = ['card', 'chapter', 'character']

export interface DeepLink {
  /** Board name or id; null opens the board the project would open anyway. */
  board: string | null
  /** The item on that board, by name or id; null for the board alone. */
  item: { kind: ItemKind | null; name: string } | null
  /** Heading in the item's note (`A#B` for a nested one); '' for none. */
  heading: string
}

export const EMPTY_LINK: DeepLink = { board: null, item: null, heading: '' }

export const isEmptyLink = (link: DeepLink): boolean => link.board === null && link.item === null && link.heading === ''

const PREFIX = /^(card|chapter|character)\s*:\s*/i

/** Read an item part: an optional kind prefix, then the name or id. */
export function parseItem(text: string): DeepLink['item'] {
  const t = text.trim()
  if (!t) return null
  const m = PREFIX.exec(t)
  if (!m) return { kind: null, name: t }
  const name = t.slice(m[0].length).trim()
  return name ? { kind: m[1].toLowerCase() as ItemKind, name } : null
}

/**
 * Read the part of a link after the file name: `#Board#Item#Heading`, with or
 * without the leading `#`. Empty parts are skipped at the front, so `##Board`
 * is `#Board`.
 */
export function parseSubpath(subpath: string): DeepLink {
  const parts = subpath.replace(/^#+/, '').split('#').map((p) => p.trim())
  const board = parts[0] || null
  if (!board) return EMPTY_LINK
  const item = parts.length > 1 ? parseItem(parts[1]) : null
  const heading = item ? parts.slice(2).filter(Boolean).join('#') : ''
  return { board, item, heading }
}

/** The same thing from an `obsidian://zyxplot` link's `board`, `item` and `heading` parameters. */
export function linkFromParams(params: Record<string, string | undefined>): DeepLink {
  const board = params.board?.trim() || null
  if (!board) return EMPTY_LINK
  const item = params.item ? parseItem(params.item) : null
  const heading = item ? (params.heading ?? '').replace(/^#+/, '').trim() : ''
  return { board, item, heading }
}

/** `obsidian://zyxplot` parameters for a link (none for an empty one), ready to append. */
export function linkParams(link: DeepLink): string {
  if (link.board === null) return ''
  let q = `&board=${encodeURIComponent(link.board)}`
  if (link.item) q += `&item=${encodeURIComponent(itemText(link.item))}`
  if (link.item && link.heading) q += `&heading=${encodeURIComponent(link.heading)}`
  return q
}

const itemText = (item: NonNullable<DeepLink['item']>): string => (item.kind ? `${item.kind}:${item.name}` : item.name)

/**
 * Characters a part of an Obsidian link cannot hold: `#` splits the parts, and
 * `|`, `[`, `]` and `^` end or change a `[[link]]`. A name with any of them is
 * written by its id instead (see {@link linkPart}).
 */
const UNSAFE = /[#|[\]^\n\r]/

/** Whether a name can be written into a link as it is. */
export const isSafePart = (name: string): boolean => name.trim() !== '' && !UNSAFE.test(name) && name === name.trim()

/** The text after the file name for a link: `#Board#kind:Item#Heading`. */
export function buildSubpath(link: DeepLink): string {
  if (link.board === null) return ''
  let s = `#${link.board}`
  if (link.item) s += `#${itemText(link.item)}`
  if (link.item && link.heading) s += `#${link.heading}`
  return s
}

/**
 * The part to write for a board or item: its name when that is unique and can
 * go in a link, otherwise its id, which always matches.
 */
export function linkPart(name: string, id: string, unique: boolean): string {
  return unique && isSafePart(name) ? name : id
}

// ── Resolving ─────────────────────────────────────────────────────────────

export type ResolvedItem =
  | { kind: 'card'; cardId: string; noteId: string; label: string }
  | { kind: 'column'; id: string; label: string }
  | { kind: 'colgroup'; id: string; label: string }
  | { kind: 'character'; id: string; label: string }

export interface Resolved {
  /** The board to show; null when the link names none, or one that isn't there. */
  boardId: string | null
  item: ResolvedItem | null
  /** Heading to jump to in the item's note; '' for none. */
  heading: string
  /** What the link named that wasn't found, for a notice; null when all was found. */
  missing: string | null
}

/** Names compare with case and runs of spaces ignored. */
export const nameKey = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase()

/** The first entry whose name matches, else the first whose id matches. */
function pick<T>(list: readonly T[], wanted: string, name: (t: T) => string | undefined, ids: (t: T) => (string | undefined)[]): T | undefined {
  const key = nameKey(wanted)
  return list.find((t) => nameKey(name(t) ?? '') === key) ?? list.find((t) => ids(t).some((id) => id !== undefined && id === wanted.trim()))
}

function findCard(data: BoardData, name: string): ResolvedItem | null {
  const noteOf = new Map(data.notes.filter((n) => n.uid).map((n) => [n.uid!, n]))
  const placed = data.board.cards.map((card) => ({ card, note: noteOf.get(card.noteUid) }))
  const hit = pick(
    placed,
    name,
    (p) => p.note?.title,
    (p) => [p.note?.id, p.note?.uid, p.card.id]
  )
  if (!hit?.note) return null
  return { kind: 'card', cardId: hit.card.id, noteId: hit.note.id, label: hit.note.title }
}

function findChapter(data: BoardData, name: string): ResolvedItem | null {
  const key = nameKey(name)
  const unit = data.timeline.find((u) => nameKey(u.label) === key)
  if (unit) return { kind: 'column', id: unit.id, label: unit.label }
  const group = data.colGroups.find((g) => nameKey(g.label) === key)
  if (group) return { kind: 'colgroup', id: group.id, label: group.label }
  const byId = data.timeline.find((u) => u.id === name.trim())
  if (byId) return { kind: 'column', id: byId.id, label: byId.label }
  const groupById = data.colGroups.find((g) => g.id === name.trim())
  return groupById ? { kind: 'colgroup', id: groupById.id, label: groupById.label } : null
}

function findCharacter(data: BoardData, name: string): ResolvedItem | null {
  const hit = pick(data.characters, name, (c) => c.name, (c) => [c.id])
  return hit ? { kind: 'character', id: hit.id, label: hit.name } : null
}

const FINDERS: Record<ItemKind, (data: BoardData, name: string) => ResolvedItem | null> = {
  card: findCard,
  chapter: findChapter,
  character: findCharacter
}

/** Find the board, item and heading a link names in a project's boards. */
export function resolveLink(boards: readonly BoardData[], link: DeepLink): Resolved {
  if (link.board === null) return { boardId: null, item: null, heading: '', missing: null }
  const data = pick(boards, link.board, (b) => b.board.name, (b) => [b.board.id])
  if (!data) return { boardId: null, item: null, heading: '', missing: `No board "${link.board}" in this project.` }
  const boardId = data.board.id
  if (!link.item) return { boardId, item: null, heading: '', missing: null }
  const { kind, name } = link.item
  const kinds = kind ? [kind] : ITEM_KINDS
  for (const k of kinds) {
    const item = FINDERS[k](data, name)
    if (item) return { boardId, item, heading: link.heading, missing: null }
  }
  const what = kind ?? 'card, chapter or character'
  return { boardId, item: null, heading: '', missing: `No ${what} "${name}" on board "${data.board.name}".` }
}

// ── Headings ──────────────────────────────────────────────────────────────

export interface Heading {
  level: number
  text: string
}

/**
 * How Obsidian compares a heading with a link to it: the characters a link
 * can't hold are dropped, then case and runs of spaces are ignored.
 */
export const headingKey = (s: string): string => nameKey(s.replace(/[#|^:%[\]\\]/g, ' '))

/**
 * Index of the heading a link's heading part names, or -1. `A#B` is a heading
 * B somewhere under heading A (before the next heading at A's level or above),
 * as Obsidian reads nested heading links.
 */
export function findHeading(headings: readonly Heading[], path: string): number {
  const parts = path.split('#').map(headingKey).filter(Boolean)
  if (parts.length === 0) return -1
  let from = 0
  let to = headings.length
  let found = -1
  for (const part of parts) {
    found = -1
    for (let i = from; i < to; i++) {
      if (headingKey(headings[i].text) === part) {
        found = i
        break
      }
    }
    if (found < 0) return -1
    const level = headings[found].level
    from = found + 1
    to = headings.length
    for (let i = from; i < headings.length; i++) {
      if (headings[i].level <= level) {
        to = i
        break
      }
    }
  }
  return found
}

// ── Writing a link to something (#37) ───────────────────────────────────────

/** What a copied link points at. */
export type LinkTarget =
  | { kind: 'board' }
  | { kind: 'card'; cardId: string }
  | { kind: 'column'; id: string }
  | { kind: 'colgroup'; id: string }
  | { kind: 'character'; id: string }

const PREFIX_OF: Record<Exclude<LinkTarget['kind'], 'board'>, ItemKind> = {
  card: 'card',
  column: 'chapter',
  colgroup: 'chapter',
  character: 'character'
}

const sameItem = (r: ResolvedItem | null, t: LinkTarget): boolean => {
  if (!r || t.kind === 'board') return false
  if (t.kind === 'card') return r.kind === 'card' && r.cardId === t.cardId
  return r.kind === t.kind && r.id === t.id
}

/**
 * The link to a board or an item on it, with what to show for it. Each part is
 * the name when that is safe in a link and leads back to the same thing (no
 * other board, or item of the same kind, takes it first), else the id. Null
 * when the board or item isn't in the project.
 */
export function linkTo(boards: readonly BoardData[], boardId: string, target: LinkTarget, heading = ''): { link: DeepLink; label: string } | null {
  const data = boards.find((b) => b.board.id === boardId)
  if (!data) return null
  const boardOk = (part: string): boolean => isSafePart(part) && resolveLink(boards, { board: part, item: null, heading: '' }).boardId === boardId
  const board = [data.board.name, boardId].find(boardOk)
  if (board === undefined) return null
  if (target.kind === 'board') return { link: { board, item: null, heading: '' }, label: data.board.name }

  let names: { label: string; parts: (string | undefined)[] } | null = null
  if (target.kind === 'card') {
    const card = data.board.cards.find((c) => c.id === target.cardId)
    const note = card && data.notes.find((n) => n.uid === card.noteUid)
    if (card && note) names = { label: note.title, parts: [note.title, note.uid, card.id] }
  } else if (target.kind === 'column') {
    const unit = data.timeline.find((u) => u.id === target.id)
    if (unit) names = { label: unit.label, parts: [unit.label, unit.id] }
  } else if (target.kind === 'colgroup') {
    const group = data.colGroups.find((g) => g.id === target.id)
    if (group) names = { label: group.label, parts: [group.label, group.id] }
  } else {
    const char = data.characters.find((c) => c.id === target.id)
    if (char) names = { label: char.name, parts: [char.name, char.id] }
  }
  if (!names) return null
  const kind = PREFIX_OF[target.kind]
  for (const part of names.parts) {
    if (!part || !isSafePart(part)) continue
    const link: DeepLink = { board, item: { kind, name: part }, heading }
    if (sameItem(resolveLink(boards, link).item, target)) {
      return { link, label: heading ? heading.split('#').pop()! : names.label }
    }
  }
  return null
}

/** `[[file#Board#kind:Item#Heading|label]]`; the label is left out when it can't go in a link. */
export function wikiLink(linktext: string, link: DeepLink, label = ''): string {
  const alias = label && isSafePart(label) ? `|${label}` : ''
  return `[[${linktext}${buildSubpath(link)}${alias}]]`
}

/** A heading's text as a link writes it: the characters a link can't hold become spaces. */
export const headingLinkText = (text: string): string => text.replace(/[#|^:%[\]\\]/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * The heading part of a link to `headings[index]`: its own text when that finds
 * it, else the path from its top-level heading down (`Scene#Aftermath`), so a
 * second "Notes" heading in a note gets a link of its own.
 */
export function headingPathFor(headings: readonly Heading[], index: number): string {
  const own = headingLinkText(headings[index].text)
  if (findHeading(headings, own) === index) return own
  const chain = [index]
  for (let i = index - 1, level = headings[index].level; i >= 0; i--) {
    if (headings[i].level < level) {
      chain.unshift(i)
      level = headings[i].level
    }
  }
  return chain.map((i) => headingLinkText(headings[i].text)).join('#')
}
