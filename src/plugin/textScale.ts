/**
 * How much larger than asked the device draws text (#194).
 *
 * On Android, Obsidian's text follows the phone's Font size setting: text set to
 * 13px is drawn at 22px when the phone's text is 1.7 times normal. Boxes sized in
 * px are not. The board and the calendar view place everything in px, so they
 * multiply their sizes by this.
 */

/** The smallest scale used: with smaller text than normal, the usual sizes still fit. */
const MIN = 1
const MAX = 3
/** The size `.zyx-text-probe` asks for; see styles.css. */
const PROBE_PX = 100

/** The sizes' factors: `high` for what text lines stack in, `wide` for what they run along. */
export interface TextScale {
  high: number
  wide: number
}

/** Widths grow half as much as the text: on a phone a whole column must still fit beside the names. */
export function textScaleOf(scale: number): TextScale {
  const high = Number.isFinite(scale) ? Math.min(MAX, Math.max(MIN, scale)) : 1
  return { high, wide: 1 + (high - 1) / 2 }
}

/**
 * Measure it, in `parent`. Always 1 on a desktop. Enough to do when a view opens:
 * Android reloads Obsidian when the setting changes.
 */
export function measureTextScale(parent: HTMLElement): TextScale {
  const probe = parent.createDiv({ cls: 'zyx-text-probe' })
  // The computed size is the enlarged one; the box's own size would not be.
  const drawn = parseFloat(getComputedStyle(probe).fontSize)
  probe.remove()
  return textScaleOf(drawn / PROBE_PX)
}
