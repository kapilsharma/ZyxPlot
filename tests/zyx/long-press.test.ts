// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOLD_MS, SLOP, longPressToContextMenu } from '../../src/plugin/ui/longPress'
import { installDomHelpers } from './obsidian-stub'

installDomHelpers()

/** A pointer event as a touch screen sends it (jsdom has no PointerEvent). */
function pointer(type: string, x: number, y: number, pointerType = 'touch'): Event {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
  Object.defineProperty(e, 'pointerType', { value: pointerType })
  Object.defineProperty(e, 'isPrimary', { value: true })
  return e
}

describe('long-press opens the right-click menu on touch (#47)', () => {
  let root: HTMLElement
  let card: HTMLElement
  let stop: () => void
  let menus: { x: number; y: number }[]
  let clicks: number

  beforeEach(() => {
    vi.useFakeTimers()
    root = document.createElement('div')
    card = root.appendChild(document.createElement('div'))
    document.body.append(root)
    menus = []
    clicks = 0
    card.addEventListener('contextmenu', (e) => menus.push({ x: e.clientX, y: e.clientY }))
    card.addEventListener('click', () => clicks++)
    stop = longPressToContextMenu(root)
  })
  afterEach(() => {
    stop()
    root.remove()
    vi.useRealTimers()
  })

  it('opens the menu where the finger is, after a hold', () => {
    card.dispatchEvent(pointer('pointerdown', 40, 50))
    vi.advanceTimersByTime(HOLD_MS - 1)
    expect(menus).toEqual([])
    vi.advanceTimersByTime(1)
    expect(menus).toEqual([{ x: 40, y: 50 }])
  })

  it('swallows the tap that ends the long-press, so the card doesn’t open too', () => {
    card.dispatchEvent(pointer('pointerdown', 40, 50))
    vi.advanceTimersByTime(HOLD_MS)
    card.dispatchEvent(pointer('pointerup', 40, 50))
    card.click()
    expect(clicks).toBe(0)
    // A later tap is a tap again.
    vi.advanceTimersByTime(1000)
    card.click()
    expect(clicks).toBe(1)
  })

  it('is a tap, not a long-press, when the finger lifts early', () => {
    card.dispatchEvent(pointer('pointerdown', 40, 50))
    vi.advanceTimersByTime(HOLD_MS / 2)
    card.dispatchEvent(pointer('pointerup', 40, 50))
    vi.advanceTimersByTime(HOLD_MS)
    card.click()
    expect(menus).toEqual([])
    expect(clicks).toBe(1)
  })

  it('gives way to scrolling: a moving finger or a cancelled touch', () => {
    card.dispatchEvent(pointer('pointerdown', 40, 50))
    card.dispatchEvent(pointer('pointermove', 40 + SLOP / 2, 50))
    vi.advanceTimersByTime(HOLD_MS / 2)
    card.dispatchEvent(pointer('pointermove', 40 + SLOP + 5, 50))
    vi.advanceTimersByTime(HOLD_MS)
    expect(menus).toEqual([])
    card.dispatchEvent(pointer('pointerdown', 40, 50))
    card.dispatchEvent(pointer('pointercancel', 40, 50))
    vi.advanceTimersByTime(HOLD_MS)
    expect(menus).toEqual([])
  })

  it('leaves the mouse and pen alone: they have a right-click', () => {
    card.dispatchEvent(pointer('pointerdown', 40, 50, 'mouse'))
    card.dispatchEvent(pointer('pointerdown', 40, 50, 'pen'))
    vi.advanceTimersByTime(HOLD_MS * 2)
    expect(menus).toEqual([])
  })

  it('opens the menu for what is under the finger, when the board redrew during the hold', () => {
    const fresh = root.appendChild(document.createElement('div'))
    fresh.addEventListener('contextmenu', (e) => menus.push({ x: e.clientX + 1000, y: e.clientY }))
    document.elementFromPoint = () => fresh
    card.dispatchEvent(pointer('pointerdown', 40, 50))
    card.remove()
    vi.advanceTimersByTime(HOLD_MS)
    expect(menus).toEqual([{ x: 1040, y: 50 }])
  })

  it('stops listening when the view closes', () => {
    stop()
    card.dispatchEvent(pointer('pointerdown', 40, 50))
    vi.advanceTimersByTime(HOLD_MS)
    expect(menus).toEqual([])
  })
})
