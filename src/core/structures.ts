/**
 * The built-in story structures (Zyx Plot #139, #140) and placing their beats
 * on a board for the first time.
 *
 * A structure is data: acts, then beats, each beat with its usual place in the
 * book as a share of it (`at`, percent). Choosing one copies it into the board
 * (`BoardStructure` in `@shared/structure`) with every beat spread over the
 * board's columns by that share. It is only a first guess: from then on the
 * beats are the author's to move, and the board keeps them as left.
 *
 * Beat names are the usual terms. The hints are our own words.
 */
import type { Board } from '@shared/types'
import { isPlaced, shownStructure, type BoardStructure, type StructureBeat } from '@shared/structure'

/** A beat of a built-in structure: where it usually falls, in % of the book. */
export interface TemplateBeat {
  id: string
  label: string
  act: string
  hint: string
  /** `[from, to]` in % of the book; `from === to` is a moment (Catalyst at 10%). */
  at: [number, number]
}

export interface StructureTemplate {
  id: string
  name: string
  acts: { id: string; label: string }[]
  beats: TemplateBeat[]
}

const beat = (id: string, label: string, act: string, at: [number, number], hint: string): TemplateBeat => ({ id, label, act, at, hint })

/**
 * Vogler's twelve stages (Campbell's journey has seventeen), in three acts
 * at the usual 25 / 50 / 25 split: five stages share the first quarter, four
 * the middle half, three the last quarter.
 */
const HEROS_JOURNEY: StructureTemplate = {
  id: 'heros-journey',
  name: "Hero's Journey (12 stages)",
  acts: [
    { id: 'departure', label: 'Departure' },
    { id: 'initiation', label: 'Initiation' },
    { id: 'return', label: 'Return' }
  ],
  beats: [
    beat('ordinary-world', 'Ordinary World', 'departure', [0, 5], 'The hero’s everyday life, and what is missing or wrong in it.'),
    beat('call-to-adventure', 'Call to Adventure', 'departure', [5, 10], 'Something breaks into that life and asks the hero to act.'),
    beat('refusal-of-the-call', 'Refusal of the Call', 'departure', [10, 15], 'Fear or doubt holds the hero back, and the cost of going shows.'),
    beat('meeting-the-mentor', 'Meeting the Mentor', 'departure', [15, 20], 'Someone gives advice, training or a gift that makes the step possible.'),
    beat('crossing-the-threshold', 'Crossing the Threshold', 'departure', [20, 25], 'The hero commits and enters the unfamiliar world; there is no easy way back.'),
    beat('tests-allies-enemies', 'Tests, Allies and Enemies', 'initiation', [25, 37.5], 'The hero learns how the new world works and who is friend or foe.'),
    beat('approach', 'Approach to the Inmost Cave', 'initiation', [37.5, 50], 'Preparing for the central danger; tension and doubt grow.'),
    beat('ordeal', 'The Ordeal', 'initiation', [50, 62.5], 'The biggest test so far: the hero faces death, real or symbolic, and comes through changed.'),
    beat('reward', 'Reward', 'initiation', [62.5, 75], 'The hero takes what was won, an object, knowledge or a bond, and feels the change.'),
    beat('road-back', 'The Road Back', 'return', [75, 83], 'The hero heads home, often chased by the consequences of the ordeal.'),
    beat('resurrection', 'Resurrection', 'return', [83, 92], 'A final, hardest test proves the hero has truly changed.'),
    beat('return-with-elixir', 'Return with the Elixir', 'return', [92, 100], 'Home again, the hero brings back something that heals or changes the ordinary world.')
  ]
}

/** The fifteen beats, with the usual positions, in four acts (1, 2A, 2B, 3). */
const SAVE_THE_CAT: StructureTemplate = {
  id: 'save-the-cat',
  name: 'Save the Cat (15 beats)',
  acts: [
    { id: 'act-1', label: 'Act 1' },
    { id: 'act-2a', label: 'Act 2A' },
    { id: 'act-2b', label: 'Act 2B' },
    { id: 'act-3', label: 'Act 3' }
  ],
  beats: [
    beat('opening-image', 'Opening Image', 'act-1', [0, 1], 'A snapshot of the hero and their world before anything changes.'),
    beat('theme-stated', 'Theme Stated', 'act-1', [5, 5], 'Someone hints at the lesson the hero will have to learn, usually unnoticed.'),
    beat('set-up', 'Set-up', 'act-1', [1, 10], 'The hero’s life, the people in it, and what needs fixing.'),
    beat('catalyst', 'Catalyst', 'act-1', [10, 10], 'The event that knocks the hero’s life off course.'),
    beat('debate', 'Debate', 'act-1', [10, 20], 'The hero hesitates and weighs whether to go.'),
    beat('break-into-two', 'Break into Two', 'act-2a', [20, 20], 'The hero chooses to act and steps into a new situation.'),
    beat('b-story', 'B Story', 'act-2a', [22, 22], 'A new relationship begins that will carry the theme.'),
    beat('fun-and-games', 'Fun and Games', 'act-2a', [20, 50], 'The promise of the premise: the hero explores the new world, winning or failing.'),
    beat('midpoint', 'Midpoint', 'act-2a', [50, 50], 'A false win or a false loss raises the stakes.'),
    beat('bad-guys-close-in', 'Bad Guys Close In', 'act-2b', [50, 75], 'Pressure builds from outside and doubt from inside.'),
    beat('all-is-lost', 'All Is Lost', 'act-2b', [75, 75], 'The lowest point: something or someone is lost.'),
    beat('dark-night', 'Dark Night of the Soul', 'act-2b', [75, 80], 'The hero takes in the loss and finally sees what must change.'),
    beat('break-into-three', 'Break into Three', 'act-3', [80, 80], 'With that insight, the hero finds the way forward.'),
    beat('finale', 'Finale', 'act-3', [80, 99], 'The hero acts on the lesson and resolves the main problem.'),
    beat('final-image', 'Final Image', 'act-3', [99, 100], 'A mirror of the opening image, showing how much has changed.')
  ]
}

/** The built-in structures, in the order the Structure dropdown lists them (after None). */
export const STRUCTURE_TEMPLATES: StructureTemplate[] = [HEROS_JOURNEY, SAVE_THE_CAT]

export function structureTemplate(id: string): StructureTemplate | undefined {
  return STRUCTURE_TEMPLATES.find((t) => t.id === id)
}

/**
 * The columns a share of the book falls on, whole columns, for `count` columns:
 * the column holding `from`, to the column holding the last bit before `to`.
 * A moment (`from === to`) is the one column it falls in.
 */
export function columnsFor(at: [number, number], count: number): [number, number] {
  const clamp = (i: number): number => Math.max(0, Math.min(count - 1, i))
  const first = clamp(Math.floor((at[0] / 100) * count))
  const last = at[1] > at[0] ? clamp(Math.ceil((at[1] / 100) * count) - 1) : first
  return [first, Math.max(first, last)]
}

/**
 * The template's beats spread over `columnIds` (the board's full column order,
 * as `orderedColumnIds` gives it), each covering whole columns. With no columns,
 * every beat is unplaced.
 */
export function spreadBeats(template: StructureTemplate, columnIds: string[]): StructureBeat[] {
  return template.beats.map((b) => {
    const base: StructureBeat = { id: b.id, label: b.label, act: b.act, hint: b.hint }
    if (columnIds.length === 0) return base
    const [first, last] = columnsFor(b.at, columnIds.length)
    return { ...base, colStart: columnIds[first], colEnd: columnIds[last] }
  })
}

/** A built-in structure as a board saves it the first time it is chosen there. */
export function structureFromTemplate(template: StructureTemplate, columnIds: string[]): BoardStructure {
  return {
    id: template.id,
    name: template.name,
    acts: template.acts.map((a) => ({ ...a })),
    beats: spreadBeats(template, columnIds)
  }
}

/**
 * **Spread beats** on a structure the board already has: every beat placed
 * afresh by its usual share, keeping the author's labels and hints. A beat the
 * template doesn't know (none yet, but a hand-edited file may have one) keeps
 * its place.
 */
export function respreadStructure(structure: BoardStructure, columnIds: string[]): BoardStructure {
  return respread(structure, columnIds)
}

/**
 * Whether any beat sits elsewhere than **Spread beats** would put it: moved by
 * hand, or placed before columns were added. Only then does Spread beats ask
 * first (#142).
 */
export function beatsMovedByHand(structure: BoardStructure, columnIds: string[]): boolean {
  const fresh = respread(structure, columnIds)
  const at = (b: StructureBeat): string => (isPlaced(b) ? `${b.colStart}|${b.colEnd}|${b.startAt ?? 0}|${b.endAt ?? 100}` : '')
  return structure.beats.some((b, i) => at(b) !== at(fresh.beats[i]))
}

// ── Choosing a structure (#143) ──────────────────────────────────────────────

/**
 * The board showing structure `id`, or None for null. A structure the board
 * has used before comes back as it was left; one used here for the first time
 * is spread over `columnIds`. Nothing saved is ever dropped, so switching away
 * and back loses nothing. An id that is neither saved nor built in changes nothing.
 */
export function withStructureChosen(board: Board, id: string | null, columnIds: string[]): Board {
  if (id === null) {
    const { structure: _shown, ...rest } = board
    return rest
  }
  if (board.structures?.some((s) => s.id === id)) return { ...board, structure: id }
  const template = structureTemplate(id)
  if (!template) return board
  return { ...board, structure: id, structures: [...(board.structures ?? []), structureFromTemplate(template, columnIds)] }
}

/**
 * **Reset**: forget what was done to structure `id` on this board. Shown, it is
 * spread afresh now; not shown, its saved copy is dropped, so it is spread
 * afresh when next chosen. Only built-in structures can be reset; other ids
 * are left as they are.
 */
export function withStructureReset(board: Board, id: string, columnIds: string[]): Board {
  const template = structureTemplate(id)
  if (!template || !board.structures?.some((s) => s.id === id)) return board
  if (board.structure === id) {
    return { ...board, structures: board.structures.map((s) => (s.id === id ? structureFromTemplate(template, columnIds) : s)) }
  }
  const structures = board.structures.filter((s) => s.id !== id)
  const { structures: _old, ...rest } = board
  return structures.length > 0 ? { ...rest, structures } : rest
}

/** One choice of the Structure dropdown. */
export interface StructureChoice {
  /** A structure id; '' is None. */
  value: string
  label: string
  /** The board already has this one, with its own changes: switching back brings them back. */
  saved: boolean
}

/**
 * The Structure dropdown (#143): None, the built-in structures, then any other
 * structure saved on the board (one written by hand), so it can be chosen again.
 */
export function structureChoices(board: Pick<Board, 'structures'> | null): StructureChoice[] {
  const saved = new Set((board?.structures ?? []).map((s) => s.id))
  const out: StructureChoice[] = [{ value: '', label: 'None', saved: false }]
  for (const t of STRUCTURE_TEMPLATES) out.push({ value: t.id, label: t.name, saved: saved.has(t.id) })
  for (const s of board?.structures ?? []) if (!structureTemplate(s.id)) out.push({ value: s.id, label: s.name, saved: true })
  return out
}

/** A dropdown label: the name, and " · your changes kept" for one the board has used. */
export function structureChoiceLabel(c: StructureChoice): string {
  return c.saved ? `${c.label} · your changes kept` : c.label
}

/**
 * The boards a new project default can be offered to (#147): those that have
 * never had a structure. A board that shows one keeps it, and one that went back
 * to None after using one (it still has saved `structures`) chose that.
 */
export function boardsWithoutStructure(boards: Board[]): Board[] {
  return boards.filter((b) => !b.structure && !(b.structures && b.structures.length > 0))
}

/** The project's default structure, when it is one Zyx Plot knows; otherwise None. */
export function defaultStructureOf(project: { defaultStructure?: string } | null | undefined): string | null {
  const id = project?.defaultStructure
  return id && structureTemplate(id) ? id : null
}

// ── Editing beats on a board (#142) ─────────────────────────────────────────

/** The board with its shown structure replaced by `next`. Unchanged when none is shown. */
export function withShownStructure(board: Board, next: BoardStructure): Board {
  if (!shownStructure(board)) return board
  return { ...board, structures: (board.structures ?? []).map((s) => (s.id === board.structure ? next : s)) }
}

/** The board with one beat of its shown structure changed by `edit`. */
export function withBeat(board: Board, beatId: string, edit: (beat: StructureBeat) => StructureBeat): Board {
  const s = shownStructure(board)
  if (!s) return board
  return withShownStructure(board, { ...s, beats: s.beats.map((b) => (b.id === beatId ? edit(b) : b)) })
}

/** The beat taken off the board: no columns, no insets. **Remove from row**. */
export function unplacedBeat(beat: StructureBeat): StructureBeat {
  const { colStart: _s, colEnd: _e, startAt: _a, endAt: _b, ...rest } = beat
  return rest
}

/**
 * The beat put back on the board where it usually falls (**Place beat…**), on
 * whole columns. A beat the built-in structures don't know goes on the first
 * column. Unchanged on a board with no columns.
 */
export function placedBeat(structureId: string, beat: StructureBeat, columnIds: string[]): StructureBeat {
  if (columnIds.length === 0) return beat
  const known = structureTemplate(structureId)?.beats.find((b) => b.id === beat.id)
  const [first, last] = known ? columnsFor(known.at, columnIds.length) : [0, 0]
  return { ...unplacedBeat(beat), colStart: columnIds[first], colEnd: columnIds[last] }
}

/** The beat renamed; a blank name keeps the old one. */
export function renamedBeat(beat: StructureBeat, label: string): StructureBeat {
  const clean = label.trim()
  return clean ? { ...beat, label: clean } : beat
}

/** The beat with a new hint; a blank one removes it. */
export function withHint(beat: StructureBeat, hint: string): StructureBeat {
  const { hint: _old, ...rest } = beat
  const clean = hint.trim()
  return clean ? { ...rest, hint: clean } : rest
}

/** The beats not on the board, in story order: what **Place beat…** offers. */
export function unplacedBeats(structure: BoardStructure, columnIds: string[]): StructureBeat[] {
  const known = new Set(columnIds)
  return structure.beats.filter((b) => !isPlaced(b) || !known.has(b.colStart) || !known.has(b.colEnd))
}

function respread(structure: BoardStructure, columnIds: string[]): BoardStructure {
  const template = structureTemplate(structure.id)
  if (!template) return structure
  const fresh = new Map(spreadBeats(template, columnIds).map((b) => [b.id, b]))
  return {
    ...structure,
    beats: structure.beats.map((b) => {
      const f = fresh.get(b.id)
      if (!f) return b
      const { colStart: _s, colEnd: _e, startAt: _a, endAt: _b, ...rest } = b
      return f.colStart !== undefined ? { ...rest, colStart: f.colStart, colEnd: f.colEnd } : rest
    })
  }
}
