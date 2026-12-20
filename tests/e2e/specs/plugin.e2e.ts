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
      'project-settings',
      'convert-date',
      'open-tutorial',
      // Views
      'show-board',
      'show-characters',
      'show-timeline',
      'show-family',
      'switch-note-view',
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

  it('registers a settings tab with its settings', async function () {
    // Checked through the API: the sandboxed Obsidian does not show the
    // settings window to WebDriver.
    const labels = await browser.executeObsidian(({ app }) => {
      type Tab = { id: string; getSettingDefinitions?: () => unknown[] }
      const tab = (app as unknown as { setting: { pluginTabs: Tab[] } }).setting.pluginTabs.find((t) => t.id === 'zyx-plot')
      if (!tab) return null
      // Collect every `name` in the definitions (groups nest their items).
      const names: string[] = []
      const walk = (v: unknown): void => {
        if (Array.isArray(v)) v.forEach(walk)
        else if (v && typeof v === 'object') {
          const o = v as Record<string, unknown>
          if (typeof o.name === 'string') names.push(o.name)
          Object.values(o).forEach(walk)
        }
      }
      walk(tab.getSettingDefinitions?.() ?? [])
      return names
    })
    expect(labels).not.toBeNull()
    expect(labels).toContain('Note opened from a board')
    expect(labels).toContain('Card text size')
    expect(labels).toContain('Tutorial')
  })

  it('logged no errors', async function () {
    expect(await zyxErrors()).toEqual([])
  })
})
