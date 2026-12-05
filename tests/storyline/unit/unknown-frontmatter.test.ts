import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { promises as fs } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import {
  frontmatterToNote,
  noteToFrontmatter,
  frontmatterToColumnGroup,
  columnGroupToFrontmatter
} from '@main/data/mappers'
import {
  ensureBoardDirs,
  readNote,
  writeNote,
  readColumnGroup,
  writeColumnGroup
} from '@main/data/repository'

/**
 * Issue #227: notes and column groups keep the frontmatter keys StoryLine
 * doesn't know (`aliases`, `cssclasses`, a property added in Obsidian) instead
 * of deleting them on the next save.
 */

describe('note mapper keeps unknown keys', () => {
  it('reads them into `extra` and writes them back after the known keys', () => {
    const data = {
      uid: 'n_12345678',
      title: 'Lucy',
      aliases: ['Lucy W'],
      cssclasses: ['wide'],
      status: 'draft',
      rating: { plot: 4, prose: 3 }
    }
    const note = frontmatterToNote(data, 'lucy', '')
    expect(note.extra).toEqual({ aliases: ['Lucy W'], cssclasses: ['wide'], rating: { plot: 4, prose: 3 } })

    const fm = noteToFrontmatter(note)
    expect(fm).toEqual(data)
    // Known keys first, in StoryLine's order; the author's keys after them, in theirs.
    expect(Object.keys(fm)).toEqual(['uid', 'title', 'status', 'aliases', 'cssclasses', 'rating'])
  })

  it('leaves `extra` absent when there is nothing unknown', () => {
    expect(frontmatterToNote({ title: 'T', tags: ['a'] }, 'n', '').extra).toBeUndefined()
  })

  it('never lets `extra` override a known key', () => {
    const fm = noteToFrontmatter({ id: 'n', title: 'Real', body: '', extra: { title: 'Fake', mood: 'dark' } })
    expect(fm.title).toBe('Real')
    expect(fm.mood).toBe('dark')
  })

  it('still drops a known key whose value StoryLine cannot read', () => {
    // `image` must be a board asset; a URL is ignored on read, as before #227.
    const note = frontmatterToNote({ title: 'T', image: 'https://example.com/x.png' }, 'n', '')
    expect(note.image).toBeUndefined()
    expect(note.extra).toBeUndefined()
    expect(noteToFrontmatter(note)).not.toHaveProperty('image')
  })
})

describe('column group mapper keeps unknown keys', () => {
  it('round-trips them after the known keys', () => {
    const data = { id: 'act-1', type: 'colgroup', label: 'Act 1', order: 1, aliases: ['Opening'], publish: false }
    const group = frontmatterToColumnGroup(data, 'act-1')
    expect(group.extra).toEqual({ aliases: ['Opening'], publish: false })
    const fm = columnGroupToFrontmatter(group)
    expect(fm).toEqual(data)
    expect(Object.keys(fm)).toEqual(['id', 'type', 'label', 'order', 'aliases', 'publish'])
  })
})

describe('unknown keys survive a save on disk', () => {
  let root: string
  const BID = 'main'

  beforeEach(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'zn-story-line-extra-'))
    await ensureBoardDirs(root, BID)
  })
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })

  it('a status change keeps a note’s aliases (the steps in the issue)', async () => {
    const path = join(root, 'boards', BID, 'notes', 'lucy.md')
    await fs.writeFile(
      path,
      '---\nuid: n_12345678\ntitle: Lucy\naliases:\n  - Lucy W\ncssclasses:\n  - wide\n---\n\nShe writes to Mina.\n'
    )
    const { value } = await readNote(root, BID, 'lucy')
    await writeNote(root, BID, { ...value, status: 'done' })

    const text = await fs.readFile(path, 'utf8')
    expect(text).toContain('status: done')
    expect(text).toContain('aliases:\n  - Lucy W')
    expect(text).toContain('cssclasses:\n  - wide')
    expect(text).toContain('She writes to Mina.')
  })

  it('renaming a group keeps its unknown keys, even from a freshly built group', async () => {
    const path = join(root, 'boards', BID, 'colgroups', 'act-1.md')
    await fs.mkdir(join(root, 'boards', BID, 'colgroups'), { recursive: true })
    await fs.writeFile(path, '---\nid: act-1\ntype: colgroup\nlabel: Act 1\norder: 1\npublish: false\n---\n\nThe setup.\n')

    // The group form sends a new object with no `extra`, as ColumnGroupForm does.
    await writeColumnGroup(root, BID, { id: 'act-1', type: 'colgroup', label: 'Act One', order: 1 })

    const { value } = await readColumnGroup(root, BID, 'act-1')
    expect(value.label).toBe('Act One')
    expect(value.extra).toEqual({ publish: false })
    expect(await fs.readFile(path, 'utf8')).toContain('The setup.')
  })

  it('a new group starts with no extra keys', async () => {
    await writeColumnGroup(root, BID, { id: 'act-2', type: 'colgroup', label: 'Act 2', order: 2 })
    expect((await readColumnGroup(root, BID, 'act-2')).value.extra).toBeUndefined()
  })
})
