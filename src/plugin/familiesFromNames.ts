/**
 * Zyx Plot #108, once per project: write down the families that used to come
 * from names.
 *
 * Before #108 a person with no `family` was in the family named by the last
 * word of their name ("Zoey Nyxx" → Nyxx). Now only `family` counts. So that
 * no existing tree changes, the first time this version opens a project it
 * writes that old family into each such person's own `family`, then marks the
 * project (`familiesFromNames` in project.json) so it never runs again. Plot
 * and calendar rows are skipped: they never had a family worth keeping. A
 * wrong one ("Olwen Drask" → Drask) is the author's to clear in the form.
 *
 * No Obsidian dependency, so it is unit-tested.
 */
import { SCHEMA_VERSION, isPlotRow } from '@shared/types'
import { familyFromName } from '@shared/families'
import { listCharacters, readCharacter, readProject, writeCharacter, writeProject } from '@main/data/repository'

/**
 * Do it if it isn't done yet. Returns how many people got a family. Call it
 * only on a project that may be written to (not read-only), after it is open
 * (an older schema is migrated by then).
 */
export async function writeFamiliesFromNames(root: string): Promise<number> {
  const { value: project } = await readProject(root)
  if (project.familiesFromNames || project.schemaVersion !== SCHEMA_VERSION) return 0
  let written = 0
  for (const c of await listCharacters(root)) {
    if (isPlotRow(c) || c.family?.trim()) continue
    const family = familyFromName(c.name)
    if (!family) continue
    const { value, mtimeMs } = await readCharacter(root, c.id)
    await writeCharacter(root, { ...value, family }, mtimeMs)
    written++
  }
  // Read again: writing a character may have touched project.json (family colours).
  const { value: now, mtimeMs } = await readProject(root)
  await writeProject(root, { ...now, familiesFromNames: true }, mtimeMs)
  return written
}
