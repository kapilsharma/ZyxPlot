import { config as desktop } from './wdio.conf.mjs'

/**
 * The desktop e2e tests on the oldest Obsidian Zyx Plot supports (#117).
 * `npm run test:e2e:earliest`; worth a run before each release.
 *
 * The manifest's minAppVersion is 1.13.0, but 1.13.0–1.13.3 were insider-only
 * betas (downloading them needs an Obsidian Insiders account), so the oldest
 * Obsidian a user can have is the first public 1.13: 1.13.4. Move this up
 * with minAppVersion.
 */
export const EARLIEST_PUBLIC = '1.13.4'

export const config: WebdriverIO.Config = {
  ...desktop,
  capabilities: (desktop.capabilities as WebdriverIO.Capabilities[]).slice(0, 1).map((c) => ({ ...c, browserVersion: EARLIEST_PUBLIC }))
}
