/**
 * A card's right-click menu (Issues #234, #235): what it offers, as plain data.
 *
 * StoryLine draws this with React and Zyx Plot with Obsidian's Menu, but both
 * build it from here, so a new choice or a renamed label changes in one place.
 * Each choice carries the patch it saves, so an app only has to apply it to the
 * full note and save.
 *
 * Pure, no UI; unit-tested in `tests/unit/card-menu.test.ts`.
 */
import type { CardStatus, Note } from './types'
import { findCardStatus } from './cardStatus'
import { PROGRESS_STEPS } from './cardProgress'

/** The note fields the card menu can change. */
export type CardMenuPatch = Partial<Pick<Note, 'status' | 'progress' | 'image' | 'color'>>

/** One choice in a list such as Status or Complete. */
export interface CardMenuChoice {
  /** Unique within its list (for React keys). */
  key: string
  label: string
  /** The status icon, if any, shown before the label. */
  icon?: string
  /** The note has this value now. */
  checked: boolean
  /** What choosing it saves on the note. */
  patch: CardMenuPatch
}

/** A list of choices under one menu item. Empty choices: leave the item out. */
export interface CardMenuGroup {
  id: 'status' | 'progress'
  /** The menu item's label. Matches the labels of the note panel's dropdowns. */
  label: string
  choices: CardMenuChoice[]
}

/**
 * Status: **No status**, then the project's statuses. A status id the project
 * no longer defines is added at the end, ticked, as the dropdown does, so the
 * menu never pretends the note has no status. A project with no statuses (and
 * a note without one) gets no Status item at all.
 */
export function statusChoices(statuses: CardStatus[], current: string | undefined): CardMenuChoice[] {
  const unknown = current !== undefined && !findCardStatus(statuses, current)
  if (statuses.length === 0 && !unknown) return []
  const choices: CardMenuChoice[] = [
    { key: '', label: 'No status', checked: current === undefined, patch: { status: undefined } }
  ]
  for (const s of statuses) {
    choices.push({
      key: s.id,
      label: s.label,
      icon: s.icon || undefined,
      checked: s.id === current,
      patch: { status: s.id }
    })
  }
  if (unknown) {
    choices.push({ key: current, label: `${current} (no longer defined)`, checked: true, patch: { status: current } })
  }
  return choices
}

/**
 * Complete: **Not tracked**, then 0% to 100% in tens. An off-step value (35)
 * is added in order, ticked, as the dropdown keeps it.
 */
export function progressChoices(current: number | undefined): CardMenuChoice[] {
  const steps =
    current !== undefined && !PROGRESS_STEPS.includes(current)
      ? [...PROGRESS_STEPS, current].sort((a, b) => a - b)
      : PROGRESS_STEPS
  return [
    { key: '', label: 'Not tracked', checked: current === undefined, patch: { progress: undefined } },
    ...steps.map((p) => ({ key: String(p), label: `${p}%`, checked: p === current, patch: { progress: p } }))
  ]
}

/** The lists the card menu shows for a note, in menu order, empty ones left out. */
export function cardMenuGroups(
  statuses: CardStatus[],
  note: Pick<Note, 'status' | 'progress'>
): CardMenuGroup[] {
  const groups: CardMenuGroup[] = [
    { id: 'status', label: 'Status', choices: statusChoices(statuses, note.status) },
    { id: 'progress', label: 'Complete', choices: progressChoices(note.progress) }
  ]
  return groups.filter((g) => g.choices.length > 0)
}

/**
 * A menu item that acts at once rather than opening a list (#235). With a
 * patch, choosing it saves that; without one, the app opens its image chooser.
 */
export interface CardMenuAction {
  id: 'chooseImage' | 'removeImage'
  label: string
  patch?: CardMenuPatch
}

/**
 * The card's picture (#235): choose one (or change it), and remove it when the
 * card has one. Removing only clears the note's `image:`; the file stays in the
 * board's assets folder, as switching the card back to Text does.
 */
export function cardImageActions(note: Pick<Note, 'image'>): CardMenuAction[] {
  if (!note.image) return [{ id: 'chooseImage', label: 'Choose image…' }]
  return [
    { id: 'chooseImage', label: 'Change image…' },
    { id: 'removeImage', label: 'Remove image', patch: { image: undefined } }
  ]
}
