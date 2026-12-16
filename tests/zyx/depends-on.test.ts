import { describe, expect, it } from 'vitest'
import type { Board, Card, Character, Note, TimelineUnit } from '@shared/types'
import { buildBoardLayout, isBandLine } from '@renderer/components/board/grid-utils'
import { dependsLines, dependsOnBars, parseLink, readDependsOn, resolveDependsOn, withDependsOn } from '../../src/core/dependsOn'
import { showSections } from '../../src/plugin/board/showMenu'

/** "Depends on" lines between bars of the timeline band (#75). */

const note = (id: string, title: string, deps?: unknown): Note => ({ id, uid: `u-${id}`, title, body: '', ...(deps !== undefined ? { extra: { dependsOn: deps } } : {}) })

describe('reading dependsOn (#75)', () => {
  it('takes a list, or one link typed by hand, and skips the rest', () => {
    expect(readDependsOn(note('a', 'A', ['[[war]]', '', 3, ' [[peace]] ']))).toEqual(['[[war]]', '[[peace]]'])
    expect(readDependsOn(note('a', 'A', '[[war]]'))).toEqual(['[[war]]'])
    expect(readDependsOn(note('a', 'A'))).toEqual([])
  })

  it('reads a link’s target and label', () => {
    expect(parseLink('[[Dracula/boards/main/notes/the-war|The war]]')).toEqual({ path: 'Dracula/boards/main/notes/the-war', label: 'The war' })
    expect(parseLink('[[the-war#Aftermath]]')).toEqual({ path: 'the-war', label: null })
    expect(parseLink('The war')).toEqual({ path: 'The war', label: null })
  })

  it('matches links to the board’s notes by file name, else by title', () => {
    const notes = [note('the-war', 'The war begins'), note('peace', 'Peace')]
    const deps = resolveDependsOn(note('x', 'X', ['[[a/b/the-war|old name]]', '[[peace begins]]', '[[the war begins]]', '[[Peace.md]]']), notes)
    expect(deps.map((d) => [d.name, d.noteId])).toEqual([
      ['The war begins', 'the-war'],
      ['peace begins', null],
      ['The war begins', 'the-war'],
      ['Peace', 'peace']
    ])
  })

  it('writes links beside the note’s other unknown keys, and drops the key when empty', () => {
    expect(withDependsOn({ mood: 'grim' }, ['[[a]]'])).toEqual({ mood: 'grim', dependsOn: ['[[a]]'] })
    expect(withDependsOn({ mood: 'grim', dependsOn: ['[[a]]'] }, [])).toEqual({ mood: 'grim' })
    expect(withDependsOn({ dependsOn: ['[[a]]'] }, [])).toBeUndefined()
  })
})

describe('depends-on lines on the board (#75)', () => {
  const timeline: TimelineUnit[] = ['c1', 'c2', 'c3', 'c4'].map((id, i) => ({ id, label: id, order: i + 1 }))
  const chars: Character[] = [
    { id: 'earth', type: 'character', name: 'Earth', colour: '#3366cc', rowKind: 'plot', calendarRow: true },
    { id: 'empire', type: 'character', name: 'Empire', colour: '#cc3333', rowKind: 'plot', calendarRow: true },
    { id: 'aeri', type: 'character', name: 'Aeri', colour: '#111111' }
  ]
  const card = (id: string, rowId: string, colStart: string, colEnd: string, over: Partial<Card> = {}): Card => ({ id, noteUid: `u-${id}`, rowId, colStart, colEnd, ...over })
  const board = (cards: Card[]): Board => ({
    id: 'b', name: 'B', cards, hiddenRows: [], hiddenCols: [], presets: [], rowOrder: [], rowGroupOrder: [], colOrder: [],
    collapsedRowGroups: [], collapsedColGroups: [], zoom: 1, members: null, views: []
  })
  const lines = (cards: Card[], notes: Note[]) => {
    const layout = buildBoardLayout(board(cards), chars, timeline, notes, [], null)
    return dependsLines(layout.fullCards, (pc) => isBandLine(layout.rows.lines[pc.lineIndex]), notes).map((l) => [l.from.card.id, l.to.card.id, l.late])
  }

  it('runs from the earlier bar to the one that depends on it', () => {
    const notes = [note('war', 'War'), note('empire', 'Empire', ['[[war]]'])]
    expect(lines([card('war', 'earth', 'c1', 'c2'), card('empire', 'empire', 'c3', 'c4')], notes)).toEqual([['war', 'empire', false]])
  })

  it('runs late when the bar starts before the other ends, insets included', () => {
    const notes = [note('war', 'War'), note('empire', 'Empire', ['[[war]]'])]
    expect(lines([card('war', 'earth', 'c1', 'c2'), card('empire', 'empire', 'c2', 'c4')], notes)).toEqual([['war', 'empire', true]])
    // War ends 40% into c2, the empire starts 60% into it: in order.
    expect(lines([card('war', 'earth', 'c1', 'c2', { endAt: 40 }), card('empire', 'empire', 'c2', 'c4', { startAt: 60 })], notes)).toEqual([['war', 'empire', false]])
  })

  it('draws nothing to a card off the band, missing, or itself', () => {
    const notes = [note('war', 'War'), note('empire', 'Empire', ['[[war]]', '[[gone]]', '[[empire]]'])]
    expect(lines([card('war', 'aeri', 'c1', 'c1'), card('empire', 'empire', 'c3', 'c4')], notes)).toEqual([])
  })

  it('knows whether a calendar-row card depends on anything, for the show/hide menu', () => {
    const notes = [note('war', 'War'), note('empire', 'Empire', ['[[war]]'])]
    const data = (rowId: string) => ({ board: board([card('empire', rowId, 'c1', 'c1')]), characters: chars, notes })
    expect(dependsOnBars(data('empire'))).toBe(true)
    expect(dependsOnBars(data('aeri'))).toBe(false)
    const ctx = { board: {}, hasColumnDates: false, hideDatesRow: false, hasCalendarRows: true, hideCalendarRows: false, hasManuscript: false, hasPlotRows: false, readOnly: true }
    expect(showSections({ ...ctx, hasDependsOn: true, hideDependsLines: true })[0].items.map((i) => [i.key, i.shown, i.disabled])).toEqual([
      ['calendarRows', true, false],
      ['dependsLines', false, false]
    ])
    expect(showSections({ ...ctx, hasDependsOn: false, hideDependsLines: false })[0].items.map((i) => i.key)).toEqual(['calendarRows'])
  })
})
