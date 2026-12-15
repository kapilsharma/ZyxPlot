import { cardColorLabel, parseCardColor, PALETTE, TINT } from '../cardColor'
import { el } from './dom'

/**
 * A card colour's look in a menu (#38): the tint as Obsidian draws it on a card
 * (see styles.css), or a hex colour as it is.
 */
export function swatchBackground(value: string): string | null {
  const c = parseCardColor(value)
  if (!c) return null
  if (c.kind === 'hex') return c.hex
  const theme = c.name === 'grey' ? `var(--color-base-50, ${PALETTE.grey.light})` : `var(--color-${c.name}, ${PALETTE[c.name].light})`
  return `color-mix(in srgb, ${theme} ${Math.round(TINT * 100)}%, var(--background-primary))`
}

/** A menu title: a small swatch, then the colour's name. */
export function colorTitle(value: string, label = cardColorLabel(value)): DocumentFragment {
  const background = swatchBackground(value)
  // Obsidian's createFragment, not document.createDocumentFragment (#51).
  return createFragment((frag) => {
    if (background) frag.append(el('span', { cls: 'zyx-color-swatch', style: { background } }))
    frag.appendText(label)
  })
}
