import { describe, expect, it } from 'vitest'
import { buildGraph } from '@shared/graph'
import type { Character, View } from '@shared/types'
import type { LayoutEdge, LayoutNode, TreeLayout } from '@renderer/components/tree/layout'
import { arrangementOf, isSaved, moveBy, peopleIn, relatives, sameArrangement, type Relation } from '../../src/plugin/views/treeMove'

const node = (id: string, x: number, y: number, ghost = false): LayoutNode => ({ id, x, y, gen: 0, character: { id, ghost } }) as unknown as LayoutNode
const edge = (id: string, members: string[], waypoints: { x: number; y: number }[] = []): LayoutEdge => ({ id, members, waypoints }) as unknown as LayoutEdge
// A couple, their child, and a missing person. The couple's line and the child's are bent.
const layout = {
  nodes: [node('ma', 0, 0), node('pa', 300, 0), node('kid', 150, 200), node('ghost', 600, 0, true)],
  edges: [edge('partner', ['ma', 'pa'], [{ x: 150, y: -50 }]), edge('child', ['ma', 'pa', 'kid'], [{ x: 150, y: 100 }]), edge('plain', ['ma', 'kid'])]
} as unknown as TreeLayout
const box = { nodeWidth: 180, nodeHeight: 64 }
const free = (): boolean => false

describe('selecting people with a rectangle (#210)', () => {
  it('takes everyone it touches, drawn in either direction', () => {
    expect(peopleIn(layout, { x: 85, y: 20 }, { x: 215, y: -20 }, box)).toEqual(['ma', 'pa'])
    expect(peopleIn(layout, { x: 215, y: 20 }, { x: 85, y: -20 }, box)).toEqual(['ma', 'pa'])
    expect(peopleIn(layout, { x: 95, y: -20 }, { x: 205, y: 20 }, box)).toEqual([])
  })
  it('never takes a missing person', () => {
    expect(peopleIn(layout, { x: -1000, y: -1000 }, { x: 1000, y: 1000 }, box)).toEqual(['ma', 'pa', 'kid'])
  })
})

describe('selecting from a person’s menu (#210)', () => {
  const person = (id: string, more: Partial<Character> = {}): Character => ({ id, type: 'character', name: id, tags: [], ...more }) as Character
  // ma + pa → kid (+ wed) → grandkid, whose other parent is missing; a cousin in the same family; an uncle far right.
  const people = [
    person('ma', { family: 'Seer' }),
    person('pa'),
    person('kid', { mother: 'ma', father: 'pa', family: 'Seer' }),
    person('wed', { spouse: ['kid'] }),
    person('grandkid', { father: 'kid', mother: 'wed' }),
    person('cousin', { family: ' Seer ' }),
    person('away', { father: 'kid', mother: 'wed', family: 'Seer' })
  ]
  const graph = buildGraph(people)
  const x: Record<string, number> = { ma: 0, pa: 300, kid: 150, wed: 400, grandkid: 250, cousin: 900 }
  // 'away' is in the project but not on this tree.
  const tree = { edges: [], nodes: Object.entries(x).map(([id, left]) => ({ id, x: left, y: 0, gen: 0, character: graph.byId.get(id)! })) } as unknown as TreeLayout
  const pick = (id: string, r: Relation): string[] => relatives(graph, tree, id, r).sort()

  it('a spouse, or children without their spouses', () => {
    expect(pick('ma', 'spouse')).toEqual(['ma', 'pa'])
    expect(pick('ma', 'children')).toEqual(['kid', 'ma'])
  })
  it('all descendants, with every spouse so couples stay together', () => {
    expect(pick('ma', 'descendants')).toEqual(['grandkid', 'kid', 'ma', 'pa', 'wed'])
    expect(pick('grandkid', 'descendants')).toEqual(['grandkid'])
  })
  it('the whole family by the Family field, only on this tree; nobody else without one', () => {
    expect(pick('kid', 'family')).toEqual(['cousin', 'kid', 'ma'])
    expect(pick('pa', 'family')).toEqual(['pa'])
  })
  it('everyone to the right, in every generation', () => {
    expect(pick('grandkid', 'right')).toEqual(['cousin', 'grandkid', 'pa', 'wed'])
    expect(pick('cousin', 'right')).toEqual(['cousin'])
  })
  it('ends when the data loops', () => {
    const loop = buildGraph([person('a', { father: 'b' }), person('b', { father: 'a' })])
    const both = { edges: [], nodes: ['a', 'b'].map((id) => ({ id, x: 0, y: 0, gen: 0, character: loop.byId.get(id)! })) } as unknown as TreeLayout
    expect(relatives(loop, both, 'a', 'descendants')).toEqual(['a', 'b'])
  })
})

describe('moving people together (#210)', () => {
  it('keeps their shape, and takes along only the bends of lines they are all on', () => {
    expect(moveBy(layout, new Set(['ma', 'pa']), 10, 20, free)).toEqual({
      nodes: { ma: { x: 10, y: 20 }, pa: { x: 310, y: 20 } },
      routes: { partner: [{ x: 160, y: -30 }] }
    })
    expect(Object.keys(moveBy(layout, new Set(['ma', 'pa', 'kid']), 10, 20, free).routes)).toEqual(['partner', 'child'])
    expect(moveBy(layout, new Set(['ma']), 10, 20, free)).toEqual({ nodes: { ma: { x: 10, y: 20 } }, routes: {} })
  })
  it('moves people with a birth year, and the lines they are on, only sideways', () => {
    const m = moveBy(layout, new Set(['ma', 'pa', 'kid']), 10, 20, (n) => n.id === 'kid')
    expect(m.nodes.kid).toEqual({ x: 160, y: 200 })
    expect(m.nodes.ma).toEqual({ x: 10, y: 20 })
    expect(m.routes).toEqual({ partner: [{ x: 160, y: -30 }], child: [{ x: 160, y: 100 }] })
  })
})

describe('is the tree still as a move left it (#210)', () => {
  const view = (v: Partial<View>): View => ({ mode: 'freeflow', arranged: true, members: ['a', 'b'], overrides: { a: { x: 1, y: 2 } }, edgeRoutes: {}, panX: 0, ...v }) as View
  const same = (v: Partial<View>): boolean => sameArrangement(arrangementOf(view({})), arrangementOf(view(v)))

  it('yes after scrolling, or when saved in another order', () => {
    expect(same({ panX: 50, members: ['b', 'a'] })).toBe(true)
  })
  it('no once a person is added or moved, a line is bent, or the layout changes', () => {
    expect(same({ members: ['a', 'b', 'c'] })).toBe(false)
    expect(same({ members: null })).toBe(false)
    expect(same({ overrides: { a: { x: 9, y: 2 } } })).toBe(false)
    expect(same({ overrides: {} })).toBe(false)
    expect(same({ edgeRoutes: { e: [{ x: 1, y: 1 }] } })).toBe(false)
    expect(same({ arranged: false })).toBe(false)
    expect(same({ mode: 'timeline' })).toBe(false)
  })
  it('knows when a move has been saved', () => {
    const move = { nodes: { a: { x: 1, y: 2 } }, routes: { e: [{ x: 5, y: 5 }] } }
    expect(isSaved(move, view({}))).toBe(false)
    expect(isSaved(move, view({ edgeRoutes: { e: [{ x: 5, y: 5 }] } }))).toBe(true)
  })
})
