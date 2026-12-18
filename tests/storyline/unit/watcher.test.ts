// Zyx Plot: only the classify tests are kept (the ProjectWatcher class is not ported),
// and paths are '/'-separated as in the vault.
import { describe, it, expect } from 'vitest'
import { classify, folderBoard } from '@main/data/watcher'
const sep = '/'

/** Build a relative path with the OS separator. */
const p = (...segs: string[]): string => segs.join(sep)

describe('watcher classify (schema 5 layout)', () => {
  it('classifies project.json', () => {
    expect(classify('project.json', 'change')).toEqual({ kind: 'project', id: 'project', type: 'change' })
  })

  it('classifies a board file', () => {
    expect(classify(p('boards', 'main', 'board.json'), 'change')).toEqual({
      kind: 'board',
      id: 'main',
      boardId: 'main',
      type: 'change'
    })
  })

  it('classifies per-board notes / column groups / timeline, carrying the owning board (#131)', () => {
    expect(classify(p('boards', 'main', 'notes', 'experiment-mage.md'), 'add')).toEqual({
      kind: 'note',
      id: 'experiment-mage',
      boardId: 'main',
      type: 'add'
    })
    expect(classify(p('boards', 'b2', 'colgroups', 'part-one.md'), 'change')).toEqual({
      kind: 'colgroup',
      id: 'part-one',
      boardId: 'b2',
      type: 'change'
    })
    expect(classify(p('boards', 'b2', 'timeline', 'ch1.md'), 'change')).toMatchObject({
      kind: 'timeline',
      id: 'ch1',
      boardId: 'b2'
    })
  })

  // Schema 5 (Zyx Plot #83, #86): the pool and the trees are the project's, so no board.
  it('classifies a project character, with no board', () => {
    expect(classify(p('characters', 'wolf.md'), 'unlink')).toEqual({ kind: 'character', id: 'wolf', type: 'unlink' })
    // The schema 4 place is not a character any more.
    expect(classify(p('boards', 'main', 'characters', 'wolf.md'), 'unlink')).toBeNull()
  })

  it('classifies a family-tree file, with no board', () => {
    expect(classify(p('views', 'ashvale-side.json'), 'change')).toEqual({
      kind: 'view',
      id: 'ashvale-side',
      type: 'change'
    })
    // Views are JSON, not markdown — the wrong extension is not a view.
    expect(classify(p('views', 'notes.md'), 'change')).toBeNull()
    expect(classify(p('boards', 'main', 'views', 'ashvale-side.json'), 'change')).toBeNull()
  })

  it('treats the whole characters or views folder changing as every board changing', () => {
    expect(folderBoard('characters')).toBe('*')
    expect(folderBoard('views')).toBe('*')
    expect(folderBoard(p('boards', 'main'))).toBe('main')
    expect(folderBoard('notes')).toBeNull()
  })

  it('ignores backup folders and unrelated paths', () => {
    expect(classify(p('.zn-story-line-backup-v2', 'boards', 'main', 'notes', 'x.md'), 'add')).toBeNull()
    expect(classify(p('boards', '.hidden', 'board.json'), 'add')).toBeNull()
    expect(classify(p('boards', 'main'), 'add')).toBeNull()
    expect(classify('random.txt', 'add')).toBeNull()
  })
})
