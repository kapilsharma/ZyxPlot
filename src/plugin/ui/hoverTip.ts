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
  if (tip && host?.isConnected) return tip
  host = document.body.createDiv({ cls: 'zyx-plot zyx-tip-host' })
  tip = host.createDiv({ cls: 'card-hover-tip', attr: { role: 'tooltip' } })
  tip.setCssStyles({ display: 'none' })
  return tip
}

export function showCardHoverTip(anchor: HTMLElement, text: string): void {
  if (timer !== null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = null
    if (!anchor.isConnected) return
    const t = ensure()
    t.textContent = text
    t.setCssStyles({ display: '', visibility: 'hidden' })
    const r = anchor.getBoundingClientRect()
    const pos = placeTip(
      { left: r.left, top: r.top, width: r.width, height: r.height },
      { width: t.offsetWidth, height: t.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }
    )
    t.setCssStyles({ left: `${pos.left}px`, top: `${pos.top}px`, visibility: '' })
  }, HOVER_TIP_DELAY)
}

export function hideCardHoverTip(): void {
  if (timer !== null) window.clearTimeout(timer)
  timer = null
  if (tip) tip.setCssStyles({ display: 'none' })
}

/** Remove the tip host (plugin unload). */
export function disposeHoverTip(): void {
  hideCardHoverTip()
  host?.remove()
  host = null
  tip = null
}
