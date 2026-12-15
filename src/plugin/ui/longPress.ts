/**
 * Long-press on a touch screen opens the right-click menu (#47).
 *
 * iPhone and iPad never turn a long-press into a right-click, so without this
 * the card, row, column and board-tab menus can't be reached there. Rather than
 * give each menu a touch path, a held touch dispatches a `contextmenu` event on
 * what was pressed, and the existing right-click handlers open their menus.
 *
 *  - Moving the finger more than a few pixels, lifting it, or the browser taking
 *    the touch over to scroll (`pointercancel`) cancels it.
 *  - Android does fire its own `contextmenu` on a long-press: whichever comes
 *    first opens the menu and the other is dropped, so a menu never opens twice.
 *  - The click that follows a long-press is swallowed, so a card doesn't also
 *    open its note.
 *  - The board can redraw during the hold; then the menu is for whatever is
 *    under the finger now.
 *  - Mouse and pen are left alone: they have a real right-click.
 */

export const HOLD_MS = 500
/** How far (px) a finger may wander and still be holding. */
export const SLOP = 10
/** How long after a menu opened another one, or a click, is taken as part of the same press. */
const AFTER_MS = 800

/** Listen on `root`; returns the function that stops listening. */
export function longPressToContextMenu(root: HTMLElement): () => void {
  let timer: number | null = null
  let start: { x: number; y: number; target: Element } | null = null
  let openedAt = -Infinity

  const cancel = (): void => {
    if (timer !== null) window.clearTimeout(timer)
    timer = null
    start = null
  }
  const down = (e: PointerEvent): void => {
    cancel()
    // .instanceOf, not instanceof: a popout window has its own Element (#51).
    const target = e.target as Node | null
    if (e.pointerType !== 'touch' || !e.isPrimary || !target?.instanceOf(Element)) return
    start = { x: e.clientX, y: e.clientY, target }
    timer = window.setTimeout(() => {
      timer = null
      const s = start
      start = null
      if (!s) return
      // The board may have redrawn under the finger during the hold: the element
      // pressed was replaced, so use what is there now.
      const target = s.target.isConnected ? s.target : root.doc.elementFromPoint(s.x, s.y)
      if (!target || !root.contains(target)) return
      openedAt = Date.now()
      target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: s.x, clientY: s.y }))
    }, HOLD_MS)
  }
  const move = (e: PointerEvent): void => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP) cancel()
  }
  // The system's own long-press right-click (Android): ours already opened the
  // menu, so drop it; or it came first, so ours stands down.
  const native = (e: MouseEvent): void => {
    if (!e.isTrusted) return
    if (Date.now() - openedAt < AFTER_MS) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (start) {
      openedAt = Date.now()
      cancel()
    }
  }
  const click = (e: MouseEvent): void => {
    if (Date.now() - openedAt < AFTER_MS) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const on = [
    ['pointerdown', down],
    ['pointermove', move],
    ['pointerup', cancel],
    ['pointercancel', cancel],
    ['contextmenu', native],
    ['click', click]
  ] as const
  for (const [type, fn] of on) root.addEventListener(type, fn as EventListener, true)
  return () => {
    cancel()
    for (const [type, fn] of on) root.removeEventListener(type, fn as EventListener, true)
  }
}
