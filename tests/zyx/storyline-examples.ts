import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

/**
 * Where the StoryLine checkout is, for tests that compare against its example
 * projects. Set STORYLINE_DIR to override; the default is the sibling checkout
 * (`<dev>/git/ZoeyNyxx/StoryLine`). Tests using it are skipped when it is absent.
 */
export const STORYLINE_DIR = resolve(process.env.STORYLINE_DIR ?? join(process.cwd(), '../../../ZoeyNyxx/StoryLine'))
export const EXAMPLES_DIR = join(STORYLINE_DIR, 'examples')
export const hasStoryLine = existsSync(join(EXAMPLES_DIR, 'dracula', 'project.json'))

/** The example project folders (those with a project.json). */
export function exampleProjects(): string[] {
  if (!hasStoryLine) return []
  return readdirSync(EXAMPLES_DIR)
    .map((name) => join(EXAMPLES_DIR, name))
    .filter((dir) => existsSync(join(dir, 'project.json')))
}

/** Every file under `dir`, recursively, as paths relative to `dir` with `/`. */
export function walk(dir: string, prefix = ''): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const rel = prefix ? `${prefix}/${name}` : name
    if (statSync(full).isDirectory()) out.push(...walk(full, rel))
    else out.push(rel)
  }
  return out.sort()
}
