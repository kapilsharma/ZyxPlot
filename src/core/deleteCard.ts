/**
 * What the "Delete card" dialog says (#97). A card can go alone, leaving its
 * note file behind where Zyx Plot can no longer show it, or with its note,
 * which goes to the trash. A manuscript card's note is the prose itself, so
 * that dialog warns more plainly and highlights the safer choice. No Obsidian
 * dependency, so it is unit-tested.
 */

export type DeleteCardChoice = 'card' | 'cardAndNote'

export interface DeleteCardPrompt {
  title: string
  message: string
  /** In button order after Cancel; the last one is highlighted. */
  actions: { id: DeleteCardChoice; label: string; danger?: boolean }[]
}

const CARD_ONLY = { id: 'card', label: 'Delete card', danger: true } as const
const WITH_NOTE = { id: 'cardAndNote', label: 'Delete card and note', danger: true } as const

/** `noteTitle` undefined: the card's note is missing, so only the card can go. */
export function deleteCardPrompt(manuscript: boolean, noteTitle: string | undefined): DeleteCardPrompt {
  if (noteTitle === undefined) {
    return { title: 'Delete card', message: 'Delete this card? Its note file is missing.', actions: [CARD_ONLY] }
  }
  const name = noteTitle.trim() || 'Untitled'
  if (manuscript) {
    return {
      title: 'Delete manuscript card',
      message:
        `This card’s note “${name}” holds your manuscript prose.\n\n` +
        'Delete card: the prose stays in its file, but Zyx Plot no longer shows it.\n' +
        'Delete card and note: the prose goes to the trash with the note. ' +
        'Links to it from other notes stop working.',
      // The safer choice last, so it is the highlighted one.
      actions: [WITH_NOTE, CARD_ONLY]
    }
  }
  return {
    title: 'Delete card',
    message:
      `Delete card: the note “${name}” stays in the project folder, but Zyx Plot no longer shows it.\n` +
      'Delete card and note: the note goes to the trash too. Links to it from other notes stop working.',
    actions: [CARD_ONLY, WITH_NOTE]
  }
}
