import { config as desktop } from './wdio.conf.mjs'

/**
 * The tutorial run (#99): follows docs/tutorial/ step by step in a throwaway
 * Obsidian and saves its screenshots to docs/tutorial/images/ (or the folder in
 * TUTORIAL_SHOTS). Not part of `npm test`: run `npm run tutorial:shots`.
 */
export const config: WebdriverIO.Config = {
  ...desktop,
  specs: ['./tests/e2e/tutorial/**/*.e2e.ts']
}
