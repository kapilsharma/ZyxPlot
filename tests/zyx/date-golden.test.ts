import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Character, Note } from '@shared/types'
import { registerIpc, disposeIpc } from '@main/ipc'
import { createProject } from '@main/projectService'
import { api } from '../../src/storyline/preload'
import { ProjectStore } from '../../src/plugin/store'
import { boardGolden } from './date-golden'

/**
 * The test gate for month and day dates (#93): a board whose dates are all
 * years must look and behave exactly as before. The first run records each
 * board's output; every later run must match it. Never update these files to
 * make a #93 change pass: a difference is a bug.
 *
 * - The fixture board below is built here, with year dates only (and the ISO
 *   birthdays characters already have), and its output is committed.
 * - Real boards are compared too, from their own folders, copied to a temp
 *   folder first so they are never written to. The first run also keeps a
 *   frozen copy of each, and later runs use that copy, so an edit in the
 *   vault isn't taken for a change in the code. Their output and copies go to
 *   `__golden__/local/`, which is git-ignored: it holds private plot. To start
 *   over, delete that folder's `frozen/` and `*.json` on the commit before.
 *   Which boards: see `localProjects`.
 */

const GOLDEN = join(__dirname, '__golden__')

beforeAll(() => registerIpc())
afterAll(() => disposeIpc())

const temps: string[] = []
afterAll(() => {
  for (const t of temps) rmSync(t, { recursive: true, force: true })
})

/** Open a project from a temp copy (an older schema is migrated there, not in place). */
async function openCopy(dir: string): Promise<ProjectStore> {
  const root = mkdtempSync(join(tmpdir(), 'zyx-golden-'))
  temps.push(root)
  cpSync(dir, root, { recursive: true })
  const store = new ProjectStore(root, false)
  await store.open()
  await store.loadCalendars()
  return store
}

function projectGolden(store: ProjectStore): string {
  const boards = store.snapshot!.boards.map((b) => boardGolden(b, store.calendars))
  return JSON.stringify({ calendars: store.calendars.map((c) => c.name), boards }, null, 2) + '\n'
}

/**
 * The real boards to compare: ZYXPLOT_GOLDEN_PROJECTS (`path;path…`), else one
 * path per line in `__golden__/local/projects.txt` (git-ignored, so private
 * folders stay off GitHub), else the public Zyx Stories example beside this repo.
 */
function localProjects(): string[] {
  const env = process.env.ZYXPLOT_GOLDEN_PROJECTS
  if (env) return env.split(';').map((p) => p.trim()).filter(Boolean)
  const list = join(GOLDEN, 'local', 'projects.txt')
  if (existsSync(list)) return readFileSync(list, 'utf8').split(/\r?\n/).map((p) => p.trim()).filter((p) => p && !p.startsWith('#'))
  return [join(process.cwd(), '../../ZyxPublicObsidian/Projects/ZyxPlot/Zyx Stories')]
}

// ── The fixture board ────────────────────────────────────────────────────────

const BOARD = 'main'

async function buildFixture(): Promise<ProjectStore> {
  const root = mkdtempSync(join(tmpdir(), 'zyx-golden-fixture-'))
  temps.push(root)
  await createProject(root)
  writeFileSync(
    join(root, 'calendars.json'),
    JSON.stringify({
      calendars: [
        { name: 'Visok', short: 'VC', start: '376640 BC', yearLength: 20 },
        { name: 'Thettana', short: 'TC', start: '210000 BC', yearLength: 1.5 }
      ]
    })
  )
  const store = new ProjectStore(root, false)
  await store.open()
  await store.loadCalendars()
  const step = async (fn: (root: string) => ReturnType<typeof api.openProject>): Promise<void> => {
    await store.mutate(fn)
    if (store.error) throw new Error(store.error)
  }
  const data = () => store.board(BOARD)!

  // Rows: two people (one with ISO dates, as StoryLine writes birthdays), a plot row, a calendar row.
  const rows: Partial<Character>[] = [
    { name: 'Ana', colour: '#cc3333', birthday: '1984-06-12', died: '2050' },
    { name: 'Ben', colour: '#3366cc', birthday: '85000 BC' },
    { name: 'Main plot', colour: '#888888', rowKind: 'plot' },
    { name: 'Eras', colour: '#996600', rowKind: 'plot', calendarRow: true }
  ]
  for (const c of rows) await step((r) => api.saveCharacter(r, BOARD, { id: '', type: 'character', ...c } as Character, true))
  const charId = (name: string): string => data().characters.find((c) => c.name === name)!.id

  // Columns: Part One (dated) and Part Two (derived from its children), and one loose column.
  for (const [label, order] of [['Part One', 0], ['Part Two', 1]] as const) {
    await step((r) => api.saveColumnGroup(r, BOARD, { id: '', type: 'colgroup', label, order }))
  }
  const groupId = (label: string): string => data().colGroups.find((g) => g.label === label)!.id
  await step((r) => api.saveColumnGroupDates(r, BOARD, groupId('Part One'), { date: '1990', end: '2000' }))
  const units: [string, string | null, Record<string, unknown> | undefined][] = [
    ['Ch 1', 'Part One', { date: '1990' }],
    ['Ch 2', 'Part One', undefined],
    ['Ch 3', 'Part Two', { date: '2010', end: '2012' }],
    ['Ch 4', 'Part Two', { date: '~2030' }],
    ['Ch 5', null, undefined]
  ]
  for (const [i, [label, group, custom]] of units.entries()) {
    const parent = group ? groupId(group) : undefined
    await step((r) => api.saveTimelineUnit(r, BOARD, { id: '', label, order: 100 + i, ...(parent ? { parent } : {}), ...(custom ? { custom } : {}) }))
  }
  const col = (label: string): string => data().timeline.find((u) => u.label === label)!.id

  // Cards, each with the dates the checks care about.
  const cards: [string, string, string, string, Pick<Note, 'date' | 'end'>][] = [
    ['Born that year', 'Ana', 'Ch 1', 'Ch 1', { date: '1984' }],
    ['Before her birth', 'Ana', 'Ch 2', 'Ch 2', { date: '1983' }],
    ['After her death', 'Ana', 'Ch 3', 'Ch 3', { date: '2051' }],
    ['A long while', 'Ana', 'Ch 4', 'Ch 4', { date: '~2030', end: '2035' }],
    ['Outside its column', 'Ben', 'Ch 3', 'Ch 3', { date: '1995' }],
    ['Before Ben', 'Ben', 'Ch 1', 'Ch 1', { date: '86000 BC' }],
    ['Long ago', 'Main plot', 'Ch 1', 'Ch 1', { date: '85000 BC' }],
    ['In Visok years', 'Main plot', 'Ch 2', 'Ch 2', { date: '14583 VC' }],
    ['Unreadable', 'Main plot', 'Ch 3', 'Ch 3', { date: 'next spring' }],
    ['Undated', 'Main plot', 'Ch 5', 'Ch 5', {}],
    ['Earlier than ch 1', 'Main plot', 'Ch 4', 'Ch 4', { date: '1950' }],
    ['The exodus', 'Eras', 'Ch 1', 'Ch 4', { date: '210000 BC', end: '2027' }],
    ['An age', 'Eras', 'Ch 2', 'Ch 3', { date: '1500', end: '1600' }]
  ]
  for (const [title, row, from, to, dates] of cards) {
    await step((r) => api.createCard(r, { boardId: BOARD, title, rowId: charId(row), colStart: col(from), colEnd: col(to) }))
    if (!dates.date) continue
    const note = data().notes.find((n) => n.title === title)!
    const full = await api.getNote(store.root, BOARD, note.id)
    await step((r) => api.saveNote(r, BOARD, { ...full, ...dates }))
  }
  return store
}

describe('month and day dates: test gate (#93)', () => {
  it('a board with year dates only is unchanged', async () => {
    const store = await buildFixture()
    await expect(projectGolden(store)).toMatchFileSnapshot(join(GOLDEN, 'year-dates-board.json'))
  })

  const local = localProjects().filter((p) => existsSync(join(p, 'project.json')))
  it.skipIf(local.length === 0).each(local)('real board %s is unchanged', async (dir) => {
    // Compared as it was when first recorded: the vault itself keeps changing.
    const frozen = join(GOLDEN, 'local', 'frozen', basename(dir))
    if (!existsSync(frozen)) cpSync(dir, frozen, { recursive: true })
    const store = await openCopy(frozen)
    await expect(projectGolden(store)).toMatchFileSnapshot(join(GOLDEN, 'local', `${basename(dir)}.json`))
    // The first copy can come from a synced drive (Google Drive) and take a while.
  }, 60_000)
})
