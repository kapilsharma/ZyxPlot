import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FREE_MS, OpenProjects, type Held } from '../../src/plugin/openProjects'

/** #163: several projects open at once, one store each (epic #161). */

class FakeStore implements Held {
  disposed = false
  constructor(readonly root: string) {}
  dispose(): void {
    this.disposed = true
  }
}

let shown: Set<string>
let released: string[]
let projects: OpenProjects<FakeStore>

beforeEach(() => {
  vi.useFakeTimers()
  shown = new Set()
  released = []
  projects = new OpenProjects<FakeStore>(
    (root) => shown.has(root),
    (store) => released.push(store.root)
  )
})

afterEach(() => {
  projects.dispose()
  vi.useRealTimers()
})

/** Add stores and let their grace period pass. */
function open(...roots: string[]): FakeStore[] {
  const stores = roots.map((r) => new FakeStore(r))
  for (const s of stores) {
    shown.add(s.root)
    projects.add(s)
  }
  vi.advanceTimersByTime(FREE_MS)
  return stores
}

describe('holding several projects', () => {
  it('opening another project keeps the first open', () => {
    const [a, b] = open('Books/A', 'Books/B')
    expect(projects.get('Books/A')).toBe(a)
    expect(projects.get('Books/B')).toBe(b)
    expect(a.disposed).toBe(false)
  })

  it('finds a store by any spelling of its root', () => {
    const [a] = open('Books/A')
    expect(projects.get('Books/A/')).toBe(a)
    expect(projects.get('Books\\A')).toBe(a)
  })
})

describe('vault events go to the project that holds the path', () => {
  it('to each its own', () => {
    const [a, b] = open('Books/A', 'Books/B')
    expect(projects.owner('Books/A/boards/main/notes/x.md')).toEqual({ store: a, rel: 'boards/main/notes/x.md' })
    expect(projects.owner('Books/B/project.json')).toEqual({ store: b, rel: 'project.json' })
  })

  it('nothing for a path in no open project, or a folder that only starts the same', () => {
    open('Books/A')
    expect(projects.owner('Elsewhere/note.md')).toBeNull()
    expect(projects.owner('Books/AB/project.json')).toBeNull()
  })

  it('a project inside another\'s folder gets its own paths; the outer one the rest', () => {
    const [outer, inner] = open('World', 'World/Side Story')
    expect(projects.owner('World/Side Story/boards/b/board.json')).toEqual({ store: inner, rel: 'boards/b/board.json' })
    expect(projects.owner('World/characters/x.md')).toEqual({ store: outer, rel: 'characters/x.md' })
  })

  it('a project at the vault root holds every path no other project does', () => {
    const [vault, a] = open('', 'Books/A')
    expect(projects.owner('Books/A/project.json')?.store).toBe(a)
    expect(projects.owner('characters/x.md')).toEqual({ store: vault, rel: 'characters/x.md' })
  })
})

describe('which project a command acts on (#164)', () => {
  it('the active tab\'s project first', () => {
    const [a] = open('Books/A', 'Books/B')
    expect(projects.front('Books/A', null, 'Books/B')).toBe(a)
  })

  it('then the project holding the note in the active tab', () => {
    const [, b] = open('Books/A', 'Books/B')
    expect(projects.front(null, 'Books/B/boards/main/notes/scene.md', 'Books/A')).toBe(b)
  })

  it('then the project whose tab was last active', () => {
    const [a] = open('Books/A', 'Books/B')
    expect(projects.front(null, 'Elsewhere/diary.md', 'Books/A')).toBe(a)
  })

  it('then the one opened last; a tab of a project not open does not count', () => {
    const [, b] = open('Books/A', 'Books/B')
    expect(projects.front('Books/C', null, null)).toBe(b)
  })

  it('none when no project is open', () => {
    expect(projects.front('Books/A', 'Books/A/x.md', 'Books/A')).toBeNull()
  })
})

describe('freeing a project after its last tab closes', () => {
  it('a few seconds after, not at once', () => {
    const [a, b] = open('Books/A', 'Books/B')
    shown.delete('Books/A')
    projects.sweepSoon()
    vi.advanceTimersByTime(FREE_MS - 1)
    expect(projects.get('Books/A')).toBe(a)
    vi.advanceTimersByTime(1)
    expect(projects.get('Books/A')).toBeNull()
    expect(a.disposed).toBe(true)
    expect(released).toEqual(['Books/A'])
    // The other keeps working.
    expect(projects.get('Books/B')).toBe(b)
    expect(b.disposed).toBe(false)
  })

  it('closing one tab and opening another of the same project keeps it', () => {
    const [a] = open('Books/A')
    shown.delete('Books/A')
    projects.sweepSoon()
    vi.advanceTimersByTime(FREE_MS / 2)
    shown.add('Books/A')
    projects.sweepSoon()
    vi.advanceTimersByTime(FREE_MS * 2)
    expect(projects.get('Books/A')).toBe(a)
    expect(released).toEqual([])
  })

  it('a project just opened is not freed before its tab appears', () => {
    const a = new FakeStore('Books/A')
    projects.add(a) // no tab yet
    projects.sweep()
    expect(projects.get('Books/A')).toBe(a)
    shown.add('Books/A') // its tab arrives
    vi.advanceTimersByTime(FREE_MS * 2)
    expect(projects.get('Books/A')).toBe(a)
  })

  it('one opened that no tab ever shows is let go', () => {
    projects.add(new FakeStore('Books/A'))
    vi.advanceTimersByTime(FREE_MS * 3)
    expect(projects.get('Books/A')).toBeNull()
    expect(released).toEqual(['Books/A'])
  })

  it('free() lets go at once (a moved folder)', () => {
    const [a] = open('Books/A')
    projects.free('Books/A/')
    expect(a.disposed).toBe(true)
    expect(released).toEqual(['Books/A'])
    projects.free('Books/A') // already gone: nothing
    expect(released).toEqual(['Books/A'])
  })

  it('unloading disposes every store without releasing any', () => {
    const [a, b] = open('Books/A', 'Books/B')
    projects.dispose()
    expect([a.disposed, b.disposed]).toEqual([true, true])
    expect(released).toEqual([])
    expect(projects.all()).toEqual([])
  })
})
