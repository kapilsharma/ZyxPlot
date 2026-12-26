import { browser, expect } from '@wdio/globals'
import { freshStart, zyxErrors } from '../helpers'

/** The plugin loads in a real Obsidian and offers its commands and settings. */
describe('Zyx Plot loads', function () {
  before(async function () {
    await freshStart()
  })

  it('is installed and enabled', async function () {
    const state = await browser.executeObsidian(({ app, plugins }) => ({
      enabled: (app as unknown as { plugins: { enabledPlugins: Set<string> } }).plugins.enabledPlugins.has('zyx-plot'),
      loaded: !!plugins.zyxPlot
    }))
    expect(state).toEqual({ enabled: true, loaded: true })
  })

  it('registers its commands, exactly these', async function () {
    const ids = await browser.executeObsidian(({ app }) =>
      Object.keys((app as unknown as { commands: { commands: Record<string, unknown> } }).commands.commands)
        .filter((id) => id.startsWith('zyx-plot:'))
        .map((id) => id.slice('zyx-plot:'.length))
    )
    // The whole list, so a command added or renamed shows up here (and in docs/tutorial/tools.md).
    const expected = [
      // Projects
      'open-project',
      'create-project',
      'create-example-project',
      'create-link-file',
      'copy-project-link',
      // #149
      'reload-project',
      'project-settings',
      'convert-date',
      'open-tutorial',
      // Views
      'show-board',
      'show-characters',
      'show-timeline',
      'show-family',
      'show-places',
      'switch-note-view',
      // #155
      'switch-board-tabs',
      // #160
      'toggle-lock',
      // The board
      'new-board',
      'swap-rows-columns',
      'add-row',
      'add-column',
      'add-characters',
      'add-outline',
      'save-preset',
      'toggle-revision',
      'reveal-all',
      'hide-all',
      'toggle-cards',
      'toggle-filters',
      'zoom-in',
      'zoom-out',
      'zoom-reset'
    ]
    expect([...ids].sort()).toEqual([...expected].sort())
  })

  it('registers a settings tab with exactly these settings, in these groups', async function () {
    // Checked through the API: the sandboxed Obsidian does not show the
    // settings window to WebDriver.
    const groups = await browser.executeObsidian(({ app }) => {
      type Item = { type?: string; heading?: string; name?: string; items?: Item[] }
      const tab = (app as unknown as { setting: { pluginTabs: { id: string; getSettingDefinitions?: () => Item[] }[] } }).setting.pluginTabs.find((t) => t.id === 'zyx-plot')
      if (!tab) return null
      return (tab.getSettingDefinitions?.() ?? []).map((g) => ({ heading: g.heading ?? '', names: (g.items ?? [g]).map((i) => i.name ?? '') }))
    })
    // The whole list, so a setting added or renamed shows up here (and in docs/tutorial/tools.md).
    expect(groups).toEqual([
      { heading: 'Help', names: ['Tutorial', 'Report a problem or ask for a feature'] },
      {
        heading: 'Board',
        names: [
          'Note opened from a board',
          'Board tabs',
          'Escape closes the side note',
          'Card text size',
          'Image card height',
          'Image card title',
          'Progress colours',
          'Progress bar thickness'
        ]
      },
      {
        heading: 'Family tree',
        names: ['Box width', 'Box height', 'Gap between generations', 'Gap between siblings', 'Gap between partners', 'Box text size']
      }
    ])
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
