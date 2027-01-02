// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Platform } from 'obsidian'
import { dragByMouseOnly } from '../../src/plugin/touchDrag'

// #196: a hold that opens a menu must not also start an Android drag behind it.
describe('dragging by touch (#196)', () => {
  const platform = Platform as { isMobile: boolean }
  const was = platform.isMobile
  afterEach(() => (platform.isMobile = was))

  /** Presses a card with this pointer and starts a drag: did it go ahead, and did the card's own code run? */
  const drag = (...pointers: string[]): { goes: boolean; ran: boolean }[] => {
    const node = document.createElement('div')
    const own = vi.fn()
    node.addEventListener('dragstart', own)
    dragByMouseOnly(node)
    return pointers.map((pointerType) => {
      own.mockClear()
      node.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType }))
      const goes = node.dispatchEvent(new Event('dragstart', { cancelable: true }))
      return { goes, ran: own.mock.calls.length > 0 }
    })
  }

  it('is stopped on a phone or tablet, for a finger and a pen', () => {
    platform.isMobile = true
    expect(drag('touch', 'pen')).toEqual([{ goes: false, ran: false }, { goes: false, ran: false }])
  })
  it('works with a mouse on a tablet, also after a touch', () => {
    platform.isMobile = true
    expect(drag('touch', 'mouse')[1]).toEqual({ goes: true, ran: true })
  })
  it('is unchanged on a desktop, touch screens included', () => {
    platform.isMobile = false
    expect(drag('mouse', 'touch')).toEqual([{ goes: true, ran: true }, { goes: true, ran: true }])
  })
})
