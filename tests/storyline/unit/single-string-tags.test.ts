import { describe, it, expect } from 'vitest'
import {
  frontmatterToNote,
  noteToFrontmatter,
  frontmatterToCharacter,
  frontmatterToTimelineUnit
} from '@main/data/mappers'

/**
 * Issue #228: `tags: draft` (a bare string, as Obsidian allows) is read as a
 * one-item list instead of being ignored and deleted on the next save.
 */
describe('a single-string list field is a one-item list', () => {
  it('reads `tags: draft` on a note and writes it back as a list', () => {
    const note = frontmatterToNote({ title: 'T', tags: 'draft', boards: 'main' }, 'n', '')
    expect(note.tags).toEqual(['draft'])
    expect(note.boards).toEqual(['main'])
    const fm = noteToFrontmatter(note)
    expect(fm.tags).toEqual(['draft'])
    expect(fm.boards).toEqual(['main'])
  })

  it('keeps the tag through a status change', () => {
    const note = frontmatterToNote({ uid: 'n_12345678', title: 'T', tags: 'draft' }, 'n', '')
    expect(noteToFrontmatter({ ...note, status: 'done' }).tags).toEqual(['draft'])
  })

  it('trims the string and ignores a blank one', () => {
    expect(frontmatterToNote({ title: 'T', tags: '  draft ' }, 'n', '').tags).toEqual(['draft'])
    expect(frontmatterToNote({ title: 'T', tags: '   ' }, 'n', '').tags).toBeUndefined()
  })

  it('works for character and timeline tags too', () => {
    expect(frontmatterToCharacter({ name: 'K', tags: 'vampire' }, 'k').tags).toEqual(['vampire'])
    expect(frontmatterToTimelineUnit({ label: 'X', tags: 'act-1' }, 'x').tags).toEqual(['act-1'])
  })

  it('reads a list exactly as before', () => {
    expect(frontmatterToNote({ title: 'T', tags: ['a', 'b'] }, 'n', '').tags).toEqual(['a', 'b'])
  })
})
