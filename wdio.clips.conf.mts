import { config as desktop } from './wdio.conf.mjs'

/**
 * The three clips (#189): plays the board, family tree and calendar scenes in a
 * throwaway Obsidian while ffmpeg records the window.
 *
 * `npm run clips:video` builds, records and makes the files. Local only: not
 * part of `npm run test:e2e` or CI.
 */
export const config: WebdriverIO.Config = {
  ...desktop,
  specs: ['./tests/e2e/clips/**/*.e2e.ts'],
  mochaOpts: { ui: 'bdd', timeout: 180_000 }
}
