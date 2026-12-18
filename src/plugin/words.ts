import type { Project } from '@shared/types'
import { DEFAULT_ROW_LABEL, DEFAULT_TIMELINE_LABEL, rowLabel, timelineLabel } from '@shared/project'
import { pluralize } from '@renderer/lib/text'

/**
 * What a project calls its rows and columns (#94): the project's Row label
 * ("Character", "Topic"…) and its deepest column level ("Chapter", "Date"…), with
 * their plurals. Every string the user sees that names a row or column uses
 * these, so a non-fiction project doesn't keep saying "character".
 */
export interface Words {
  /** "Character", "Topic"… */
  row: string
  /** "Characters", "Topics"… */
  rows: string
  /** "Chapter", "Date"… */
  col: string
  /** "Chapters", "Dates"… */
  cols: string
}

type Labels = Pick<Project, 'rowLabel' | 'timelineLabel' | 'timelineLevelLabels'>

/** The words for a project; the defaults (Character, Chapter) when none is open. */
export function words(project: Labels | null | undefined): Words {
  const row = project ? rowLabel(project) : DEFAULT_ROW_LABEL
  const col = project ? timelineLabel(project) : DEFAULT_TIMELINE_LABEL
  return { row, rows: pluralize(row), col, cols: pluralize(col) }
}

/** A word in the middle of a sentence. */
export const lower = (word: string): string => word.toLowerCase()
