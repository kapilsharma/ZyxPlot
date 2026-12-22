import { describe, expect, it } from 'vitest'
import { buildMarkdownExport, type MarkdownExportInput } from '@shared/exportMarkdown'
import type { Card, Note, Place } from '@shared/types'

// #127: places in the Markdown export.

const place = (id: string, name: string, icon?: string): Place => ({ id, type: 'place', name, ...(icon ? { icon } : {}) })
const card = (rowId: string, noteUid: string, colStart: string, colEnd = colStart): Card => ({ id: `c-${noteUid}`, noteUid, rowId, colStart, colEnd })
const note = (uid: string, title: string, places?: string[]): Note => ({ id: uid, uid, title, body: '', ...(places ? { places } : {}) })

const input: MarkdownExportInput = {
  boardName: 'Story',
  colGroups: [],
  timeline: ['One', 'Two', 'Three'].map((label, i) => ({ id: `s${i + 1}`, label, order: i + 1 })),
  characters: [
    { id: 'aeri', type: 'character', name: 'Aeri', colour: '#000' },
    { id: 'arc', type: 'character', name: 'Arc', colour: '#000', rowKind: 'plot' }
  ],
  cards: [
    card('aeri', 'n1', 's1', 's2'),
    card('arc', 'n2', 's2'),
    card('aeri', 'n3', 's2'),
    card('aeri', 'n4', 's3'),
    card('@manuscript', 'n5', 's3')
  ],
  notes: [note('n1', 'Works', ['office']), note('n2', 'Clue', ['home']), note('n3', 'Talks', ['office']), note('n4', 'Leaves', ['gone']), note('n5', 'Text', ['home'])],
  groupBodies: {},
  unitBodies: { s1: 'About one.' },
  places: [place('office', 'Office', '🏣'), place('home', 'Home')]
}
const options = { scenes: true, plotRows: true, includeNotes: true }

describe('places in the Markdown export (#127)', () => {
  it('lists each scene’s places by name, once each, and a plot-row card’s own', () => {
    expect(buildMarkdownExport(input, { ...options, includePlaces: true })).toBe(
      [
        '# Story',
        '## Scenes',
        '### One',
        '**Place:** 🏣 Office',
        'About one.',
        '### Two',
        '**Places:** 📍 Home, 🏣 Office',
        // A place that no longer exists, and a manuscript card's, are left out.
        '### Three',
        '## Plot rows',
        '### Arc',
        '#### Clue — Two',
        '**Place:** 📍 Home'
      ].join('\n\n') + '\n'
    )
  })

  it('is as before without the option, or in a project without places', () => {
    const plain = buildMarkdownExport(input, options)
    expect(plain).not.toContain('Place')
    expect(buildMarkdownExport({ ...input, places: [] }, { ...options, includePlaces: true })).toBe(plain)
  })
})

describe('several places on a card in the Markdown export (#124)', () => {
  it('lists every place of a scene’s cards, and all of a plot-row card’s', () => {
    const several = {
      ...input,
      notes: input.notes.map((n) => (n.uid === 'n4' ? { ...n, places: ['gone', 'home', 'office'] } : n.uid === 'n2' ? { ...n, places: ['office', 'home'] } : n))
    }
    const text = buildMarkdownExport(several, { ...options, includePlaces: true })
    expect(text).toContain('### Three\n\n**Places:** 📍 Home, 🏣 Office')
    expect(text).toContain('#### Clue — Two\n\n**Places:** 📍 Home, 🏣 Office')
  })
})
