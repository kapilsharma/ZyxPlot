/**
 * Zyx Plot's icon (#109): the Z of the logo on its own, in the theme's text colour,
 * as Obsidian's own icons are.
 *
 * The full logo is `images/logo.svg`: the Zoey Nyxx Z (raspberry) over the N (cyan),
 * drawn in ZyxDraw (ZyxDraw Docs `Examples/21_Zyx_Plot_logo.zyxd`). ZyxDraw has the
 * same logo with a yellow Z. The Z's path here is the same as in that file: change
 * them together (a unit test checks it).
 */
export const LOGO_ICON = 'zyx-plot'

/** The Z, as drawn in the logo: its box is 0,0 to about 130.6,151.5, centred on 65.3,76.3. */
export const LOGO_Z_PATH =
  'M 56.4 5.3 Q 63.9 0 70.9 5.3 L 128.3 37.4 L 128.6 49.8 Q 105.1 54.8 83.8 77.6 Q 68.8 94.2 46.8 116.4 L 57.4 120.6 Q 63.6 123.1 68.8 121.1 L 130.2 98.5 L 130.6 113 L 73 148 Q 66.2 152.6 59.5 148 L 0.5 115.5 L 0 103.1 Q 22.2 99.3 45.5 74 Q 59.5 56.9 81.8 36.4 L 72.4 33.6 Q 64.2 30 58.5 32.6 L 0.9 54 L 0.6 39 Z'

/**
 * The icon for Obsidian's `addIcon`: the inside of an SVG with viewBox 0 0 100 100.
 * The Z is centred and about 88 high, leaving a little room as Obsidian's icons do.
 */
export const LOGO_ICON_SVG =
  `<g transform="translate(50 50) scale(0.58) translate(-65.3 -76.3)"><path fill="currentColor" d="${LOGO_Z_PATH}"/></g>`
