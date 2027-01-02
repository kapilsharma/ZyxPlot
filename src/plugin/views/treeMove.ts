import { familyOf } from '@shared/families'
import { spousesOf, type FamilyGraph } from '@shared/graph'
import type { View } from '@shared/types'
import type { LayoutNode, Point, TreeLayout } from '@renderer/components/tree/layout'

/**
 * Selecting several people on a family tree and moving them together (#210).
 * Everything here reads the layout, not the page: people off screen aren't drawn.
 */

/** Positions of people and bends of lines, by id: what a move changes. */
export interface TreeMove {
  nodes: Record<string, Point>
  routes: Record<string, Point[]>
}

/** The parts of a tree that say where everything is. */
export type Arrangement = Pick<View, 'mode' | 'arranged' | 'members' | 'overrides' | 'edgeRoutes'>

/** Missing people (ghosts) have no position of their own to save, so they are never selected. */
export function selectable(layout: TreeLayout): LayoutNode[] {
  return layout.nodes.filter((n) => !n.character.ghost)
}

/** Everyone whose box the rectangle between two corners touches. */
export function peopleIn(layout: TreeLayout, a: Point, b: Point, box: { nodeWidth: number; nodeHeight: number }): string[] {
  const [left, right] = [Math.min(a.x, b.x) - box.nodeWidth / 2, Math.max(a.x, b.x) + box.nodeWidth / 2]
  const [top, bottom] = [Math.min(a.y, b.y) - box.nodeHeight / 2, Math.max(a.y, b.y) + box.nodeHeight / 2]
  return selectable(layout)
    .filter((n) => n.x >= left && n.x <= right && n.y >= top && n.y <= bottom)
    .map((n) => n.id)
}

/** What a person's **Select…** menu offers, in its order. */
export type Relation = 'spouse' | 'children' | 'descendants' | 'family' | 'right'

/**
 * The people on this tree that go with one person, that person included. Only the
 * person themself when there is nobody else, and the menu greys that one out.
 * Someone not on the tree is passed through: their children still count as descendants.
 */
export function relatives(graph: FamilyGraph, layout: TreeLayout, id: string, relation: Relation): string[] {
  const people = selectable(layout)
  const me = people.find((n) => n.id === id)
  if (!me) return []
  const found = new Set([id])
  if (relation === 'spouse') spousesOf(graph, id).forEach((s) => found.add(s))
  else if (relation === 'children') graph.childrenOf.get(id)?.forEach((c) => found.add(c))
  else if (relation === 'descendants') {
    // A Set can grow while it is walked, and holds each person once: a loop in the data ends too.
    for (const d of found) graph.childrenOf.get(d)?.forEach((c) => found.add(c))
    for (const d of [...found]) spousesOf(graph, d).forEach((s) => found.add(s))
  } else if (relation === 'family') {
    const family = familyOf(me.character)
    if (family) people.filter((n) => familyOf(n.character) === family).forEach((n) => found.add(n.id))
  } else people.filter((n) => n.x > me.x).forEach((n) => found.add(n.id))
  return people.filter((n) => found.has(n.id)).map((n) => n.id)
}

/**
 * Where these people go when moved by (dx, dy). `sidewaysOnly` is true for someone
 * the year axis holds. A line's bends go along only when everyone on that line
 * moves, and only sideways when the axis holds any of them. A single person never
 * takes a bend along: every line has someone else on it.
 */
export function moveBy(layout: TreeLayout, ids: ReadonlySet<string>, dx: number, dy: number, sidewaysOnly: (n: LayoutNode) => boolean): TreeMove {
  const nodes: TreeMove['nodes'] = {}
  const routes: TreeMove['routes'] = {}
  const held = new Set<string>()
  for (const n of layout.nodes) {
    if (!ids.has(n.id)) continue
    const fixed = sidewaysOnly(n)
    if (fixed) held.add(n.id)
    nodes[n.id] = { x: n.x + dx, y: fixed ? n.y : n.y + dy }
  }
  for (const e of layout.edges) {
    if (!e.waypoints.length || !e.members.every((m) => nodes[m])) continue
    const down = e.members.some((m) => held.has(m)) ? 0 : dy
    routes[e.id] = e.waypoints.map((p) => ({ x: p.x + dx, y: p.y + down }))
  }
  return { nodes, routes }
}

export function arrangementOf(v: View): Arrangement {
  return { mode: v.mode, arranged: v.arranged, members: v.members, overrides: v.overrides, edgeRoutes: v.edgeRoutes }
}

const near = (a: Point | undefined, b: Point | undefined): boolean => !!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5
const samePath = (a: Point[] | undefined, b: Point[] | undefined): boolean => !!a && !!b && a.length === b.length && a.every((p, i) => near(p, b[i]))

function sameEntries<T>(a: Record<string, T> | undefined, b: Record<string, T> | undefined, same: (x: T | undefined, y: T | undefined) => boolean): boolean {
  const [x, y] = [a ?? {}, b ?? {}]
  const keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((k) => same(x[k], y[k]))
}

/** True when nothing on the tree was moved, bent, added or taken off between the two. */
export function sameArrangement(a: Arrangement, b: Arrangement): boolean {
  if (a.mode !== b.mode || a.arranged !== b.arranged || !a.members !== !b.members) return false
  const members = new Set(a.members ?? [])
  if (members.size !== new Set(b.members ?? []).size || !(b.members ?? []).every((m) => members.has(m))) return false
  return sameEntries(a.overrides, b.overrides, near) && sameEntries(a.edgeRoutes, b.edgeRoutes, samePath)
}

/** True when the saved tree has this move, so the preview of it can go. */
export function isSaved(move: TreeMove, v: View): boolean {
  return Object.entries(move.nodes).every(([id, p]) => near(v.overrides?.[id], p)) && Object.entries(move.routes).every(([id, p]) => samePath(v.edgeRoutes?.[id], p))
}
