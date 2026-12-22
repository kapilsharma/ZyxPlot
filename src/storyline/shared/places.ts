/**
 * Zyx Plot #115: places, where a card happens. A place is a note in
 * `<project>/places/`, shared by every board; a card's note names it in
 * `places`. Pure, no filesystem and no UI.
 */
import type { BoardData } from './ipc'
import { isManuscriptCard } from './manuscript'
import type { Note, Place } from './types'

/** Shown for a place that has no icon of its own. */
export const DEFAULT_PLACE_ICON = '📍'

export function placeIcon(place: Pick<Place, 'icon'>): string {
  return place.icon || DEFAULT_PLACE_ICON
}

/** A name as it is stored: trimmed, inner runs of spaces made one. */
export function cleanPlaceName(name: string): string {
  return name.trim().replace(/\s+/g, ' ')
}

/** Two names with the same key are the same name: capitals and extra spaces don't count. */
const nameKey = (name: string): string => cleanPlaceName(name).normalize('NFC').toLowerCase()

/**
 * What is wrong with calling a place `name`, or null. Names are unique in a
 * project, so a menu or filter never lists two places that look the same.
 * `id` is the place being renamed ('' for a new one).
 */
export function placeNameProblem(places: Place[], name: string, id = ''): string | null {
  if (!cleanPlaceName(name)) return 'A place needs a name.'
  const taken = places.find((p) => p.id !== id && nameKey(p.name) === nameKey(name))
  return taken ? `There is already a place called “${taken.name}”. Choose another name.` : null
}

/** Places in the order they are listed: by name. */
export function sortedPlaces(places: Place[]): Place[] {
  return [...places].sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1))
}

/** A card's place as it is shown; `known` is false when no place has that id. */
export interface CardPlace {
  id: string
  icon: string
  name: string
  known: boolean
}

/** Where a card happens: the first place its note names, or null. */
export function placeOf(note: Pick<Note, 'places'> | null | undefined, places: Place[]): CardPlace | null {
  const id = note?.places?.[0]
  if (id === undefined) return null
  const place = places.find((p) => p.id === id)
  return place
    ? { id, icon: placeIcon(place), name: place.name, known: true }
    : { id, icon: DEFAULT_PLACE_ICON, name: `${id} (not found)`, known: false }
}

/** The change to a card's note that sets its one place, or takes it away. */
export type PlacePatch = Pick<Note, 'places'> & Partial<Pick<Note, 'extra'>>

/**
 * Set a card's place (undefined = none). Replaces the whole list, and also a
 * `places` value that couldn't be read, which is kept in `extra` until now.
 */
export function placePatch(note: Pick<Note, 'extra'>, id: string | undefined): PlacePatch {
  const patch: PlacePatch = { places: id === undefined ? undefined : [id] }
  if (note.extra && 'places' in note.extra) {
    const { places: _unread, ...rest } = note.extra
    patch.extra = Object.keys(rest).length > 0 ? rest : undefined
  }
  return patch
}

/** One entry of the Place menu and dropdown. `id` '' = no place. */
export interface PlaceChoice {
  id: string
  label: string
  checked: boolean
}

/** No place, every place by name, and the card's own place when it no longer exists. */
export function placeChoices(note: Pick<Note, 'places'>, places: Place[]): PlaceChoice[] {
  const now = placeOf(note, places)
  return [
    { id: '', label: 'No place', checked: now === null },
    ...sortedPlaces(places).map((p) => ({ id: p.id, label: `${placeIcon(p)} ${p.name}`, checked: p.id === now?.id })),
    ...(now && !now.known ? [{ id: now.id, label: now.name, checked: true }] : [])
  ]
}

/** Cards that happen in a place, and on how many boards. */
export interface PlaceUse {
  cards: number
  boards: number
}

/**
 * How many cards name each place, over all boards, by place id. Manuscript
 * cards are left out: they are about the text, so they have no place.
 */
export function placeUses(snapshot: { boards: Pick<BoardData, 'board' | 'notes'>[] }): Map<string, PlaceUse> {
  const uses = new Map<string, PlaceUse>()
  for (const { board, notes } of snapshot.boards) {
    const placesOf = new Map(notes.map((n) => [n.uid, n.places ?? []]))
    const here = new Map<string, number>()
    for (const card of board.cards) {
      if (isManuscriptCard(card)) continue
      for (const id of new Set(placesOf.get(card.noteUid) ?? [])) here.set(id, (here.get(id) ?? 0) + 1)
    }
    for (const [id, cards] of here) {
      const use = uses.get(id) ?? { cards: 0, boards: 0 }
      uses.set(id, { cards: use.cards + cards, boards: use.boards + 1 })
    }
  }
  return uses
}

/** The confirmation for deleting a place: its cards stay, its note goes. */
export function deletePlaceMessage(place: Place, use: PlaceUse | undefined): string {
  const note = 'The place’s note goes to the trash.'
  if (!use || use.cards === 0) return `No card happens in “${place.name}”. ${note}`
  const cards = use.cards === 1 ? '1 card' : `${use.cards} cards`
  const boards = use.boards === 1 ? '1 board' : `${use.boards} boards`
  return use.cards === 1
    ? `${cards} on ${boards} happens in “${place.name}”. It stays on the board, without a place. ${note}`
    : `${cards} on ${boards} happen in “${place.name}”. They stay on the board, without a place. ${note}`
}
