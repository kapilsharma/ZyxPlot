import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ProjectSnapshot } from '@shared/ipc'
import { SCHEMA_VERSION, type Board, type Note, type Place } from '@shared/types'
import { MULTI_PLACE_ICON, cardPlaceBadge, deletePlaceMessage, knownPlaceIds, placeChoices, placeIcon, placeNameProblem, placeOf, placePatch, placesOf, placeUses, sortedPlaces, togglePlace } from '@shared/places'
import { FILTER_NONE, withPlaceFilter } from '@renderer/components/board/grid-utils'
import { BoardUi } from '../../src/plugin/board/boardUi'
import { frontmatterToNote, frontmatterToPlace, noteToFrontmatter, placeToFrontmatter } from '@main/data/mappers'
import { classify } from '@main/data/watcher'
import { replyReader } from '../storyline/replies'
import { STORYLINE_DIR, hasStoryLine, storyLineSchema, walk } from './storyline-examples'

// #115: places, where cards happen.

const { handlers } = vi.hoisted(() => ({ handlers: new Map<string, (...a: unknown[]) => unknown>() }))
vi.mock('electron', () => ({ ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => handlers.set(ch, fn) }, documentSink: () => null }))

import { registerIpc } from '@main/ipc'
import { createProject, loadSnapshot } from '@main/projectService'

const place = (id: string, name: string, icon?: string): Place => ({ id, type: 'place', name, ...(icon ? { icon } : {}) })

describe('the Place filter', () => {
  const places = [place('home', 'Home'), place('office', 'Office')]
  const notes = Object.entries({ h: ['home'], o: ['office', 'home'], none: undefined, lost: ['gone'], m: undefined }).map(
    ([uid, at]) => ({ id: uid, uid, title: uid, body: '', places: at }) as Note
  )
  const board = {
    cards: ['h', 'o', 'none', 'lost', 'm'].map((n) => ({ id: n, noteUid: n, rowId: n === 'm' ? '@manuscript' : 'x', colStart: 'a', colEnd: 'a' }))
  } as unknown as Board
  const shown = (...hidden: string[]): string[] => withPlaceFilter(board, notes, places, new Set(hidden)).cards.map((c) => c.id)

  it('gives back the same board when nothing is filtered', () => {
    expect(withPlaceFilter(board, notes, places, new Set())).toBe(board)
  })

  it('hides the cards of a place, keeping a card while any of its places is ticked (#124)', () => {
    expect(shown('home')).toEqual(['o', 'none', 'lost', 'm'])
    expect(shown('office')).toEqual(['h', 'o', 'none', 'lost', 'm'])
    expect(shown('home', 'office')).toEqual(['none', 'lost', 'm'])
  })

  it('counts a place not found as No place, and never hides manuscript cards', () => {
    expect(shown(FILTER_NONE)).toEqual(['h', 'o', 'm'])
    expect(shown('home', 'office', FILTER_NONE)).toEqual(['m'])
  })

  it('forgets deleted places, and everything once no place is left', () => {
    const ui = new BoardUi()
    ui.placeFilter = new Set(['home', FILTER_NONE])
    ui.keepPlaces(['home', 'office'])
    expect([...ui.placeFilter]).toEqual(['home', FILTER_NONE])
    ui.keepPlaces(['office'])
    expect([...ui.placeFilter]).toEqual([FILTER_NONE])
    expect(ui.filterActive).toBe(true)
    ui.keepPlaces([])
    expect(ui.filterActive).toBe(false)
  })
})

describe('place names', () => {
  const places = [place('home', 'Home'), place('directors-office', "Director's office")]

  it('refuses an empty name and one already used, whatever its capitals or spaces', () => {
    expect(placeNameProblem(places, '  ')).toBe('A place needs a name.')
    expect(placeNameProblem(places, ' hOmE ')).toContain('“Home”')
    expect(placeNameProblem(places, "director's   OFFICE")).toContain("“Director's office”")
    expect(placeNameProblem(places, 'Office')).toBeNull()
  })

  it('lets a place keep its own name', () => {
    expect(placeNameProblem(places, 'HOME', 'home')).toBeNull()
    expect(placeNameProblem(places, 'Home', 'directors-office')).not.toBeNull()
  })

  it('lists places by name, and gives one without an icon 📍', () => {
    expect(sortedPlaces([place('b', 'Office'), place('a', 'Library')]).map((p) => p.name)).toEqual(['Library', 'Office'])
    expect(placeIcon(place('a', 'A'))).toBe('📍')
    expect(placeIcon(place('a', 'A', '📚'))).toBe('📚')
  })
})

describe('place files', () => {
  it('takes the id from the filename and keeps properties it does not know', () => {
    const p = frontmatterToPlace({ id: 'other', type: 'place', name: 'Library', icon: '📚', aliases: ['Stacks'] }, 'library')
    expect(p).toEqual({ id: 'library', type: 'place', name: 'Library', icon: '📚', extra: { aliases: ['Stacks'] } })
    expect(placeToFrontmatter(p)).toEqual({ id: 'library', type: 'place', name: 'Library', icon: '📚', aliases: ['Stacks'] })
  })

  it('reads an unquoted number as a name, and a missing name as the filename', () => {
    expect(frontmatterToPlace({ name: 1984 }, 'x').name).toBe('1984')
    expect(frontmatterToPlace({}, 'library').name).toBe('library')
  })

  it('a change in places/ is a change to that place', () => {
    expect(classify('places/library.md', 'change')).toEqual({ kind: 'place', id: 'library', type: 'change' })
    expect(classify('places/old/library.md', 'change')).toBeNull()
  })
})

describe('a card’s places', () => {
  const roundTrip = (data: Record<string, unknown>): Record<string, unknown> => noteToFrontmatter(frontmatterToNote(data, 'n', ''))

  it('reads a list, and keeps a second place', () => {
    expect(frontmatterToNote({ title: 'T', places: ['library', 'home'] }, 'n', '').places).toEqual(['library', 'home'])
    expect(roundTrip({ title: 'T', places: ['library', 'home'] })).toEqual({ title: 'T', places: ['library', 'home'] })
  })

  it('leaves out the key when there is none, as before', () => {
    expect(roundTrip({ title: 'T' })).toEqual({ title: 'T' })
  })

  it('keeps a value it can’t read as written', () => {
    for (const places of ['somewhere', 7, [1, 'library'], [], { a: 1 }]) {
      expect(frontmatterToNote({ title: 'T', places }, 'n', '').places).toBeUndefined()
      expect(roundTrip({ title: 'T', places })).toEqual({ title: 'T', places })
    }
  })
})

describe('setting a card’s place', () => {
  const places = [place('office', 'Office'), place('library', 'Library', '📚')]

  it('reads every place of a card, in the note’s order, each once (#124)', () => {
    expect(placesOf({ places: ['office', 'library', 'office', 'gone'] }, places).map((p) => [p.id, p.known])).toEqual([
      ['office', true],
      ['library', true],
      ['gone', false]
    ])
    expect(knownPlaceIds({ places: ['gone', 'library'] }, places)).toEqual(['library'])
    expect(placesOf(undefined, places)).toEqual([])
  })

  it('shows one place’s icon, or one 🗺️ for several, naming them all in the tip (#124)', () => {
    expect(cardPlaceBadge([])).toBeNull()
    expect(cardPlaceBadge(placesOf({ places: ['library'] }, places))).toEqual({ icon: '📚', tip: 'Place: 📚 Library' })
    expect(cardPlaceBadge(placesOf({ places: ['office', 'library'] }, places))).toEqual({ icon: MULTI_PLACE_ICON, tip: 'Places: 📍 Office, 📚 Library' })
  })

  it('adds a place picked in the menu, takes off one picked again, and No place clears them (#124)', () => {
    expect(togglePlace({}, 'office')).toEqual(['office'])
    expect(togglePlace({ places: ['office'] }, 'library')).toEqual(['office', 'library'])
    expect(togglePlace({ places: ['office', 'library'] }, 'office')).toEqual(['library'])
    expect(togglePlace({ places: ['office', 'library'] }, '')).toEqual([])
    expect(placePatch({}, [])).toEqual({ places: undefined })
    expect(placePatch({}, ['office', 'library', 'office'])).toEqual({ places: ['office', 'library'] })
  })

  it('shows the first place, and one that no longer exists', () => {
    expect(placeOf({ places: ['library', 'office'] }, places)).toEqual({ id: 'library', icon: '📚', name: 'Library', known: true })
    expect(placeOf({ places: ['gone'] }, places)).toEqual({ id: 'gone', icon: '📍', name: 'gone (not found)', known: false })
    expect(placeOf({}, places)).toBeNull()
    expect(placeOf(undefined, places)).toBeNull()
  })

  it('lists No place, then the places by name, with the card’s ticked', () => {
    expect(placeChoices({ places: ['office'] }, places)).toEqual([
      { id: '', label: 'No place', checked: false },
      { id: 'library', label: '📚 Library', checked: false },
      { id: 'office', label: '📍 Office', checked: true }
    ])
    expect(placeChoices({}, places)[0].checked).toBe(true)
    expect(placeChoices({ places: ['gone'] }, places).at(-1)).toEqual({ id: 'gone', label: 'gone (not found)', checked: true })
    // Several places: each is ticked (#124).
    expect(placeChoices({ places: ['office', 'library'] }, places).filter((c) => c.checked).map((c) => c.id)).toEqual(['library', 'office'])
  })

  it('replaces the list, and a value that couldn’t be read, but no other property', () => {
    expect(placePatch({}, 'library')).toEqual({ places: ['library'] })
    expect(placePatch({ extra: { aliases: ['x'] } }, 'library')).toEqual({ places: ['library'] })
    const note = frontmatterToNote({ title: 'T', places: 'somewhere', aliases: ['x'] }, 'n', '')
    expect(noteToFrontmatter({ ...note, ...placePatch(note, 'library') })).toEqual({ title: 'T', places: ['library'], aliases: ['x'] })
    expect(noteToFrontmatter({ ...note, ...placePatch(note, undefined) })).toEqual({ title: 'T', aliases: ['x'] })
  })
})

describe('deletePlaceMessage', () => {
  it('counts the cards, and says they stay', () => {
    const p = place('library', 'Library')
    expect(deletePlaceMessage(p, { cards: 6, boards: 2 })).toBe('6 cards on 2 boards happen in “Library”. They stay on the board, without this place. The place’s note goes to the trash.')
    expect(deletePlaceMessage(p, { cards: 1, boards: 1 })).toBe('1 card on 1 board happens in “Library”. It stays on the board, without this place. The place’s note goes to the trash.')
    expect(deletePlaceMessage(p, undefined)).toBe('No card happens in “Library”. The place’s note goes to the trash.')
  })
})

describe('saving and deleting places', () => {
  let root: string
  let asSnapshot = replyReader()
  const invoke = async <T = ProjectSnapshot>(channel: string, ...args: unknown[]): Promise<T> => asSnapshot((await handlers.get(channel)!({}, ...args)) as T)
  /** A reply must equal the project as it is on disk. */
  const inSync = async (channel: string, ...args: unknown[]): Promise<ProjectSnapshot> => {
    const s = await invoke(channel, ...args)
    expect(s).toEqual(await loadSnapshot(root))
    return s
  }
  const file = (id: string): string => join(root, 'places', `${id}.md`)
  const newPlace = (name: string, icon?: string): Place => place('', name, icon)

  beforeEach(async () => {
    root = join(mkdtempSync(join(tmpdir(), 'zyx-places-')), 'P')
    mkdirSync(root)
    await createProject(root)
    handlers.clear()
    registerIpc()
    asSnapshot = replyReader()
    await invoke('project:open', root)
  })
  afterEach(() => rmSync(join(root, '..'), { recursive: true, force: true }))

  it('makes no places folder until there is a place', () => {
    expect(existsSync(join(root, 'places'))).toBe(false)
  })

  it('creates a place, renames it without moving its file, and keeps its note and other properties', async () => {
    let s = await inSync('place:save', root, newPlace(' Reading   room ', '📚'))
    expect(s.places).toEqual([place('reading-room', 'Reading room', '📚')])

    writeFileSync(file('reading-room'), '---\nid: reading-room\ntype: place\nname: Reading room\nicon: 📚\ncssclasses: x\n---\nDusty.\n')
    s = await invoke('project:reload', root)
    expect(s.places[0].hasNote).toBe(true)
    // The form sends only what it edits: the rest comes from the file.
    s = await inSync('place:save', root, place('reading-room', 'Library'))
    expect(s.places[0]).toMatchObject({ id: 'reading-room', name: 'Library' })
    const text = readFileSync(file('reading-room'), 'utf8')
    expect(text).toContain('name: Library')
    expect(text).toContain('cssclasses: x')
    expect(text).toContain('Dusty.')
    expect(text).not.toContain('icon:')
  })

  it('refuses a name already used, and writes nothing', async () => {
    await invoke('place:save', root, newPlace('Home'))
    await invoke('place:save', root, newPlace('Office'))
    await expect(invoke('place:save', root, newPlace('home '))).rejects.toThrow('already a place called “Home”')
    await expect(invoke('place:save', root, place('office', 'HOME'))).rejects.toThrow('already a place called “Home”')
    expect((await loadSnapshot(root)).places.map((p) => p.name)).toEqual(['Home', 'Office'])
  })

  it('gives different names that make the same filename their own files', async () => {
    await invoke('place:save', root, newPlace('Café'))
    const s = await inSync('place:save', root, newPlace('Cafe'))
    expect(s.places.map((p) => p.id)).toEqual(['cafe', 'cafe-2'])
  })

  it('takes a deleted place off its cards on every board, and keeps the cards', async () => {
    await invoke('place:save', root, newPlace('Home'))
    await invoke('place:save', root, newPlace('Office'))
    await invoke('board:create', root, 'Second')
    const cardIn = async (boardId: string, title: string, places: string[]): Promise<void> => {
      await invoke('timeline:save', root, boardId, { id: '', label: `Ch ${title}`, order: 1 })
      let s = await loadSnapshot(root)
      const col = s.boards.find((b) => b.board.id === boardId)!.timeline.at(-1)!.id
      await invoke('card:create', root, { boardId, title, rowId: 'x', colStart: col, colEnd: col })
      s = await loadSnapshot(root)
      const meta = s.boards.find((b) => b.board.id === boardId)!.notes.find((n) => n.title === title)!
      const note = await invoke<Note>('note:get', root, boardId, meta.id)
      await invoke('note:save', root, boardId, { ...note, body: 'Text.', places })
    }
    await cardIn('main', 'One', ['home'])
    await cardIn('main', 'Two', ['office'])
    await cardIn('second', 'Three', ['home', 'office'])
    let s = await loadSnapshot(root)
    expect(Object.fromEntries(placeUses(s))).toEqual({ home: { cards: 2, boards: 2 }, office: { cards: 2, boards: 2 } })

    s = await inSync('place:delete', root, 'home')
    expect(existsSync(file('home'))).toBe(false)
    expect(s.places.map((p) => p.id)).toEqual(['office'])
    const placesOf = (boardId: string): Record<string, string[] | undefined> =>
      Object.fromEntries(s.boards.find((b) => b.board.id === boardId)!.notes.map((n) => [n.title, n.places]))
    expect(placesOf('main')).toEqual({ One: undefined, Two: ['office'] })
    expect(placesOf('second')).toEqual({ Three: ['office'] })
    expect(s.boards.map((b) => b.board.cards.length)).toEqual([2, 1])
    expect((await invoke<Note>('note:get', root, 'main', 'one')).body).toContain('Text.')
  })

  it('does not count manuscript cards', () => {
    const board = { cards: [{ id: 'c', noteUid: 'n', rowId: '@manuscript', colStart: 'a', colEnd: 'a' }] }
    const uses = placeUses({ boards: [{ board, notes: [{ id: 'n', uid: 'n', title: 'N', body: '', places: ['home'] }] }] } as unknown as ProjectSnapshot)
    expect(uses.size).toBe(0)
  })

  // StoryLine#256: the published site is made from the same folder.
  it.skipIf(!hasStoryLine || storyLineSchema() !== SCHEMA_VERSION)('StoryLine opens a project with places and keeps them when it saves a card', { timeout: 60_000 }, async () => {
    await invoke('place:save', root, newPlace('Home', '🏠'))
    await invoke('note:save', root, 'main', { id: '', title: 'A card', body: 'Text.', places: ['home'] })
    const theirs = join(root, '..', 'theirs')
    cpSync(root, theirs, { recursive: true })

    const at = (rel: string): string => pathToFileURL(join(STORYLINE_DIR, rel)).href
    const service = (await import(at('src/main/projectService.ts'))) as { loadSnapshot: (r: string) => Promise<ProjectSnapshot> }
    const repo = (await import(at('src/main/data/repository.ts'))) as typeof import('@main/data/repository')
    const s = await service.loadSnapshot(theirs)
    expect(s.boards[0].notes.map((n) => n.title)).toEqual(['A card'])
    await repo.writeNote(theirs, 'main', (await repo.readNote(theirs, 'main', 'a-card')).value)

    expect(walk(theirs)).toEqual(walk(root))
    for (const rel of ['places/home.md', 'boards/main/notes/a-card.md']) {
      expect(readFileSync(join(theirs, rel), 'utf8')).toBe(readFileSync(join(root, rel), 'utf8'))
    }
  })
})
