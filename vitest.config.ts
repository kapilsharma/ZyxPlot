import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// The aliases match StoryLine's, so its unit tests run here unchanged.
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve('src/storyline/shared'),
      '@main': resolve('src/storyline/main'),
      '@renderer': resolve('src/storyline/renderer/src'),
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
