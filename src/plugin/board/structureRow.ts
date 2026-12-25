/**
 * The story structure's rows on the board (Zyx Plot #141): colours, names and
 * hover text. Pure, so it is unit-tested; `boardGrid.ts` draws with it.
 *
 * Each act has a colour, in act order. An act's bar is solid in it; its beats
 * are a lighter tint of it, so a beat reads as part of its act and the two rows
 * don't look alike.
 */
import type { BoardStructure } from '@shared/structure'
import type { PlacedStructureBar } from '@renderer/components/board/grid-utils'
import { CARD_BG, PALETTE, mix, textOn, type CardColorName } from '../cardColor'

/** Act colours in act order; repeats after six. */
export const ACT_COLORS: CardColorName[] = ['blue', 'purple', 'orange', 'green', 'pink', 'cyan']

/** How much of its act's colour a beat takes; the rest is the card background. */
export const BEAT_TINT = 0.4

export type Theme = 'light' | 'dark'

/** A bar's fill and text colour. A beat or act with no act of its own is grey. */
export function structureBarColors(actIndex: number, kind: 'act' | 'beat', theme: Theme): { fill: string; text: string } {
  const name: CardColorName = actIndex < 0 ? 'grey' : ACT_COLORS[actIndex % ACT_COLORS.length]
  const solid = PALETTE[name][theme]
  const fill = kind === 'act' ? solid : mix(solid, CARD_BG[theme], BEAT_TINT)
  return { fill, text: textOn(fill) }
}

/**
 * A structure's name for its row header, which is narrow: without the bracketed
 * count, so "Save the Cat (15 beats)" is "Save the Cat". The full name stays in
 * the dropdown and the header's hover tip.
 */
export function shortStructureName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, '') || name
}

/** The row headers: the structure's short name on the top row, "Beats" under acts. */
export function structureRowNames(structure: BoardStructure, hasActs: boolean): { acts: string; beats: string } {
  const name = shortStructureName(structure.name)
  return { acts: name, beats: hasActs ? 'Beats' : name }
}

/** A beat's hover text: its name, then what it is for. */
export function beatTip(bar: Pick<PlacedStructureBar, 'label' | 'hint'>): string {
  return bar.hint ? `${bar.label}\n\n${bar.hint}` : bar.label
}

/** An act's hover text: its name, then its beats in story order. */
export function actTip(structure: BoardStructure, actId: string): string {
  const act = structure.acts.find((a) => a.id === actId)
  const beats = structure.beats.filter((b) => b.act === actId).map((b) => b.label)
  const name = act?.label ?? actId
  return beats.length ? `${name}\n\n${beats.join(', ')}` : name
}

/** What the Beats row says when no beat is on screen. */
export const NO_BEATS_TEXT = 'No beats on the board yet: right-click here → Spread beats.'
