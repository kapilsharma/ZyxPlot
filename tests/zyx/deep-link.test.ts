import { describe, expect, it } from 'vitest'
import type { BoardData } from '@shared/ipc'
import {
  EMPTY_LINK,
  buildSubpath,
  findHeading,
  headingPathFor,
  isSafePart,
  linkFromParams,
  linkParams,
  linkPart,
  linkTo,
  parseSubpath,
  resolveLink,
  wikiLink,
  type DeepLink
} from '../../src/plugin/deepLink'

const link = (board: string | null, item: DeepLink['item'] = null, heading = ''): DeepLink => ({ board, item, heading })

describe('reading a link’s subpath (#36)', () => {
  it('reads the board, item and heading', () => {
    expect(parseSubpath('#Act One#The Arrival#Aftermath')).toEqual(link('Act One', { kind: null, name: 'The Arrival' }, 'Aftermath'))
    expect(parseSubpath('Act One#The Arrival')).toEqual(link('Act One', { kind: null, name: 'The Arrival' }))
    expect(parseSubpath('#Act One')).toEqual(link('Act One'))
  })

  it('reads a kind prefix, whatever its case and spacing', () => {
    expect(parseSubpath('#A#card:The Arrival').item).toEqual({ kind: 'card', name: 'The Arrival' })
    expect(parseSubpath('#A#Chapter: One').item).toEqual({ kind: 'chapter', name: 'One' })
    expect(parseSubpath('#A#CHARACTER : Ana').item).toEqual({ kind: 'character', name: 'Ana' })
  })

  it('keeps a colon that is not a kind prefix as part of the name', () => {
    expect(parseSubpath('#A#Ana: the lie').item).toEqual({ kind: null, name: 'Ana: the lie' })
    expect(parseSubpath('#A#card:Character: Ana').item).toEqual({ kind: 'card', name: 'Character: Ana' })
  })

  it('keeps a nested heading path whole', () => {
    expect(parseSubpath('#A#B#Part#Scene').heading).toBe('Part#Scene')
  })

  it('treats an empty subpath, or empty parts, as nothing', () => {
    expect(parseSubpath('')).toEqual(EMPTY_LINK)
    expect(parseSubpath('#')).toEqual(EMPTY_LINK)
    expect(parseSubpath('##Act One')).toEqual(link('Act One'))
    expect(parseSubpath('#A##Heading')).toEqual(link('A'))
    expect(parseSubpath('#A#card:')).toEqual(link('A'))
  })
})

describe('writing a link (#36, for #37)', () => {
  it('builds the subpath back', () => {
    const l = link('Act One', { kind: 'card', name: 'The Arrival' }, 'Aftermath')
    expect(buildSubpath(l)).toBe('#Act One#card:The Arrival#Aftermath')
    expect(parseSubpath(buildSubpath(l))).toEqual(l)
    expect(buildSubpath(EMPTY_LINK)).toBe('')
  })

  it('writes a name only when it is unique and fits in a link, otherwise the id', () => {
    expect(linkPart('The Arrival', 'the-arrival', true)).toBe('The Arrival')
    expect(linkPart('The Arrival', 'the-arrival', false)).toBe('the-arrival')
    for (const bad of ['A#B', 'A|B', 'A[1]', 'A^B', ' A', '']) expect(isSafePart(bad)).toBe(false)
  })

  it('round-trips through obsidian:// parameters', () => {
    const l = link('Act One', { kind: 'chapter', name: 'One & Two' }, 'Part#Scene')
    const q = linkParams(l)
    expect(q).toBe('&board=Act%20One&item=chapter%3AOne%20%26%20Two&heading=Part%23Scene')
    const params = Object.fromEntries(new URLSearchParams(q.slice(1)))
    expect(linkFromParams(params)).toEqual(l)
    expect(linkParams(EMPTY_LINK)).toBe('')
    expect(linkFromParams({ project: 'x' })).toEqual(EMPTY_LINK)
  })
})

const board = (id: string, name: string, extra: Partial<BoardData> = {}): BoardData =>
  ({
    board: { id, name, cards: [], hiddenRows: [], hiddenCols: [], presets: [], members: null },
    characters: [],
    timeline: [],
    colGroups: [],
    notes: [],
    views: [],
    problems: [],
    ...extra
  }) as unknown as BoardData

const actOne = board('b1', 'Act One', {
  board: {
    id: 'b1',
    name: 'Act One',
    cards: [
      { id: 'c1', noteUid: 'n_1', rowId: 'ana', colStart: 'ch1', colEnd: 'ch1' },
      { id: 'c2', noteUid: 'n_2', rowId: 'ana', colStart: 'ch2', colEnd: 'ch2' },
      { id: 'c3', noteUid: 'n_3', rowId: 'ben', colStart: 'ch2', colEnd: 'ch2' }
    ],
    hiddenRows: [],
    hiddenCols: [],
    presets: []
  },
  notes: [
    { id: 'the-arrival', uid: 'n_1', title: 'The Arrival' },
    { id: 'ana', uid: 'n_2', title: 'Ana' },
    { id: 'the-arrival-2', uid: 'n_3', title: 'The  arrival' }
  ],
  characters: [
    { id: 'ana', type: 'character', name: 'Ana', colour: '#000' },
    { id: 'ben', type: 'character', name: 'Ben', colour: '#000' }
  ],
  timeline: [
    { id: 'ch1', label: 'Chapter 1', order: 0 },
    { id: 'ch2', label: 'Chapter 2', order: 1, parent: 'p1' }
  ],
  colGroups: [{ id: 'p1', type: 'colgroup', label: 'Part One', order: 1 }]
} as unknown as Partial<BoardData>)
const boards = [actOne, board('b2', 'Act Two')]

describe('finding what a link names (#36)', () => {
  it('finds a board by name, case and spaces ignored, then by id', () => {
    expect(resolveLink(boards, link('act  two')).boardId).toBe('b2')
    expect(resolveLink(boards, link('b2')).boardId).toBe('b2')
    expect(resolveLink(boards, EMPTY_LINK)).toEqual({ boardId: null, item: null, heading: '', missing: null })
  })

  it('says which board is missing', () => {
    expect(resolveLink(boards, link('Act Three'))).toEqual({
      boardId: null,
      item: null,
      heading: '',
      missing: 'No board "Act Three" in this project.'
    })
  })

  it('finds a card by its note title, first match winning, then by note id, uid or card id', () => {
    const r = resolveLink(boards, link('Act One', { kind: 'card', name: 'the arrival' }, 'Aftermath'))
    expect(r).toEqual({
      boardId: 'b1',
      item: { kind: 'card', cardId: 'c1', noteId: 'the-arrival', label: 'The Arrival' },
      heading: 'Aftermath',
      missing: null
    })
    expect(resolveLink(boards, link('Act One', { kind: 'card', name: 'the-arrival-2' })).item).toMatchObject({ cardId: 'c3' })
    expect(resolveLink(boards, link('Act One', { kind: 'card', name: 'n_3' })).item).toMatchObject({ cardId: 'c3' })
    expect(resolveLink(boards, link('Act One', { kind: 'card', name: 'c2' })).item).toMatchObject({ cardId: 'c2' })
  })

  it('finds a chapter: a column first, then a column group', () => {
    expect(resolveLink(boards, link('Act One', { kind: 'chapter', name: 'chapter 2' })).item).toEqual({ kind: 'column', id: 'ch2', label: 'Chapter 2' })
    expect(resolveLink(boards, link('Act One', { kind: 'chapter', name: 'Part One' })).item).toEqual({ kind: 'colgroup', id: 'p1', label: 'Part One' })
    expect(resolveLink(boards, link('Act One', { kind: 'chapter', name: 'p1' })).item).toMatchObject({ kind: 'colgroup' })
  })

  it('finds a character by name, then id', () => {
    expect(resolveLink(boards, link('Act One', { kind: 'character', name: 'ben' })).item).toEqual({ kind: 'character', id: 'ben', label: 'Ben' })
  })

  it('tries cards, then chapters, then characters when the link has no kind', () => {
    // A card titled "Ana" and a character named Ana: the card wins.
    expect(resolveLink(boards, link('Act One', { kind: null, name: 'Ana' })).item).toMatchObject({ kind: 'card', cardId: 'c2' })
    expect(resolveLink(boards, link('Act One', { kind: null, name: 'Chapter 1' })).item).toMatchObject({ kind: 'column' })
    expect(resolveLink(boards, link('Act One', { kind: null, name: 'Ben' })).item).toMatchObject({ kind: 'character' })
    // With a kind, only that kind.
    expect(resolveLink(boards, link('Act One', { kind: 'character', name: 'Ana' })).item).toMatchObject({ kind: 'character' })
  })

  it('opens the board and says which item is missing', () => {
    expect(resolveLink(boards, link('Act One', { kind: 'card', name: 'Nope' }, 'H'))).toEqual({
      boardId: 'b1',
      item: null,
      heading: '',
      missing: 'No card "Nope" on board "Act One".'
    })
    expect(resolveLink(boards, link('Act One', { kind: null, name: 'Nope' })).missing).toBe(
      'No card, chapter or character "Nope" on board "Act One".'
    )
  })
})

describe('finding a heading in a note (#36)', () => {
  const headings = [
    { level: 1, text: 'Scene' },
    { level: 2, text: 'Notes' },
    { level: 1, text: 'Aftermath: day one' },
    { level: 2, text: 'Notes' },
    { level: 3, text: 'Who?' }
  ]

  it('matches as Obsidian does: case, spaces and link-unsafe characters ignored', () => {
    expect(findHeading(headings, 'scene')).toBe(0)
    expect(findHeading(headings, 'Aftermath day one')).toBe(2)
    expect(findHeading(headings, 'who?')).toBe(4)
    expect(findHeading(headings, 'Missing')).toBe(-1)
    expect(findHeading(headings, '')).toBe(-1)
  })

  it('follows a nested heading path inside its parent’s section', () => {
    expect(findHeading(headings, 'Notes')).toBe(1)
    expect(findHeading(headings, 'Aftermath: day one#Notes')).toBe(3)
    expect(findHeading(headings, 'Scene#Who?')).toBe(-1)
    expect(findHeading(headings, 'Aftermath day one#Who?')).toBe(4)
  })
})

describe('copying a link to something (#37)', () => {
  it('writes the board and item by name, with the kind', () => {
    expect(linkTo(boards, 'b1', { kind: 'board' })).toEqual({ link: link('Act One'), label: 'Act One' })
    expect(linkTo(boards, 'b1', { kind: 'card', cardId: 'c1' })).toEqual({
      link: link('Act One', { kind: 'card', name: 'The Arrival' }),
      label: 'The Arrival'
    })
    expect(linkTo(boards, 'b1', { kind: 'column', id: 'ch2' })?.link.item).toEqual({ kind: 'chapter', name: 'Chapter 2' })
    expect(linkTo(boards, 'b1', { kind: 'colgroup', id: 'p1' })?.link.item).toEqual({ kind: 'chapter', name: 'Part One' })
    expect(linkTo(boards, 'b1', { kind: 'character', id: 'ben' })?.link.item).toEqual({ kind: 'character', name: 'Ben' })
  })

  it('falls back to an id when another item of the kind takes the name first', () => {
    // "The  arrival" matches "The Arrival" (c1) first, so c3 is written by its note uid.
    expect(linkTo(boards, 'b1', { kind: 'card', cardId: 'c3' })).toEqual({
      link: link('Act One', { kind: 'card', name: 'n_3' }),
      label: 'The  arrival'
    })
  })

  it('falls back to an id when the name can’t go in a link, and every link leads back', () => {
    const odd = board('b#', 'Act #3', {
      characters: [{ id: 'x', type: 'character', name: 'X [the] one', colour: '#000' }]
    } as unknown as Partial<BoardData>)
    const all = [...boards, odd]
    const got = linkTo(all, 'b#', { kind: 'character', id: 'x' })
    // The board id holds a # too: no part works, so there is no link.
    expect(got).toBeNull()
    const fine = board('b3', 'Act #3', { characters: odd.characters } as unknown as Partial<BoardData>)
    expect(linkTo([...boards, fine], 'b3', { kind: 'character', id: 'x' })?.link).toEqual(link('b3', { kind: 'character', name: 'x' }))
  })

  it('carries a heading, and shows its last part', () => {
    expect(linkTo(boards, 'b1', { kind: 'card', cardId: 'c1' }, 'Scene#Aftermath')).toEqual({
      link: link('Act One', { kind: 'card', name: 'The Arrival' }, 'Scene#Aftermath'),
      label: 'Aftermath'
    })
  })

  it('is null for something not in the project', () => {
    expect(linkTo(boards, 'nope', { kind: 'board' })).toBeNull()
    expect(linkTo(boards, 'b1', { kind: 'card', cardId: 'nope' })).toBeNull()
    expect(linkTo(boards, 'b1', { kind: 'character', id: 'nope' })).toBeNull()
  })

  it('writes an Obsidian link, with the label when it fits', () => {
    const l = link('Act One', { kind: 'card', name: 'The Arrival' }, 'Aftermath')
    expect(wikiLink('Thettana.zyxp', l, 'Aftermath')).toBe('[[Thettana.zyxp#Act One#card:The Arrival#Aftermath|Aftermath]]')
    expect(wikiLink('Thettana.zyxp', l, 'A|B')).toBe('[[Thettana.zyxp#Act One#card:The Arrival#Aftermath]]')
    expect(wikiLink('Novels/Thettana.zyxp', link('Act One'))).toBe('[[Novels/Thettana.zyxp#Act One]]')
  })
})

describe('the heading part of a copied link (#37)', () => {
  const headings = [
    { level: 1, text: 'Scene' },
    { level: 2, text: 'Notes' },
    { level: 1, text: 'Aftermath: day one' },
    { level: 2, text: 'Notes' },
    { level: 3, text: 'Who?' }
  ]

  it('uses the heading’s own text when that finds it', () => {
    expect(headingPathFor(headings, 0)).toBe('Scene')
    expect(headingPathFor(headings, 1)).toBe('Notes')
    expect(headingPathFor(headings, 4)).toBe('Who?')
  })

  it('drops what a link can’t hold', () => {
    expect(headingPathFor(headings, 2)).toBe('Aftermath day one')
    expect(findHeading(headings, headingPathFor(headings, 2))).toBe(2)
  })

  it('writes the path from the top for a repeated heading', () => {
    expect(headingPathFor(headings, 3)).toBe('Aftermath day one#Notes')
    expect(findHeading(headings, headingPathFor(headings, 3))).toBe(3)
  })
})
