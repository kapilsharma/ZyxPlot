import type { BoardData } from '@shared/ipc'
import type { CardStatus, Place } from '@shared/types'
import { orderedLeaves } from '@shared/columns'
import { PROGRESS_STEPS } from '@shared/cardProgress'
import { placeIcon, sortedPlaces } from '@shared/places'
import { FILTER_NONE, boardMembers } from '@renderer/components/board/grid-utils'
import { el } from '../ui/dom'
import type { BoardUi } from './boardUi'
import { words as wordsOf, type Words } from '../words'

/**
 * The filter bar below the board tabs (StoryLine #140, #182): checkbox
 * dropdowns that narrow which rows, columns and cards are drawn, without
 * touching anything on disk. Port of BoardFilterBar.tsx.
 */

interface Item {
  id: string
  label: string
}
type Section = { kind: 'group'; key: string; label: string; items: Item[] } | { kind: 'item'; item: Item }

/** Which dropdown is open, kept across re-renders (the bar is rebuilt on every change). */
let openLabel: string | null = null
let outsideListener: ((e: MouseEvent) => void) | null = null

function toSections(items: Item[], groupOf: (item: Item) => { key: string; label: string } | null): Section[] {
  const groups = new Map<string, { label: string; items: Item[] }>()
  const order: string[] = []
  const loose: Item[] = []
  for (const item of items) {
    const g = groupOf(item)
    if (!g) {
      loose.push(item)
      continue
    }
    if (!groups.has(g.key)) {
      groups.set(g.key, { label: g.label, items: [] })
      order.push(g.key)
    }
    groups.get(g.key)!.items.push(item)
  }
  const sections: Section[] = order.map((key) => ({ kind: 'group', key, label: groups.get(key)!.label, items: groups.get(key)!.items }))
  for (const item of loose) sections.push({ kind: 'item', item })
  return sections
}

const PROGRESS_SECTIONS: Section[] = [
  ...PROGRESS_STEPS.map((p): Section => ({ kind: 'item', item: { id: String(p), label: `${p}%` } })),
  { kind: 'item', item: { id: FILTER_NONE, label: 'Not set' } }
]
const PROGRESS_IDS = PROGRESS_SECTIONS.map((s) => (s.kind === 'item' ? s.item.id : s.key))

function multiSelect(
  ui: BoardUi,
  label: string,
  sections: Section[],
  allIds: string[],
  excluded: Set<string>,
  set: (next: Set<string>) => void
): HTMLElement {
  const root = el('div', { cls: 'filter-select' })
  const shown = allIds.filter((id) => !excluded.has(id)).length
  const summary = shown === allIds.length ? 'All' : `${shown}/${allIds.length}`
  root.append(
    el(
      'button',
      {
        cls: ['filter-select-btn', shown !== allIds.length && 'active'],
        title: `Filter ${label.toLowerCase()}`,
        on: {
          click: () => {
            openLabel = openLabel === label ? null : label
            ui.changed()
          }
        }
      },
      [`${label}: `, el('strong', { text: summary }), ' ', el('span', { cls: 'caret', text: '▾' })]
    )
  )
  if (openLabel !== label) return root

  const apply = (ids: string[], included: boolean): void => {
    const next = new Set(excluded)
    for (const id of ids) {
      if (included) next.delete(id)
      else next.add(id)
    }
    set(next)
    ui.changed()
  }
  const check = (text: string, checked: boolean, onToggle: (c: boolean) => void, opts: { strong?: boolean; indeterminate?: boolean } = {}): HTMLElement => {
    const input = el('input', { attr: { type: 'checkbox' } })
    input.checked = checked
    input.indeterminate = !!opts.indeterminate && !checked
    input.addEventListener('change', () => onToggle(input.checked))
    return el('label', { cls: ['filter-check', opts.strong && 'group'] }, [input, el('span', { text })])
  }

  const pop = el('div', { cls: 'filter-popover', attr: { role: 'listbox' } })
  pop.append(
    el('div', { cls: 'filter-popover-actions' }, [
      el('button', { cls: 'link-btn', text: 'Select all', on: { click: () => apply(allIds, true) } }),
      el('button', { cls: 'link-btn', text: 'Clear', on: { click: () => apply(allIds, false) } })
    ])
  )
  const list = el('div', { cls: 'filter-popover-list' })
  for (const s of sections) {
    if (s.kind === 'item') {
      list.append(check(s.item.label, !excluded.has(s.item.id), (c) => apply([s.item.id], c)))
    } else {
      const g = el('div', { cls: 'filter-group' })
      g.append(
        check(s.label, s.items.every((it) => !excluded.has(it.id)), (c) => apply(s.items.map((it) => it.id), c), {
          strong: true,
          indeterminate: s.items.some((it) => !excluded.has(it.id))
        })
      )
      for (const it of s.items) g.append(check(it.label, !excluded.has(it.id), (c) => apply([it.id], c)))
      list.append(g)
    }
  }
  pop.append(list)
  root.append(pop)

  // Close on a click outside any filter dropdown.
  // The filter bar's own window: a popout has its own document (#51).
  const doc = activeDocument
  if (outsideListener) doc.removeEventListener('mousedown', outsideListener, true)
  outsideListener = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('.filter-select')) return
    doc.removeEventListener('mousedown', outsideListener!, true)
    outsideListener = null
    openLabel = null
    ui.changed()
  }
  doc.addEventListener('mousedown', outsideListener, true)
  return root
}

export function renderFilterBar(parent: HTMLElement, data: BoardData, statuses: CardStatus[], places: Place[], ui: BoardUi, words: Words = wordsOf(null)): void {
  const bar = parent.createDiv({ cls: 'board-filter-bar' })
  bar.createSpan({ cls: 'muted', text: 'Show:' })

  const cast = boardMembers(data.board, data.characters)
  const charIds = cast.map((c) => c.id)
  const charSections = toSections(
    cast.map((c) => ({ id: c.id, label: c.name })),
    (item) => {
      const group = cast.find((c) => c.id === item.id)?.group
      return group ? { key: group, label: group } : null
    }
  )
  const units = orderedLeaves(data.colGroups ?? [], data.timeline)
  const colIds = units.map((u) => u.id)
  const groupLabel = new Map((data.colGroups ?? []).map((g) => [g.id, g.label]))
  const colSections = toSections(
    units.map((u) => ({ id: u.id, label: u.label })),
    (item) => {
      const parentId = units.find((u) => u.id === item.id)?.parent
      const label = parentId ? groupLabel.get(parentId) : undefined
      return parentId && label ? { key: parentId, label } : null
    }
  )
  const statusSections: Section[] = [
    ...statuses.map((st): Section => ({ kind: 'item', item: { id: st.id, label: st.icon ? `${st.icon} ${st.label}` : st.label } })),
    { kind: 'item', item: { id: FILTER_NONE, label: 'No status' } }
  ]
  const statusIds = [...statuses.map((st) => st.id), FILTER_NONE]
  const placeSections: Section[] = [
    ...sortedPlaces(places).map((p): Section => ({ kind: 'item', item: { id: p.id, label: `${placeIcon(p)} ${p.name}` } })),
    { kind: 'item', item: { id: FILTER_NONE, label: 'No place' } }
  ]
  const placeIds = [...places.map((p) => p.id), FILTER_NONE]
  const hasCards = data.board.cards.length > 0

  if (charIds.length > 0) bar.append(multiSelect(ui, words.rows, charSections, charIds, ui.rowFilter, (n) => (ui.rowFilter = n)))
  if (colIds.length > 0) bar.append(multiSelect(ui, words.cols, colSections, colIds, ui.colFilter, (n) => (ui.colFilter = n)))
  if (hasCards) {
    bar.append(multiSelect(ui, 'Status', statusSections, statusIds, ui.statusFilter, (n) => (ui.statusFilter = n)))
    bar.append(multiSelect(ui, '% complete', PROGRESS_SECTIONS, PROGRESS_IDS, ui.progressFilter, (n) => (ui.progressFilter = n)))
    // Projects without places look as they always did (#115).
    if (places.length > 0) bar.append(multiSelect(ui, 'Place', placeSections, placeIds, ui.placeFilter, (n) => (ui.placeFilter = n)))
  }
  if (charIds.length === 0 && colIds.length === 0 && !hasCards) {
    bar.createSpan({ cls: 'muted', text: 'Nothing to filter yet — add rows and columns first.' })
  }
  if (ui.filterActive) {
    bar.append(el('button', { cls: 'chip', text: 'Clear filters ✕', title: 'Clear all filters', on: { click: () => ui.clearFilters() } }))
  }

  // A list opened near the right edge moves left, so none of it is cut off.
  const pop = bar.querySelector<HTMLElement>('.filter-popover')
  if (pop) {
    const over = pop.getBoundingClientRect().right - (bar.getBoundingClientRect().right - 8)
    if (over > 0) pop.setCssStyles({ left: `${-over}px` })
  }
}
