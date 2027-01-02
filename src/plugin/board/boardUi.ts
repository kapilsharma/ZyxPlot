import { FILTER_NONE } from '@renderer/components/board/grid-utils'

const SAVED_SETS = ['expanded', 'expandedRows', 'revealed', 'rowFilter', 'colFilter', 'statusFilter', 'progressFilter', 'placeFilter'] as const

export interface BoardUiSnapshot {
  sets: Partial<Record<(typeof SAVED_SETS)[number], string[]>>
  revising: boolean
  filtersOpen: boolean
}

/**
 * Transient board state: never written to disk, reset when the board changes.
 * Port of StoryLine's BoardUiContext (expanded cards and names, revision mode,
 * filters). Change listeners re-render the board.
 */
export class BoardUi {
  /** #195: this state as plain data, for the tab's Back button to return to. */
  snapshot(): BoardUiSnapshot {
    return {
      sets: Object.fromEntries(SAVED_SETS.map((k) => [k, [...this[k]]])),
      revising: this.revising,
      filtersOpen: this.filtersOpen
    }
  }
  /** Put a snapshot back. Redraws the board. */
  restore(s: BoardUiSnapshot): void {
    for (const k of SAVED_SETS) this[k] = new Set(s.sets[k] ?? [])
    this.revising = s.revising
    this.filtersOpen = s.filtersOpen
    this.changed()
  }

  expanded = new Set<string>()
  expandedRows = new Set<string>()
  cardIds: string[] = []
  revising = false
  revealed = new Set<string>()
  rowFilter = new Set<string>()
  colFilter = new Set<string>()
  statusFilter = new Set<string>()
  progressFilter = new Set<string>()
  placeFilter = new Set<string>()
  filtersOpen = false

  private listeners = new Set<() => void>()

  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  changed(): void {
    for (const fn of [...this.listeners]) fn()
  }

  isExpanded = (id: string): boolean => this.expanded.has(id)
  toggle(id: string): void {
    toggleIn(this.expanded, id)
    this.changed()
  }
  get allExpanded(): boolean {
    return this.cardIds.length > 0 && this.cardIds.every((id) => this.expanded.has(id))
  }
  setAll(expand: boolean): void {
    this.expanded = expand ? new Set(this.cardIds) : new Set()
    this.changed()
  }

  isRowExpanded = (id: string): boolean => this.expandedRows.has(id)
  toggleRow(id: string): void {
    toggleIn(this.expandedRows, id)
    this.changed()
  }

  setRevising(on: boolean): void {
    this.revising = on
    // Every card starts hidden again each time revision mode is entered (#67).
    this.revealed = new Set()
    this.changed()
  }
  isRevealed = (id: string): boolean => this.revealed.has(id)
  toggleRevealed(id: string): void {
    toggleIn(this.revealed, id)
    this.changed()
  }
  revealMany(ids: string[], reveal: boolean): void {
    for (const id of ids) {
      if (reveal) this.revealed.add(id)
      else this.revealed.delete(id)
    }
    this.changed()
  }
  revealAll(reveal: boolean): void {
    this.revealed = reveal ? new Set(this.cardIds) : new Set()
    this.changed()
  }

  get filterActive(): boolean {
    return this.rowFilter.size + this.colFilter.size + this.statusFilter.size + this.progressFilter.size + this.placeFilter.size > 0
  }
  clearFilters(): void {
    this.rowFilter = new Set()
    this.colFilter = new Set()
    this.statusFilter = new Set()
    this.progressFilter = new Set()
    this.placeFilter = new Set()
    this.changed()
  }

  /**
   * Drop deleted places from the filter. With no places left it is cleared
   * whole: its dropdown is gone, so "No place" couldn't be ticked again (#115).
   */
  keepPlaces(ids: string[]): void {
    const known = new Set(ids.length > 0 ? [...ids, FILTER_NONE] : [])
    if ([...this.placeFilter].every((id) => known.has(id))) return
    this.placeFilter = new Set([...this.placeFilter].filter((id) => known.has(id)))
  }

  /** A new board: drop everything that named the old board's cards, rows or columns. */
  resetForBoard(): void {
    this.expanded = new Set()
    this.expandedRows = new Set()
    this.revealed = new Set()
    this.rowFilter = new Set()
    this.colFilter = new Set()
    this.statusFilter = new Set()
    this.progressFilter = new Set()
    this.placeFilter = new Set()
  }
}

function toggleIn(set: Set<string>, id: string): void {
  if (set.has(id)) set.delete(id)
  else set.add(id)
}
