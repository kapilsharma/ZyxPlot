import { describe, expect, it } from 'vitest'
import type { BoardPreset } from '@shared/types'
import { presetInUse } from '../../src/plugin/board/presets'

/** #96: the Presets dropdown names the preset the board is showing. */

const known = new Set(['aeri', 'senkor', 'kenera', 'ch1', 'ch2', 'ch3'])
const presets: BoardPreset[] = [
  { name: 'Everything', hiddenRows: [], hiddenCols: [] },
  { name: 'Aeri only', hiddenRows: ['senkor', 'kenera'], hiddenCols: [] },
  { name: 'Act one', hiddenRows: [], hiddenCols: ['ch3'] }
]
const board = (hiddenRows: string[], hiddenCols: string[], list = presets) => ({ hiddenRows, hiddenCols, presets: list })

describe('the preset in use (#96)', () => {
  it('names the preset whose hidden rows and columns are the board’s', () => {
    expect(presetInUse(board(['senkor', 'kenera'], []), known)).toBe('Aeri only')
    expect(presetInUse(board([], ['ch3']), known)).toBe('Act one')
    expect(presetInUse(board([], []), known)).toBe('Everything')
  })

  it('ignores order and repeats', () => {
    expect(presetInUse(board(['kenera', 'senkor', 'kenera'], []), known)).toBe('Aeri only')
  })

  it('is null once the board drifts from every preset', () => {
    expect(presetInUse(board(['senkor'], []), known)).toBeNull()
    expect(presetInUse(board(['senkor', 'kenera'], ['ch3']), known)).toBeNull()
    expect(presetInUse(board([], [], []), known)).toBeNull()
  })

  it('leaves out ids of rows and columns that are gone, on both sides', () => {
    const stale = [{ name: 'Old cast', hiddenRows: ['senkor', 'deleted-row'], hiddenCols: ['gone-col'] }]
    expect(presetInUse(board(['senkor'], [], stale), known)).toBe('Old cast')
    expect(presetInUse(board(['senkor', 'another-gone'], [], stale), known)).toBe('Old cast')
  })

  it('takes the first preset when several match', () => {
    const twins = [...presets, { name: 'Aeri again', hiddenRows: ['kenera', 'senkor'], hiddenCols: [] }]
    expect(presetInUse(board(['senkor', 'kenera'], [], twins), known)).toBe('Aeri only')
  })

  it('does not mistake a hidden row for a hidden column', () => {
    const odd = [{ name: 'Rows', hiddenRows: ['ch1'], hiddenCols: [] }]
    expect(presetInUse(board([], ['ch1'], odd), known)).toBeNull()
  })
})
