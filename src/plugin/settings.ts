import { App, PluginSettingTab, type SettingDefinitionItem } from 'obsidian'
import {
  CARD_FONT_MAX,
  CARD_FONT_MIN,
  CARD_IMAGE_HEIGHT_MAX,
  CARD_IMAGE_HEIGHT_MIN,
  DEFAULT_SETTINGS,
  clampCardImageHeight,
  normalizeCardImageTitle,
  type AppSettings,
  type BoardNoteView
} from '@shared/config'
import type ZyxPlotPlugin from './main'
import { DEFAULT_SORT, asSortKey, type CharacterSort } from '../core/characterSort'
import type { Breaks } from '../core/timeScale'
import type { RulerChoice } from '../core/treeTimeline'
import { openHelp } from './help'

/**
 * Plugin settings. They are StoryLine's `AppSettings` (so StoryLine code reads
 * them unchanged), stored in the plugin's data.json. Only the ones that mean
 * something in Obsidian are shown: editor colours, fonts and the theme come
 * from the Obsidian theme instead.
 *
 * `boardNoteView`: 'popup' is StoryLine's read-only popup; 'panel' (StoryLine's
 * side panel) opens the note in an Obsidian tab beside the board.
 */
export type ZyxSettings = AppSettings & {
  /** Escape closes the note Zyx Plot opened to the side (StoryLine's side panel closes on Escape). */
  escapeClosesSideNote: boolean
  /** #155: board tabs that don't fit: full names and a row that scrolls, or tabs that shrink and cut long names off. */
  boardTabs: BoardTabs
  /**
   * #159: how the Characters tab's list is sorted, per project folder. Absent =
   * by name. Kept here, like swap, so the project's files don't change.
   */
  characterSort: Record<string, CharacterSort>
  /** #185: whether the Characters tab shows its search, filters and sorting. Hidden until the author opens them. */
  characterFilters: boolean
  /**
   * #160: project folders the author locked against accidental changes, on
   * this device. Kept here, like swap, so the project's files don't change.
   */
  lockedProjects: string[]
  /** Thickness of the % complete bar along a card's bottom edge, in px (#26). */
  progressBarHeight: number
  /**
   * Boards drawn with chapters as rows and characters as columns (#42), as
   * `<project folder>::<board id>` (see board/swap.ts). Kept here, not in the
   * project, so StoryLine and the published site never see it.
   */
  swappedBoards: string[]
  /**
   * Set once Zyx Plot 1.7.0 has made "In a new tab" the note view (#47). Until
   * then every existing user is switched to it once, with a notice.
   */
  noteViewTabDefault?: boolean
  /** A swapped board's chapter-name column width in px (#43), by the same key; absent for the default. */
  swappedHeaderWidths: Record<string, number>
  /**
   * The calendars whose dates show under card titles (#59), per board by the
   * same key: calendar names, `Gregorian` for Gregorian. Absent or empty = no
   * date line. Kept here, like swap, so the project's files don't change.
   */
  cardDateCalendars: Record<string, string[]>
  /** The calendar view of a board (#60), by the same key. Absent = the grid, with defaults. */
  calendarViews: Record<string, CalendarViewPrefs>
  /**
   * #183: the calendars picked for a timeline family tree's rulers, as
   * `<project folder>::<tree id>`. Absent = the defaults (`treeRulers`). Kept
   * here, like swap, so the project's files don't change.
   */
  treeRulers: Record<string, RulerChoice>
}

/** How one board's calendar view is set (#60). Kept here, like swap: the project's files don't change. */
export interface CalendarViewPrefs {
  /** Shown as the calendar view instead of the grid. */
  on?: boolean
  /** Pixels per year; absent = fit the board's dates to the window. */
  ppy?: number
  /** Which rulers show, by calendar name (`Gregorian` for Gregorian); absent = every calendar. */
  rulers?: string[]
  /** Calendar rows hidden on this board, on the grid and the calendar view alike. */
  hideCalendarRows?: boolean
  /** The Dates row (#73, column dates) hidden on this board's grid. */
  hideDatesRow?: boolean
  /** The Place row (#122, where each column happens) hidden on this board's grid. */
  hidePlaceRow?: boolean
  /** The depends-on lines (#75) hidden on this board's grid. */
  hideDependsLines?: boolean
  /** The story structure's rows (#141) hidden on this board's grid. */
  hideStructureRow?: boolean
  /** How empty stretches are folded; absent = automatic at 10%. */
  breaks?: Breaks
}

/** A saved calendar view setting, cleaned: unknown or broken parts are dropped. */
export function normalizeCalendarView(raw: unknown): CalendarViewPrefs {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: CalendarViewPrefs = {}
  if (o.on === true) out.on = true
  if (typeof o.ppy === 'number' && Number.isFinite(o.ppy) && o.ppy > 0) out.ppy = o.ppy
  if (Array.isArray(o.rulers)) out.rulers = o.rulers.filter((r): r is string => typeof r === 'string')
  if (o.hideCalendarRows === true) out.hideCalendarRows = true
  if (o.hideDatesRow === true) out.hideDatesRow = true
  if (o.hidePlaceRow === true) out.hidePlaceRow = true
  if (o.hideDependsLines === true) out.hideDependsLines = true
  if (o.hideStructureRow === true) out.hideStructureRow = true
  const b = (o.breaks ?? null) as Record<string, unknown> | null
  if (b?.mode === 'off') out.breaks = { mode: 'off' }
  else if (b?.mode === 'auto' && typeof b.pct === 'number' && b.pct > 0 && b.pct < 100) out.breaks = { mode: 'auto', pct: b.pct }
  else if (b?.mode === 'manual' && Array.isArray(b.ranges)) {
    const ranges = (b.ranges as unknown[])
      .map((r) => r as { start?: unknown; end?: unknown })
      .filter((r): r is { start: number; end: number } => typeof r.start === 'number' && typeof r.end === 'number')
    out.breaks = { mode: 'manual', ranges: ranges.map((r) => ({ start: r.start, end: r.end })) }
  }
  return out
}

/** The % complete bar's thickness (#26): the default is the old fixed 3 px. */
export const PROGRESS_BAR_MIN = 2
export const PROGRESS_BAR_MAX = 8
export const PROGRESS_BAR_DEFAULT = 3
export const clampProgressBarHeight = (value: unknown): number => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && n > 0 ? Math.min(PROGRESS_BAR_MAX, Math.max(PROGRESS_BAR_MIN, n)) : PROGRESS_BAR_DEFAULT
}

/**
 * "Note opened from a board" (StoryLine #83, Zyx Plot #47): a popup, an
 * Obsidian tab on the right, or one reused tab beside the board's (the default).
 */
export const NOTE_VIEW_OPTIONS = { tab: 'In a new tab', popup: 'Popup', panel: 'To the side (Obsidian tab on the right)' }

/** A saved value as a note view; anything else is the default, a tab. */
export const asNoteView = (value: unknown): BoardNoteView => (value === 'popup' || value === 'panel' ? value : 'tab')

/**
 * The command that switches "Note opened from a board" (#9, #47): the next of
 * tab → popup → to the side → tab, and the notice that says which is on now.
 */
export function switchNoteView(current: BoardNoteView): { next: BoardNoteView; notice: string } {
  if (current === 'tab') return { next: 'popup', notice: 'Notes from the board now open in a popup.' }
  if (current === 'popup') return { next: 'panel', notice: 'Notes from the board now open to the side.' }
  return { next: 'tab', notice: 'Notes from the board now open in a new tab.' }
}

/**
 * Whether these saved settings are from before 1.7.0 made "In a new tab" the
 * default (#47), so the note view is switched to it once. Not for a new
 * install (nothing saved yet), nor once done.
 */
export function needsTabSwitch(raw: unknown): boolean {
  return !!raw && typeof raw === 'object' && (raw as { noteViewTabDefault?: unknown }).noteViewTabDefault !== true
}

/**
 * #155: what board tabs do when there are more than fit. 'scroll' keeps every
 * name whole and lets the row of tabs scroll sideways (the mouse wheel scrolls
 * it); 'shrink' shrinks the tabs, like a browser's, and cuts long names off
 * with …. Either way a tab's tooltip starts with its full name.
 */
export type BoardTabs = 'scroll' | 'shrink'

export const BOARD_TABS_OPTIONS: Record<BoardTabs, string> = {
  scroll: 'Full names, scroll',
  shrink: 'Shrink to fit'
}

export const BOARD_TABS_DESC =
  'When a project has more board tabs than fit: keep every name whole and scroll the tabs sideways (the mouse wheel scrolls them), or shrink the tabs and cut long names off with …. Either way, resting the mouse on a tab shows its full name.'

/** A saved board-tabs value; anything else is 'scroll', the default. */
export function asBoardTabs(value: unknown): BoardTabs {
  return value === 'shrink' ? 'shrink' : 'scroll'
}

/** The command that switches board tabs (#155): the other choice, and the notice that says which is on. */
export function switchBoardTabs(current: BoardTabs): { next: BoardTabs; notice: string } {
  return current === 'scroll'
    ? { next: 'shrink', notice: 'Board tabs now shrink to fit; long names are cut off.' }
    : { next: 'scroll', notice: 'Board tabs now show full names and scroll.' }
}

export const NOTE_VIEW_DESC =
  'What a click on a card, a row name or a column note opens: the note in a tab next to the board’s (one tab, reused), a read-only popup over the board, or the note in a tab on the right, beside the board. On a tablet, “to the side” opens a tab too. On a phone, both open the note in the board’s own tab: Back returns to the board.'

export function loadSettings(raw: unknown): ZyxSettings {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Partial<ZyxSettings>
  const s: ZyxSettings = { ...DEFAULT_SETTINGS, escapeClosesSideNote: true, boardTabs: 'scroll', characterSort: {}, characterFilters: false, lockedProjects: [], progressBarHeight: PROGRESS_BAR_DEFAULT, swappedBoards: [], swappedHeaderWidths: {}, cardDateCalendars: {}, calendarViews: {}, treeRulers: {}, ...data }
  s.progressBarHeight = clampProgressBarHeight(s.progressBarHeight)
  s.cardImageMaxHeight = clampCardImageHeight(s.cardImageMaxHeight)
  s.cardImageTitle = normalizeCardImageTitle(s.cardImageTitle)
  s.cardFontSize = Math.min(CARD_FONT_MAX, Math.max(CARD_FONT_MIN, Number(s.cardFontSize) || DEFAULT_SETTINGS.cardFontSize))
  s.boardNoteView = asNoteView(s.boardNoteView)
  // 1.7.0 (#47): "In a new tab" for everyone, once. A setting chosen after that stays.
  if (needsTabSwitch(raw)) s.boardNoteView = 'tab'
  s.noteViewTabDefault = true
  if (typeof s.escapeClosesSideNote !== 'boolean') s.escapeClosesSideNote = true
  s.boardTabs = asBoardTabs(s.boardTabs)
  s.characterFilters = s.characterFilters === true
  const sorts = s.characterSort && typeof s.characterSort === 'object' ? s.characterSort : {}
  s.characterSort = Object.fromEntries(
    Object.entries(sorts).map(([k, v]): [string, CharacterSort] => {
      const o = (v && typeof v === 'object' ? v : {}) as Partial<CharacterSort>
      return [k, { first: asSortKey(o.first, DEFAULT_SORT.first), then: asSortKey(o.then, DEFAULT_SORT.then) }]
    })
  )
  s.lockedProjects = Array.isArray(s.lockedProjects) ? s.lockedProjects.filter((k): k is string => typeof k === 'string') : []
  s.swappedBoards = Array.isArray(s.swappedBoards) ? s.swappedBoards.filter((k): k is string => typeof k === 'string') : []
  const widths = s.swappedHeaderWidths && typeof s.swappedHeaderWidths === 'object' ? s.swappedHeaderWidths : {}
  s.swappedHeaderWidths = Object.fromEntries(Object.entries(widths).filter(([, w]) => typeof w === 'number' && Number.isFinite(w) && w > 0))
  const dates = s.cardDateCalendars && typeof s.cardDateCalendars === 'object' ? s.cardDateCalendars : {}
  s.cardDateCalendars = Object.fromEntries(
    Object.entries(dates)
      .map(([k, v]): [string, string[]] => [k, Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string') : []])
      .filter(([, v]) => v.length > 0)
  )
  const rulers = s.treeRulers && typeof s.treeRulers === 'object' ? s.treeRulers : {}
  s.treeRulers = Object.fromEntries(
    Object.entries(rulers).map(([k, v]): [string, RulerChoice] => {
      const o: RulerChoice = v && typeof v === 'object' ? v : {}
      return [k, { ...(typeof o.left === 'string' ? { left: o.left } : {}), ...(typeof o.right === 'string' ? { right: o.right } : {}) }]
    })
  )
  const views = s.calendarViews && typeof s.calendarViews === 'object' ? s.calendarViews : {}
  s.calendarViews = Object.fromEntries(
    Object.entries(views)
      .map(([k, v]): [string, CalendarViewPrefs] => [k, normalizeCalendarView(v)])
      .filter(([, v]) => Object.keys(v).length > 0)
  )
  return s
}

/** Family-tree sliders: setting key, name, min, max (step 1). */
const TREE_SLIDERS: [keyof AppSettings, string, number, number][] = [
  ['nodeWidth', 'Box width', 100, 320],
  ['nodeHeight', 'Box height', 40, 140],
  ['generationGap', 'Gap between generations', 40, 200],
  ['siblingGap', 'Gap between siblings', 8, 120],
  ['partnerGap', 'Gap between partners', 8, 120],
  ['nodeFontSize', 'Box text size', 9, 24]
]

/**
 * The settings tab, declared with Obsidian's settings API (1.13+), so each
 * setting also shows up in Obsidian's settings search. Values are read from and
 * written to `plugin.prefs` through getControlValue / setControlValue.
 */
export class ZyxSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: ZyxPlotPlugin
  ) {
    super(app, plugin)
  }

  override getControlValue(key: string): unknown {
    return (this.plugin.prefs as unknown as Record<string, unknown>)[key]
  }

  override async setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.plugin.prefs
    if (key === 'boardNoteView') s.boardNoteView = asNoteView(value)
    else if (key === 'boardTabs') s.boardTabs = asBoardTabs(value)
    else if (key === 'cardImageTitle') s.cardImageTitle = normalizeCardImageTitle(value)
    else (s as unknown as Record<string, unknown>)[key] = value
    await this.plugin.saveSettings()
  }

  override getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        type: 'group',
        heading: 'Help',
        items: [
          {
            // #112: the published tutorial, opened in the browser.
            name: 'Tutorial',
            desc: 'A step-by-step guide: build a small project, then explore the example. Opens in your browser.',
            aliases: ['help', 'guide', 'docs'],
            action: () => openHelp('tutorial')
          },
          {
            name: 'Report a problem or ask for a feature',
            desc: 'Opens Zyx Plot’s issues on GitHub in your browser.',
            aliases: ['bug', 'issue'],
            action: () => openHelp('issues')
          }
        ]
      },
      {
        type: 'group',
        heading: 'Board',
        items: [
          {
            name: 'Note opened from a board',
            desc: NOTE_VIEW_DESC,
            control: { type: 'dropdown', key: 'boardNoteView', options: NOTE_VIEW_OPTIONS }
          },
          {
            name: 'Board tabs',
            desc: BOARD_TABS_DESC,
            aliases: ['tabs', 'board names', 'scroll tabs'],
            control: { type: 'dropdown', key: 'boardTabs', options: BOARD_TABS_OPTIONS }
          },
          {
            name: 'Escape closes the side note',
            desc: 'Pressing Escape closes the note Zyx Plot opened to the side and returns to the board. Not while a popup or menu is open, and not inside the editor in Vim mode.',
            control: { type: 'toggle', key: 'escapeClosesSideNote' }
          },
          {
            name: 'Card text size',
            desc: `Card font size at 100% zoom (${CARD_FONT_MIN}–${CARD_FONT_MAX} px).`,
            control: { type: 'slider', key: 'cardFontSize', min: CARD_FONT_MIN, max: CARD_FONT_MAX, step: 1 }
          },
          {
            name: 'Image card height',
            desc: `Tallest a card picture is drawn, at 100% zoom (${CARD_IMAGE_HEIGHT_MIN}–${CARD_IMAGE_HEIGHT_MAX} px).`,
            control: { type: 'slider', key: 'cardImageMaxHeight', min: CARD_IMAGE_HEIGHT_MIN, max: CARD_IMAGE_HEIGHT_MAX, step: 10 }
          },
          {
            name: 'Image card title',
            control: { type: 'dropdown', key: 'cardImageTitle', options: { right: 'Beside the picture', below: 'Below the picture', none: 'Hidden' } }
          },
          {
            // Two pickers in one row, so this one is drawn by hand.
            name: 'Progress colours',
            desc: 'Colour of the % complete bar at 0% and at 100%.',
            aliases: ['progress colors'],
            render: (setting) => {
              setting
                .addColorPicker((c) => c.setValue(this.plugin.prefs.progressColorStart).onChange((v) => void this.setControlValue('progressColorStart', v)))
                .addColorPicker((c) => c.setValue(this.plugin.prefs.progressColorEnd).onChange((v) => void this.setControlValue('progressColorEnd', v)))
            }
          },
          {
            name: 'Progress bar thickness',
            desc: `Height of the % complete bar along the bottom of a card (${PROGRESS_BAR_MIN}–${PROGRESS_BAR_MAX} px, default ${PROGRESS_BAR_DEFAULT}).`,
            aliases: ['percent complete bar', 'progress bar height'],
            control: { type: 'slider', key: 'progressBarHeight', min: PROGRESS_BAR_MIN, max: PROGRESS_BAR_MAX, step: 1 }
          }
        ]
      },
      {
        type: 'group',
        heading: 'Family tree',
        items: TREE_SLIDERS.map(([key, name, min, max]) => ({ name, control: { type: 'slider' as const, key, min, max, step: 1 } }))
      }
    ]
  }
}
