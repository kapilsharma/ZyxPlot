import { describe, expect, it } from 'vitest'
import { customFromRows, customRowsOf } from '../../src/plugin/forms'

/**
 * The character form's Custom fields keep their type when the author doesn't edit them (#77, the
 * Zyx Plot side of StoryLine#250). Before, every value came back as text: `height: 180` became
 * `"180"`, `alive: true` became `"true"` and an `aliases` list became one string.
 */
describe('character form: custom fields keep their type (#77)', () => {
  const read = { height: 180, alive: true, year: 1875, aliases: ['Kay', 'The Captain'], note: 'kept', born: '1875-03-01' }

  it('writes untouched values back as they were read', () => {
    expect(customFromRows(customRowsOf(read))).toEqual(read)
  })

  it('shows every value as text in the form', () => {
    expect(customRowsOf(read).map((r) => r.value)).toEqual(['180', 'true', '1875', 'Kay,The Captain', 'kept', '1875-03-01'])
  })

  it('writes an edited value as the text typed', () => {
    const rows = customRowsOf(read)
    rows[0].value = '182'
    rows[3].value = 'Kay'
    const out = customFromRows(rows)
    expect(out.height).toBe('182')
    expect(out.aliases).toBe('Kay')
    expect(out.alive).toBe(true)
  })

  it('keeps the type when only the key is renamed', () => {
    const rows = customRowsOf({ height: 180 })
    rows[0].key = ' heightCm '
    expect(customFromRows(rows)).toEqual({ heightCm: 180 })
  })

  it('writes a new field as text and drops rows without a key', () => {
    const rows = [...customRowsOf({ alive: false }), { key: 'mood', value: 'calm' }, { key: '  ', value: 'lost' }]
    expect(customFromRows(rows)).toEqual({ alive: false, mood: 'calm' })
  })

  it('shows an empty value as nothing and keeps it empty', () => {
    const rows = customRowsOf({ nickname: null, place: { city: 'Whitby' } })
    expect(rows.map((r) => r.value)).toEqual(['', '{"city":"Whitby"}'])
    expect(customFromRows(rows)).toEqual({ nickname: null, place: { city: 'Whitby' } })
  })

  it('has no rows for a character without custom fields', () => {
    expect(customRowsOf(undefined)).toEqual([])
    expect(customFromRows([])).toEqual({})
  })
})
