// Zyx Plot: only the classify tests are kept (the ProjectWatcher class is not ported),
// and paths are '/'-separated as in the vault.
import { describe, it, expect } from 'vitest'
import { classify } from '@main/data/watcher'
const sep = '/'

/** Build a relative path with the OS separator. */
const p = (...segs: string[]): string => segs.join(sep)

describe('watcher classify (per-board layout since v0.2.0)', () => {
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

  it('classifies per-board notes / characters / timeline, carrying the owning board (#131)', () => {
    expect(classify(p('boards', 'main', 'notes', 'experiment-mage.md'), 'add')).toEqual({
      kind: 'note',
      id: 'experiment-mage',
      boardId: 'main',
      type: 'add'
    })
    expect(classify(p('boards', 'main', 'characters', 'wolf.md'), 'unlink')).toMatchObject({
      kind: 'character',
      id: 'wolf',
      boardId: 'main'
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

  it('classifies a family-tree view file (v0.6.0)', () => {
    expect(classify(p('boards', 'main', 'views', 'ashvale-side.json'), 'change')).toEqual({
      kind: 'view',
      id: 'ashvale-side',
      boardId: 'main',
      type: 'change'
    })
    // Views are JSON, not markdown — the wrong extension is not a view.
    expect(classify(p('boards', 'main', 'views', 'notes.md'), 'change')).toBeNull()
  })

  it('ignores backup folders and unrelated paths', () => {
    expect(classify(p('.zn-story-line-backup-v2', 'boards', 'main', 'notes', 'x.md'), 'add')).toBeNull()
    expect(classify(p('boards', '.hidden', 'board.json'), 'add')).toBeNull()
    expect(classify(p('boards', 'main'), 'add')).toBeNull()
    expect(classify('random.txt', 'add')).toBeNull()
  })
})
