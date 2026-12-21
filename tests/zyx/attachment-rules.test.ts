import { describe, it, expect } from 'vitest'
import { assetMarkdown, boardOfPath, pastedFileName } from '../../src/plugin/attachmentRules'

describe('boardOfPath (Issue #4)', () => {
  it('finds the project and board of a card note', () => {
    expect(boardOfPath('Stories/dracula/boards/main/notes/lucy-dies.md')).toEqual({ root: 'Stories/dracula', boardId: 'main' })
  })

  it('works for columns and column groups too', () => {
    for (const folder of ['timeline', 'colgroups']) {
      expect(boardOfPath(`P/boards/b1/${folder}/x.md`)).toEqual({ root: 'P', boardId: 'b1' })
    }
  })

  // Schema 5 (Zyx Plot #83): a character is the project's, so it has no board.
  it('finds the project of a character, with no board', () => {
    expect(boardOfPath('P/characters/mina.md')).toEqual({ root: 'P', boardId: '' })
    expect(boardOfPath('characters/mina.md')).toEqual({ root: '', boardId: '' })
    expect(boardOfPath('P/places/library.md')).toEqual({ root: 'P', boardId: '' })
  })

  it('handles a project at the vault root', () => {
    expect(boardOfPath('boards/main/notes/a.md')).toEqual({ root: '', boardId: 'main' })
  })

  it('ignores notes that are not in a board folder', () => {
    expect(boardOfPath('Daily/2026-12-05.md')).toBeNull()
    expect(boardOfPath('P/boards/main/board.json')).toBeNull()
    expect(boardOfPath('P/boards/main/notes/old/a.md')).toBeNull()
    expect(boardOfPath('P/boards/main/assets/a.md')).toBeNull()
  })
})

describe('pastedFileName', () => {
  const now = new Date(2026, 11, 5, 9, 4, 3)

  it('gives a pasted screenshot a timestamped name', () => {
    expect(pastedFileName('image.png', now)).toBe('pasted-image-20261205090403.png')
    expect(pastedFileName('Image.JPG', now)).toBe('pasted-image-20261205090403.jpg')
  })

  it('keeps any other name', () => {
    expect(pastedFileName('castle map.png', now)).toBe('castle map.png')
    expect(pastedFileName('images.png', now)).toBe('images.png')
  })
})

describe('assetMarkdown', () => {
  it('embeds a picture and links a PDF, in the form StoryLine reads', () => {
    expect(assetMarkdown('castle-map.png')).toBe('![](assets/castle-map.png)')
    expect(assetMarkdown('letters.pdf')).toBe('[letters.pdf](assets/letters.pdf)')
  })
})
