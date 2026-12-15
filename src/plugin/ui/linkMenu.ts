import type { Menu } from 'obsidian'

/** How to copy a link to something (#37). */
export type CopyHow = 'path' | 'heading' | 'web'

/**
 * Add "Copy path", "Copy path to heading…" and "Copy web link" to a right-click
 * menu (#37). `heading: false` leaves out the heading item, for a board, which
 * has no note of its own.
 */
export function addLinkItems(menu: Menu, copy: (how: CopyHow) => void, opts: { heading?: boolean } = {}): void {
  menu.addItem((i) => i.setTitle('Copy path').setIcon('link').onClick(() => copy('path')))
  if (opts.heading !== false) menu.addItem((i) => i.setTitle('Copy path to heading…').setIcon('heading').onClick(() => copy('heading')))
  menu.addItem((i) => i.setTitle('Copy web link').setIcon('globe').onClick(() => copy('web')))
}
