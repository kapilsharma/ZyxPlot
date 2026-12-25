import { join, resolve, sep } from 'node:path'
import { defineConfig, type Plugin } from 'vitest/config'
// @ts-expect-error: a plain .mjs build helper, no types
import { exampleVite } from './scripts/example-module.mjs'

/**
 * The StoryLine checkout the round-trip tests import from (#146), as
 * tests/zyx/storyline-examples.ts finds it.
 */
const STORYLINE_DIR = resolve(process.env.STORYLINE_DIR ?? join(process.cwd(), '../../../ZoeyNyxx/StoryLine'))

/** Each alias: where it points for Zyx Plot's code, and for StoryLine's own. */
const ALIASES: { find: string; zyx: string; storyLine: string }[] = [
  { find: '@shared', zyx: resolve('src/storyline/shared'), storyLine: join(STORYLINE_DIR, 'src', 'shared') },
  { find: '@main', zyx: resolve('src/storyline/main'), storyLine: join(STORYLINE_DIR, 'src', 'main') },
  { find: '@renderer', zyx: resolve('src/storyline/renderer/src'), storyLine: join(STORYLINE_DIR, 'src', 'renderer', 'src') }
]

/** A path with forward slashes and no `file://` or query, for comparing. */
const plain = (p: string): string => resolve(p.replace(/^file:\/\/\/?/, '').split('?')[0]).split(sep).join('/')

/**
 * #146: StoryLine's own files resolve `@shared`, `@main` and `@renderer` inside
 * the StoryLine checkout, as its own build does, not to Zyx Plot's copies. So the
 * round-trip tests run StoryLine's real code, and a file StoryLine adds (such as
 * `@shared/calendar/calendars` in StoryLine 3.2.0) never breaks them.
 *
 * Vite applies `resolve.alias` before any plugin, so an import from StoryLine
 * arrives here already pointed at Zyx Plot's copy: it is pointed back.
 */
const storyLineOwnAliases: Plugin = {
  name: 'zyx-storyline-own-aliases',
  enforce: 'pre',
  async resolveId(source, importer) {
    if (!importer || !plain(importer).startsWith(plain(STORYLINE_DIR) + '/')) return null
    const src = source.startsWith('@') ? source : plain(source)
    for (const a of ALIASES) {
      const zyx = plain(a.zyx)
      const rest = src === a.find || src.startsWith(`${a.find}/`) ? src.slice(a.find.length) : src === zyx || src.startsWith(`${zyx}/`) ? src.slice(zyx.length) : null
      if (rest !== null) return this.resolve(a.storyLine + rest, importer, { skipSelf: true })
    }
    return null
  }
}

// The aliases match StoryLine's, so its unit tests run here unchanged.
export default defineConfig({
  // The built-in example project (#80) as `virtual:zyx-example`, as esbuild bundles it.
  plugins: [storyLineOwnAliases, exampleVite],
  resolve: {
    alias: {
      '@shared': ALIASES[0].zyx,
      '@main': ALIASES[1].zyx,
      '@renderer': ALIASES[2].zyx,
      // StoryLine's IPC handlers import `electron`; in Zyx Plot that is an in-process shim.
      electron: resolve('src/storyline/main/electronShim.ts'),
      // Types-only on npm; UI smoke tests use a small stand-in.
      obsidian: resolve('tests/obsidian.ts')
    }
  },
  test: {
    globals: true,
    // Plain Node: no DOM, no Obsidian. The data layer reaches files through `io`,
    // which tests/setup.ts points at the real file system.
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.ts']
  }
})
