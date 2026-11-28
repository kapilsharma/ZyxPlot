/** Small DOM helpers for the views (plain TypeScript, no framework). */

type Attrs = Record<string, string | number | boolean | undefined | null>

export interface ElOptions {
  cls?: string | (string | false | null | undefined)[]
  text?: string
  title?: string
  attr?: Attrs
  style?: Record<string, string | number | undefined>
  /** Event listeners, e.g. `{ click: (e) => … }`. */
  on?: { [K in keyof HTMLElementEventMap]?: (e: HTMLElementEventMap[K]) => void }
}

/** Create an element with classes, text, attributes, inline styles and listeners. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts: ElOptions = {},
  children: (Node | string | null | undefined | false)[] = []
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  const cls = Array.isArray(opts.cls) ? opts.cls.filter(Boolean).join(' ') : opts.cls
  if (cls) node.className = cls
  if (opts.text !== undefined) node.textContent = opts.text
  if (opts.title) node.title = opts.title
  if (opts.attr) {
    for (const [k, v] of Object.entries(opts.attr)) {
      if (v === undefined || v === null || v === false) continue
      node.setAttribute(k, v === true ? '' : String(v))
    }
  }
  if (opts.style) {
    for (const [k, v] of Object.entries(opts.style)) {
      if (v === undefined) continue
      if (k.startsWith('--')) node.style.setProperty(k, String(v))
      else (node.style as unknown as Record<string, string>)[k] = typeof v === 'number' ? `${v}px` : v
    }
  }
  if (opts.on) {
    for (const [type, fn] of Object.entries(opts.on)) node.addEventListener(type, fn as EventListener)
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue
    node.append(typeof c === 'string' ? document.createTextNode(c) : c)
  }
  return node
}

/** Throttle a handler to once per animation frame, keeping the latest event. */
export function rafThrottle<E>(fn: (e: E) => void): { run: (e: E) => void; flush: () => void } {
  let pending = false
  let last: E | null = null
  return {
    run(e: E) {
      last = e
      if (pending) return
      pending = true
      requestAnimationFrame(() => {
        if (!pending) return
        pending = false
        if (last !== null) fn(last)
      })
    },
    flush() {
      if (pending && last !== null) fn(last)
      pending = false
      last = null
    }
  }
}
