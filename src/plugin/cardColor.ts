/**
 * A card's background colour (#38): the note property `color:`. Pure, no
 * Obsidian or DOM, so it is unit-tested, and StoryLine copies it as it is for
 * the published site (StoryLine #245), so the two match.
 *
 *  - A named colour (`red` … `grey`) is a light tint of that colour over the
 *    card's normal background. In Obsidian the colour is the theme's own
 *    (`--color-red` …, see styles.css), so it follows light and dark themes and
 *    the normal text stays readable. Where there is no Obsidian theme (the
 *    published site, an Excel file) the fixed colours below stand in.
 *  - A hex colour (`#rgb` or `#rrggbb`) is used as it is, and the text turns
 *    dark or light, whichever reads better on it.
 *  - Anything else is kept in the note as written and not shown, as an unknown
 *    status is.
 */

export const CARD_COLOR_NAMES = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink', 'grey'] as const
export type CardColorName = (typeof CARD_COLOR_NAMES)[number]

/** How much of the colour a named tint takes; the rest is the card's normal background. */
export const TINT = 0.22

/**
 * Each name's colour in Obsidian's default light and dark themes, for where
 * Obsidian's theme variables don't exist. Grey has no theme variable of its own.
 */
export const PALETTE: Record<CardColorName, { light: string; dark: string }> = {
  red: { light: '#e93147', dark: '#fb464c' },
  orange: { light: '#ec7500', dark: '#e9973f' },
  yellow: { light: '#e0ac00', dark: '#e0de71' },
  green: { light: '#08b94e', dark: '#44cf6e' },
  cyan: { light: '#00bfbc', dark: '#53dfdd' },
  blue: { light: '#086ddd', dark: '#027aff' },
  purple: { light: '#7852ee', dark: '#a882ff' },
  pink: { light: '#d53984', dark: '#fa99cd' },
  grey: { light: '#8a8a8a', dark: '#9a9a9a' }
}

/** A card's normal background, light and dark (StoryLine's `--card-bg`). */
export const CARD_BG = { light: '#ffffff', dark: '#2c2d31' }

/** Text on a hex background: whichever of these reads better. */
export const TEXT_ON = { dark: '#1e1e1e', light: '#f5f5f5' }

export type CardColor = { kind: 'named'; name: CardColorName } | { kind: 'hex'; hex: string }

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

/**
 * What a `color:` value means, or null for none or one not understood. Names
 * ignore case; a hex value may leave out its `#` and comes back as `#rrggbb`.
 */
export function parseCardColor(value: unknown): CardColor | null {
  if (typeof value !== 'string') return null
  const v = value.trim().toLowerCase()
  if (!v) return null
  if (v === 'gray') return { kind: 'named', name: 'grey' }
  if ((CARD_COLOR_NAMES as readonly string[]).includes(v)) return { kind: 'named', name: v as CardColorName }
  const m = HEX.exec(v)
  if (!m) return null
  const digits = m[1].length === 3 ? [...m[1]].map((d) => d + d).join('') : m[1]
  return { kind: 'hex', hex: `#${digits}` }
}

/** The value to save for what someone typed: a name or `#rrggbb`, or null when it isn't a colour. */
export function normalizeCardColor(value: string): string | null {
  const c = parseCardColor(value)
  return c === null ? null : c.kind === 'named' ? c.name : c.hex
}

/** A colour's label in menus: "Red", or the hex itself. */
export function cardColorLabel(value: string): string {
  const c = parseCardColor(value)
  if (!c) return value
  return c.kind === 'named' ? c.name[0].toUpperCase() + c.name.slice(1) : c.hex
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
const toHex = (c: number[]): string => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`

/** `share` of `color` over `base` (both `#rrggbb`). */
export function mix(color: string, base: string, share: number): string {
  const a = rgb(color)
  const b = rgb(base)
  return toHex(a.map((v, i) => v * share + b[i] * (1 - share)))
}

/** WCAG relative luminance of `#rrggbb`. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** The text colour that reads better on a `#rrggbb` background. */
export function textOn(hex: string): string {
  return contrast(hex, TEXT_ON.dark) >= contrast(hex, TEXT_ON.light) ? TEXT_ON.dark : TEXT_ON.light
}

/**
 * A solid bar's fill and text (Zyx Plot #71, calendar rows in the timeline
 * band): the card's own colour at full strength when it has one, otherwise the
 * row's colour. A named colour takes its fixed shade for the theme, so the text
 * can be chosen to read on it.
 */
export function solidColors(cardColor: unknown, rowColour: string, theme: 'light' | 'dark'): { fill: string; text: string } {
  const c = parseCardColor(cardColor) ?? parseCardColor(rowColour)
  const fill = !c ? PALETTE.grey[theme] : c.kind === 'hex' ? c.hex : PALETTE[c.name][theme]
  return { fill, text: textOn(fill) }
}

/**
 * The background and text to draw where Obsidian's theme isn't there (the
 * published site, Excel): a named tint over the theme's card background, or
 * the hex itself with its text. Null for no colour. `text` null: the normal text.
 */
export function cardColors(value: unknown, theme: 'light' | 'dark'): { background: string; text: string | null } | null {
  const c = parseCardColor(value)
  if (!c) return null
  if (c.kind === 'hex') return { background: c.hex, text: textOn(c.hex) }
  return { background: mix(PALETTE[c.name][theme], CARD_BG[theme], TINT), text: null }
}
