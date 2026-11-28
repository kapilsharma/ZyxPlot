import tseslint from 'typescript-eslint'

export default [
  { ignores: ['main.js', 'node_modules/**', 'coverage/**', 'tests/**'] },
  ...tseslint.configs.recommended,
  {
    // StoryLine's convention: a leading underscore marks a value dropped on purpose.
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
]
