/**
 * The board's one show/hide menu (#72): every "show this kind of row" switch
 * behind a single toolbar button, as checkboxes. Pure, so it is unit-tested;
 * the board view turns it into an Obsidian menu.
 *
 * Where each switch is kept doesn't change: the Manuscript, plot and character
 * rows are flags in board.json (StoryLine reads them too); calendar rows are a
 * Zyx Plot setting per board (#60), as later timeline band items will be.
 */

import type { Board } from '@shared/types'

/** What a switch turns on or off, and where it is kept. */
export type ShowKey = 'datesRow' | 'placeRow' | 'calendarRows' | 'dependsLines' | 'structureRow' | 'chooseStructure' | 'manuscriptRow' | 'plotRows' | 'characterRows'

export interface ShowItem {
  key: ShowKey
  label: string
  /** Shown now (the menu's tick). */
  shown: boolean
  /** Can't be changed: a board.json flag on a read-only project. */
  disabled: boolean
  /**
   * Not a switch but a way in (#147): no tick, and a click opens something.
   * **Story structure…** on a board with none opens Edit board….
   */
  action?: boolean
}

export interface ShowSection {
  /** The section's heading in the menu. */
  label: string
  items: ShowItem[]
}

export interface ShowContext {
  board: Pick<Board, 'hideManuscriptRow' | 'hidePlotRows' | 'hideCharacterRows'>
  /** Some column or column group has dates (#73): there is a Dates row. */
  hasColumnDates: boolean
  /** This board hides the Dates row (a Zyx Plot setting). */
  hideDatesRow: boolean
  /** A card on this board has a place (#115): there is a Place row (#122). Absent = none. */
  hasPlaces?: boolean
  /** This board hides the Place row (a Zyx Plot setting). */
  hidePlaceRow?: boolean
  /** The project has calendar rows (#60). */
  hasCalendarRows: boolean
  /** This board hides them (a Zyx Plot setting). */
  hideCalendarRows: boolean
  /** Some calendar-row card depends on another (#75): there are lines to draw. */
  hasDependsOn: boolean
  /** This board hides them (a Zyx Plot setting). */
  hideDependsLines: boolean
  /** The board shows a story structure (#141). Absent = none. */
  hasStructure?: boolean
  /** This board hides its rows (a Zyx Plot setting). */
  hideStructureRow?: boolean
  /** The project has a Manuscript level (#204). */
  hasManuscript: boolean
  /**
   * The project has plot rows other than calendar rows: only then is hiding plot
   * or character rows useful. Hiding plot rows leaves calendar rows be.
   */
  hasPlotRows: boolean
  /** The project's Row label (#94), naming the non-plot rows; "Character" when absent. */
  rowWord?: string
  readOnly: boolean
}

/**
 * The menu's sections, leaving out switches with nothing to switch, and
 * sections left empty. No sections at all: the board has no button.
 */
export function showSections(ctx: ShowContext): ShowSection[] {
  const { board, readOnly } = ctx
  const band: ShowItem[] = []
  if (ctx.hasColumnDates) band.push({ key: 'datesRow', label: 'Dates row', shown: !ctx.hideDatesRow, disabled: false })
  if (ctx.hasPlaces) band.push({ key: 'placeRow', label: 'Place row', shown: !ctx.hidePlaceRow, disabled: false })
  if (ctx.hasCalendarRows) band.push({ key: 'calendarRows', label: 'Calendar rows', shown: !ctx.hideCalendarRows, disabled: false })
  if (ctx.hasCalendarRows && ctx.hasDependsOn) band.push({ key: 'dependsLines', label: 'Depends-on lines', shown: !ctx.hideDependsLines, disabled: false })
  if (ctx.hasStructure) band.push({ key: 'structureRow', label: 'Story structure', shown: !ctx.hideStructureRow, disabled: false })
  // #147: a board with none can choose one from here too (it opens Edit board…).
  else if (!readOnly) band.push({ key: 'chooseStructure', label: 'Story structure…', shown: true, disabled: false, action: true })
  const rows: ShowItem[] = []
  if (ctx.hasManuscript) rows.push({ key: 'manuscriptRow', label: 'Manuscript row', shown: !board.hideManuscriptRow, disabled: readOnly })
  if (ctx.hasPlotRows) {
    rows.push({ key: 'plotRows', label: 'Plot rows', shown: !board.hidePlotRows, disabled: readOnly })
    rows.push({ key: 'characterRows', label: `${ctx.rowWord ?? 'Character'} rows`, shown: !board.hideCharacterRows, disabled: readOnly })
  }
  return [
    { label: 'Timeline band', items: band },
    { label: 'Rows', items: rows }
  ].filter((s) => s.items.length > 0)
}

/** Whether anything is hidden, so the button can say so. */
export function anyHidden(sections: ShowSection[]): boolean {
  return sections.some((s) => s.items.some((i) => !i.action && !i.shown))
}

/** The board.json flag behind a switch, or null for one kept in Zyx Plot's settings. */
export function boardFlag(key: ShowKey): 'hideManuscriptRow' | 'hidePlotRows' | 'hideCharacterRows' | null {
  return key === 'manuscriptRow' ? 'hideManuscriptRow' : key === 'plotRows' ? 'hidePlotRows' : key === 'characterRows' ? 'hideCharacterRows' : null
}
