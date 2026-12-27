import { Menu } from 'obsidian'

/**
 * Help (#112): the tutorial and other pages about Zyx Plot, opened in the
 * browser. Only a click opens one: Zyx Plot itself still never goes online.
 * The tutorial opens on the website (#171), which is updated each release
 * from `docs/tutorial/` (#99); the README and issues stay on GitHub.
 */
const REPO = 'https://github.com/kapilsharma/ZyxPlot'

export const HELP_LINKS = {
  tutorial: 'https://zoeynyxx.com/zyxplot/tutorial/',
  readme: `${REPO}#readme`,
  issues: `${REPO}/issues`
} as const

/** Open a help page in the browser (Obsidian sends a web link there). */
export function openHelp(link: keyof typeof HELP_LINKS): void {
  window.open(HELP_LINKS[link], '_blank')
}

/** The help menu, as the toolbar's ? button shows it. */
export function showHelpMenu(e: MouseEvent): void {
  const m = new Menu()
  m.addItem((i) => i.setTitle('Tutorial').setIcon('graduation-cap').onClick(() => openHelp('tutorial')))
  m.addItem((i) => i.setTitle('README').setIcon('book-open').onClick(() => openHelp('readme')))
  m.addItem((i) => i.setTitle('Report a problem or ask for a feature').setIcon('message-circle').onClick(() => openHelp('issues')))
  m.showAtMouseEvent(e)
}
