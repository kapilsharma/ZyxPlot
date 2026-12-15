import { placeTip } from '@renderer/lib/tooltip'

/**
 * A card's hover text (StoryLine #111): one app-wide tip, shown after the mouse
 * rests on a card, fixed-positioned on the body so the board's scroll box can't
 * clip it. Port of StoryLine's CardHoverTip, using the same `placeTip`.
 */
const HOVER_TIP_DELAY = 400

let host: HTMLElement | null = null
let tip: HTMLElement | null = null
let timer: number | null = null

function ensure(): HTMLElement {
  if (tip && host?.isConnected && host.doc === activeDocument) return tip
  host?.remove()
  // In the window being used (a popout has its own document, #51).
  host = activeDocument.body.createDiv({ cls: 'zyx-plot zyx-tip-host' })
  tip = host.createDiv({ cls: ['card-hover-tip', 'zyx-hidden'], attr: { role: 'tooltip' } })
  return tip
}

export function showCardHoverTip(anchor: HTMLElement, text: string): void {
  if (timer !== null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = null
    if (!anchor.isConnected) return
    const t = ensure()
    t.textContent = text
    // Shown but invisible while it is measured, then placed.
    t.removeClass('zyx-hidden')
    t.addClass('zyx-measuring')
    const r = anchor.getBoundingClientRect()
    const pos = placeTip(
      { left: r.left, top: r.top, width: r.width, height: r.height },
      { width: t.offsetWidth, height: t.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }
    )
    t.setCssStyles({ left: `${pos.left}px`, top: `${pos.top}px` })
    t.removeClass('zyx-measuring')
  }, HOVER_TIP_DELAY)
}

export function hideCardHoverTip(): void {
  if (timer !== null) window.clearTimeout(timer)
  timer = null
  if (tip) tip.addClass('zyx-hidden')
}

/** Remove the tip host (plugin unload). */
export function disposeHoverTip(): void {
  hideCardHoverTip()
  host?.remove()
  host = null
  tip = null
}
