import * as path from 'node:path'

/**
 * End-to-end tests: the built plugin running inside a real Obsidian.
 *
 * wdio-obsidian-service downloads Obsidian into .obsidian-cache (first run only),
 * opens a throwaway copy of tests/e2e/vaults/basic, installs this folder's
 * main.js / manifest.json / styles.css as a plugin, and drives the window.
 * Your installed Obsidian and your own vaults are never used.
 *
 * `npm run test:e2e` builds first. Running `wdio run` directly tests whatever
 * main.js is already built.
 *
 * Obsidian versions: latest by default. Set OBSIDIAN_VERSIONS to test others,
 * e.g. `earliest` (manifest minAppVersion) or `1.13.0` (comma separated).
 */
const cacheDir = path.resolve('.obsidian-cache')
const versions = (process.env.OBSIDIAN_VERSIONS ?? 'latest').split(',').map((v) => v.trim())

export const config: WebdriverIO.Config = {
  runner: 'local',
  framework: 'mocha',
  specs: ['./tests/e2e/specs/**/*.e2e.ts'],
  // One Obsidian at a time keeps the run easy to follow and light on the machine.
  maxInstances: 1,

  capabilities: versions.map((appVersion) => ({
    browserName: 'obsidian',
    browserVersion: appVersion,
    'wdio:obsidianOptions': {
      installerVersion: 'earliest',
      plugins: ['.'],
      vault: 'tests/e2e/vaults/basic'
    }
  })),

  services: ['obsidian'],
  reporters: ['obsidian'],
  cacheDir,
  mochaOpts: { ui: 'bdd', timeout: 60_000 },
  waitforTimeout: 10_000,
  // `$(selector)` means "the first match", as in the specs (`.board-card` matches every card).
  strictSelectors: false,
  logLevel: 'warn'
}
