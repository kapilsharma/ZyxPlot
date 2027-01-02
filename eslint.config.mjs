import { defineConfig, globalIgnores } from 'eslint/config'
import obsidianmd from 'eslint-plugin-obsidianmd'

/**
 * Obsidian's own review rules (eslint-plugin-obsidianmd, #51), the ones the
 * community plugin scanner runs on every release, so a warning shows up here
 * before Obsidian reports it. Like the scanner, only plugin code is linted:
 * tests, e2e specs and tool configs run in Node, never in Obsidian.
 */
export default defineConfig([
  globalIgnores([
    'main.js',
    'node_modules',
    'coverage',
    '.obsidian-cache',
    'tests/**',
    'esbuild.config.mjs',
    'scripts/**',
    'vitest.config.ts',
    'wdio.conf.mts',
    'wdio.mobile.conf.mts',
    'wdio.tutorial.conf.mts',
    'wdio.earliest.conf.mts',
    'wdio.demo.conf.mts',
    'wdio.clips.conf.mts',
    'wdio.readme.conf.mts'
  ]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['eslint.config.mjs'] }
      }
    }
  },
  {
    // StoryLine's convention: a leading underscore marks a value dropped on purpose.
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' }
      ]
    }
  },
  {
    // Ported StoryLine code must run on desktop and mobile: no Node, no Electron.
    // File access goes through src/storyline/main/data/io.ts.
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['fs', 'fs/*', 'path', 'os', 'crypto', 'node:*'],
              message: 'No Node modules in plugin code (mobile support). Use io.ts / paths.ts. (`electron` is aliased to an in-process shim.)'
            }
          ]
        }
      ]
    }
  },
  {
    // StoryLine-shaped code must not depend on Obsidian, so it stays testable and syncable.
    files: ['src/storyline/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['obsidian', '**/plugin/**'], message: 'src/storyline must not import Obsidian.' },
            {
              group: ['fs', 'fs/*', 'path', 'os', 'crypto', 'node:*'],
              message: 'No Node modules in plugin code (mobile support). Use io.ts / paths.ts. (`electron` is aliased to an in-process shim.)'
            }
          ]
        }
      ]
    }
  }
])
