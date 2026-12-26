import { config as desktop } from './wdio.conf.mjs'

/**
 * The README screenshots (#153): opens the public vault's example in a
 * throwaway Obsidian and saves the README pictures in images/ (not
 * 04-family-tree.png, nor demo.webp).
 *
 * `npm run readme:shots` builds and runs it. Local only: not part of
 * `npm run test:e2e` or CI.
 */
export const config: WebdriverIO.Config = {
  ...desktop,
  specs: ['./tests/e2e/readme/**/*.e2e.ts']
}
