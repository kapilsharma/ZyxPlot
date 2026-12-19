// The built-in example project (#80) as a JavaScript module, for esbuild and vitest.
//
// `import example from 'virtual:zyx-example'` gives `{ name, files }`: the project's
// folder name and its files as text, keyed by path inside the project folder. The
// files come from examples/zyx-stories/, which `npm run example:sync` fills.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const EXAMPLE_ID = 'virtual:zyx-example'
export const EXAMPLE_NAME = 'Zyx Stories'
export const EXAMPLE_DIR = resolve(fileURLToPath(new URL('..', import.meta.url)), 'examples', 'zyx-stories')

/** Every file under `dir`, as `/`-joined paths relative to it, sorted. */
export function listFiles(dir) {
  const out = []
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name)
      if (entry.isDirectory()) walk(full)
      else out.push(relative(dir, full).split(sep).join('/'))
    }
  }
  walk(dir)
  return out.sort()
}

/** The module's source. */
export function exampleModule(dir = EXAMPLE_DIR) {
  const files = {}
  for (const path of listFiles(dir)) files[path] = readFileSync(join(dir, path), 'utf8')
  return [
    '/*! Zyx Plot example project "Zyx Stories" (the Thettana story). © 2026 Kapil Sharma.',
    ' *  Licensed CC BY-NC-ND 4.0 (https://creativecommons.org/licenses/by-nc-nd/4.0/),',
    ' *  separately from the plugin code, which is MIT. See examples/LICENSE.md. */',
    `export default ${JSON.stringify({ name: EXAMPLE_NAME, files }, null, 1)}`,
    ''
  ].join('\n')
}

/** esbuild plugin. */
export const exampleEsbuild = {
  name: 'zyx-example',
  setup(build) {
    build.onResolve({ filter: /^virtual:zyx-example$/ }, () => ({ path: EXAMPLE_ID, namespace: 'zyx-example' }))
    build.onLoad({ filter: /.*/, namespace: 'zyx-example' }, () => ({
      contents: exampleModule(),
      loader: 'js',
      watchDirs: [EXAMPLE_DIR]
    }))
  }
}

/** Vite (vitest) plugin. */
export const exampleVite = {
  name: 'zyx-example',
  resolveId: (id) => (id === EXAMPLE_ID ? '\0' + EXAMPLE_ID : null),
  load: (id) => (id === '\0' + EXAMPLE_ID ? exampleModule() : null)
}
