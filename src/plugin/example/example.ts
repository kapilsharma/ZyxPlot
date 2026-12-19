import example from 'virtual:zyx-example'
import { io } from '@main/data/io'
import { join } from '@main/data/paths'

/**
 * The built-in example project (#80): "Zyx Stories", the Thettana story, text
 * only. Its files are bundled into main.js from examples/zyx-stories/ (see
 * scripts/example-module.mjs), because Obsidian installs only main.js,
 * manifest.json and styles.css. No Obsidian imports here, so tests can run it.
 *
 * © 2026 Kapil Sharma, CC BY-NC-ND 4.0, separately from the MIT plugin code.
 */

/** The example's folder name, as the tutorial and its links name it. */
export const EXAMPLE_NAME = example.name

/** The example's files: text keyed by path inside the project folder. */
export const EXAMPLE_FILES: Readonly<Record<string, string>> = example.files

/**
 * Where to put the example inside `parent` (`''` = vault root): `Zyx Stories`,
 * or `Zyx Stories (2)` and so on when `taken` says that folder, or its link
 * file, is already there. Never overwrites anything.
 */
export function exampleRoot(parent: string, taken: (root: string) => boolean): string {
  const at = (name: string): string => (parent ? join(parent, name) : name)
  let root = at(EXAMPLE_NAME)
  for (let n = 2; taken(root); n++) root = at(`${EXAMPLE_NAME} (${n})`)
  return root
}

/** The files to write, with project.json's `created` and `lastOpened` set to `today` (YYYY-MM-DD). */
export function exampleFiles(today: string): Record<string, string> {
  const files = { ...EXAMPLE_FILES }
  const project = JSON.parse(files['project.json']) as Record<string, unknown>
  project.created = today
  project.lastOpened = today
  files['project.json'] = JSON.stringify(project, null, 2) + '\n'
  return files
}

/** Write the example into `root`, a folder that must not exist yet. */
export async function writeExample(root: string, today: string): Promise<void> {
  if (await io().stat(root)) throw new Error(`"${root}" already exists.`)
  const files = exampleFiles(today)
  // project.json last: until it is written, the folder is not a project.
  for (const [path, text] of Object.entries(files)) if (path !== 'project.json') await io().writeText(join(root, path), text)
  await io().writeText(join(root, 'project.json'), files['project.json'])
}
