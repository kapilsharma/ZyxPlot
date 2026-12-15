import { config as desktop } from './wdio.conf.mjs'

/**
 * The same end-to-end setup, with Obsidian in its mobile UI (#47): Obsidian's
 * own `app.emulateMobile()` on the desktop app, at a phone's size. Obsidian
 * Mobile runs on Capacitor, not Electron, so this checks the mobile UI paths
 * (Platform.isMobile, no split panes, touch input), not the real app.
 *
 * `npm run test:e2e` runs both; `wdio run ./wdio.mobile.conf.mts` runs this one.
 */
export const config: WebdriverIO.Config = {
  ...desktop,
  specs: ['./tests/e2e/mobile/**/*.e2e.ts'],
  capabilities: [
    {
      browserName: 'obsidian',
      browserVersion: 'latest',
      'wdio:obsidianOptions': {
        installerVersion: 'earliest',
        plugins: ['.'],
        vault: 'tests/e2e/vaults/basic',
        emulateMobile: true
      },
      'goog:chromeOptions': {
        mobileEmulation: { deviceMetrics: { width: 390, height: 844 } }
      }
    }
  ]
}
