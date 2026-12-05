import { describe, it, expect } from 'vitest'
import { classifyLink } from '../../src/plugin/linkTarget'

const NOTES = 'Stories/dracula/boards/main/notes'
const IDS = ['lucy-dies', 'harker-escapes']

describe('classifyLink (Issue #3)', () => {
  it('a card note on the same board opens as a card note', () => {
    expect(classifyLink(`${NOTES}/lucy-dies.md`, '', NOTES, IDS)).toEqual({ kind: 'card', noteId: 'lucy-dies' })
  })

  it('accepts the notes folder with a trailing slash', () => {
    expect(classifyLink(`${NOTES}/lucy-dies.md`, '', `${NOTES}/`, IDS)).toEqual({ kind: 'card', noteId: 'lucy-dies' })
  })

  it('a link to a heading in a card note opens the file, so it can jump to the heading', () => {
    expect(classifyLink(`${NOTES}/lucy-dies.md`, '#The end', NOTES, IDS)).toEqual({
      kind: 'file',
      path: `${NOTES}/lucy-dies.md`,
      subpath: '#The end'
    })
  })

  it('a character, a column or a note outside the project opens as a file', () => {
    for (const path of ['Stories/dracula/boards/main/characters/mina.md', 'Daily/2026-12-05.md']) {
      expect(classifyLink(path, '', NOTES, IDS)).toEqual({ kind: 'file', path, subpath: '' })
    }
  })

  it('a note in the folder that the board does not know (or in a subfolder) opens as a file', () => {
    expect(classifyLink(`${NOTES}/stray.md`, '', NOTES, IDS).kind).toBe('file')
    expect(classifyLink(`${NOTES}/old/lucy-dies.md`, '', NOTES, IDS).kind).toBe('file')
  })

  it('a card note on another board opens as a file', () => {
    expect(classifyLink('Stories/dracula/boards/other/notes/lucy-dies.md', '', NOTES, IDS).kind).toBe('file')
  })

  it('a link that resolves to nothing is missing', () => {
    expect(classifyLink(null, '', NOTES, IDS)).toEqual({ kind: 'missing' })
  })
})
