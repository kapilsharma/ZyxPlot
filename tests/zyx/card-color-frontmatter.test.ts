import { describe, expect, it } from 'vitest'
import { frontmatterToNote, noteToFrontmatter } from '@main/data/mappers'
import { parseFrontmatter, serializeFrontmatter } from '@main/data/frontmatter'

/** A card's background colour (#38): the note's `color:` property. */
describe('color frontmatter', () => {
  it('reads and writes it, trimmed', () => {
    const note = frontmatterToNote({ uid: 'n_1', title: 'T', color: ' blue ' }, 't', '')
    expect(note.color).toBe('blue')
    expect(noteToFrontmatter(note)).toMatchObject({ color: 'blue' })
    expect(note.extra).toBeUndefined()
  })

  it('keeps a value that isn’t a colour as written, so nothing is lost', () => {
    const note = frontmatterToNote({ uid: 'n_1', title: 'T', color: 'teal-ish' }, 't', '')
    expect(noteToFrontmatter(note)).toMatchObject({ color: 'teal-ish' })
  })

  it('keeps the digits of an unquoted number', () => {
    expect(frontmatterToNote({ uid: 'n_1', title: 'T', color: 112233 }, 't', '').color).toBe('112233')
  })

  it('treats absent or blank as no colour, and writes nothing', () => {
    for (const color of [undefined, '', '   ', null]) expect(frontmatterToNote({ uid: 'n_1', title: 'T', color }, 't', '').color).toBeUndefined()
    expect('color' in noteToFrontmatter({ id: 't', title: 'T', color: ' ', body: '' })).toBe(false)
  })

  it('survives a full file round trip, a hex value quoted so YAML doesn’t take it for a comment', () => {
    const raw = serializeFrontmatter(noteToFrontmatter({ id: 't', title: 'T', color: '#ff8800', body: '' }), 'Body')
    expect(raw).toMatch(/color: ['"]#ff8800['"]/)
    const { data, body } = parseFrontmatter(raw)
    expect(frontmatterToNote(data, 't', body).color).toBe('#ff8800')
  })
})
