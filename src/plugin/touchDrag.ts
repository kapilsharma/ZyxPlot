import { Platform } from 'obsidian'

/**
 * #196: on a phone or tablet, holding something opens its menu. If it is also
 * `draggable`, the same hold starts an Android drag behind the menu, which can
 * never be dropped on the board, and whose text (a card's id) goes to Obsidian's
 * "Add text to file" when the finger lifts. So a finger or a pen doesn't drag what
 * has a menu; a mouse on a tablet still does. Not for what has no menu, such as a
 * row group's heading.
 */
export function dragByMouseOnly(node: HTMLElement): void {
  if (!Platform.isMobile) return
  let mouse = true
  node.addEventListener('pointerdown', (e) => (mouse = e.pointerType === 'mouse'), true)
  node.addEventListener(
    'dragstart',
    (e) => {
      if (mouse) return
      e.preventDefault()
      e.stopImmediatePropagation()
    },
    true
  )
}
