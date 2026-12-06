import { describe, it, expect } from 'vitest'
import { DEFAULT_CARD_STATUSES } from '@shared/cardStatus'
import { cardImageActions, cardMenuGroups, progressChoices, statusChoices } from '@shared/cardMenu'

/**
 * The card's right-click menu (Issues #234, #235). StoryLine and Zyx Plot both draw
 * it from these lists, so what it offers is tested here once.
 */

const checked = (choices: { key: string; checked: boolean }[]): string[] =>
  choices.filter((c) => c.checked).map((c) => c.key)

describe('statusChoices', () => {
  it('offers No status, then the project statuses, with the current one ticked', () => {
    const choices = statusChoices(DEFAULT_CARD_STATUSES, 'draft')
    expect(choices.map((c) => c.key)).toEqual(['', 'idea', 'doc', 'draft', 'stuck', 'done'])
    expect(choices[0]).toMatchObject({ label: 'No status', patch: { status: undefined } })
    expect(choices[3]).toMatchObject({ label: 'Draft started', icon: '🌓', patch: { status: 'draft' } })
    expect(checked(choices)).toEqual(['draft'])
  })

  it('ticks No status when the note has none', () => {
    expect(checked(statusChoices(DEFAULT_CARD_STATUSES, undefined))).toEqual([''])
  })

  it('keeps a status the project no longer defines, ticked, instead of showing none', () => {
    const choices = statusChoices(DEFAULT_CARD_STATUSES, 'old')
    expect(choices.at(-1)).toMatchObject({ key: 'old', label: 'old (no longer defined)', patch: { status: 'old' } })
    expect(checked(choices)).toEqual(['old'])
  })

  it('offers nothing when the project has no statuses and the note has none', () => {
    expect(statusChoices([], undefined)).toEqual([])
    expect(statusChoices([], 'old').map((c) => c.key)).toEqual(['', 'old'])
  })

  it('leaves out an empty icon', () => {
    expect(statusChoices([{ id: 'a', icon: '', label: 'A' }], undefined)[1].icon).toBeUndefined()
  })
})

describe('progressChoices', () => {
  it('offers Not tracked, then 0% to 100% in tens', () => {
    const choices = progressChoices(40)
    expect(choices.map((c) => c.label)).toEqual(['Not tracked', '0%', '10%', '20%', '30%', '40%', '50%', '60%', '70%', '80%', '90%', '100%'])
    expect(choices[0].patch).toEqual({ progress: undefined })
    expect(choices[5].patch).toEqual({ progress: 40 })
    expect(checked(choices)).toEqual(['40'])
  })

  it('ticks Not tracked when the note has no value, and 0% only for a real 0', () => {
    expect(checked(progressChoices(undefined))).toEqual([''])
    expect(checked(progressChoices(0))).toEqual(['0'])
  })

  it('adds an off-step value in order, ticked', () => {
    const choices = progressChoices(35)
    expect(choices.map((c) => c.key).slice(4, 7)).toEqual(['30', '35', '40'])
    expect(checked(choices)).toEqual(['35'])
  })
})

describe('cardMenuGroups', () => {
  it('gives Status then Complete, with the labels the note panel uses', () => {
    const groups = cardMenuGroups(DEFAULT_CARD_STATUSES, { status: 'done', progress: 100 })
    expect(groups.map((g) => [g.id, g.label])).toEqual([
      ['status', 'Status'],
      ['progress', 'Complete']
    ])
  })

  it('leaves Status out when there is nothing to choose', () => {
    expect(cardMenuGroups([], {}).map((g) => g.id)).toEqual(['progress'])
  })
})

describe('cardImageActions (#235)', () => {
  it('offers Choose image for a text card', () => {
    expect(cardImageActions({})).toEqual([{ id: 'chooseImage', label: 'Choose image…' }])
  })

  it('offers Change image and Remove image for an image card; removing clears image', () => {
    const actions = cardImageActions({ image: 'assets/map.png' })
    expect(actions.map((a) => a.label)).toEqual(['Change image…', 'Remove image'])
    expect(actions[0].patch).toBeUndefined()
    expect(actions[1].patch).toEqual({ image: undefined })
    expect('image' in actions[1].patch!).toBe(true)
  })
})
