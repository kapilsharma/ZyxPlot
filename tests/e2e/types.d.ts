import type ZyxPlotPlugin from '../../src/plugin/main'

// Lets specs write `plugins.zyxPlot.store` inside browser.executeObsidian.
declare module 'wdio-obsidian-service' {
  interface InstalledPlugins {
    zyxPlot: ZyxPlotPlugin
  }
}
