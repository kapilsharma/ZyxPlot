import { config as desktop } from './wdio.conf.mjs'

/**
 * The tutorial run (#99): follows docs/tutorial/ step by step in a throwaway
 * Obsidian, checking what each step says you should see.
 *
 * - `npm run tutorial:shots` saves the screenshots to docs/tutorial/images/.
 * - `npm run test:e2e` runs it too (#117), with the screenshots going to a
 *   temporary folder, so the tutorial's pictures only change when asked.
 * - TUTORIAL_SHOTS names another folder for them.
 */
export const config: WebdriverIO.Config = {
  ...desktop,
  specs: ['./tests/e2e/tutorial/**/*.e2e.ts']
}
