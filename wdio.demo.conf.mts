import { config as desktop } from './wdio.conf.mjs'

/**
 * The README demo (#135): plays a short tour of the built-in example in a
 * throwaway Obsidian while ffmpeg records the window.
 *
 * `npm run demo:video` builds, records and writes images/demo.webp (and a GIF
 * and an MP4 beside it). Local only: not part of `npm run test:e2e` or CI.
 */
export const config: WebdriverIO.Config = {
  ...desktop,
  specs: ['./tests/e2e/demo/**/*.e2e.ts'],
  mochaOpts: { ui: 'bdd', timeout: 180_000 }
}
