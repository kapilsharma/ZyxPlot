/**
 * Just enough of Obsidian for the UI smoke tests to run in jsdom: the DOM
 * helpers Obsidian adds to HTMLElement, and light stand-ins for the classes the
 * views use. It checks the views render and react without crashing; how they
 * look is checked in Obsidian itself.
 */
type Opts = { cls?: string | string[]; text?: string; attr?: Record<string, string | number | boolean | null>; value?: string; href?: string; type?: string }

function apply(el: HTMLElement, o?: Opts | string): HTMLElement {
  if (!o) return el
  if (typeof o === 'string') {
    el.className = o
    return el
  }
  if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(' ') : o.cls
  if (o.text !== undefined) el.textContent = o.text
  if (o.attr) for (const [k, v] of Object.entries(o.attr)) if (v !== null && v !== false) el.setAttribute(k, String(v))
  if (o.value !== undefined) (el as HTMLInputElement).value = o.value
  if (o.href) el.setAttribute('href', o.href)
  if (o.type) el.setAttribute('type', o.type)
  return el
}

export function installDomHelpers(): void {
  const P = HTMLElement.prototype as unknown as Record<string, unknown>
  P.createEl = function (this: HTMLElement, tag: string, o?: Opts | string) {
    const el = apply(document.createElement(tag), o)
    this.appendChild(el)
    return el
  }
  P.createDiv = function (this: HTMLElement, o?: Opts | string) {
    return (this as unknown as { createEl: (t: string, o?: Opts | string) => HTMLElement }).createEl('div', o)
  }
  P.createSpan = function (this: HTMLElement, o?: Opts | string) {
    return (this as unknown as { createEl: (t: string, o?: Opts | string) => HTMLElement }).createEl('span', o)
  }
  P.empty = function (this: HTMLElement) {
    while (this.firstChild) this.removeChild(this.firstChild)
  }
  P.addClass = function (this: HTMLElement, ...c: string[]) {
    this.classList.add(...c.filter(Boolean))
  }
  P.removeClass = function (this: HTMLElement, ...c: string[]) {
    this.classList.remove(...c)
  }
  P.toggleClass = function (this: HTMLElement, c: string, on: boolean) {
    this.classList.toggle(c, on)
  }
  P.setText = function (this: HTMLElement, t: string) {
    this.textContent = t
  }
  P.appendText = function (this: HTMLElement, t: string) {
    this.append(t)
  }
  P.setAttr = function (this: HTMLElement, k: string, v: string) {
    this.setAttribute(k, v)
  }
  P.setCssStyles = function (this: HTMLElement, styles: Partial<CSSStyleDeclaration>) {
    Object.assign(this.style, styles)
  }
  P.setCssProps = function (this: HTMLElement, props: Record<string, string>) {
    for (const [k, v] of Object.entries(props)) this.style.setProperty(k, v)
  }
  const g = globalThis as unknown as Record<string, unknown>
  // Obsidian's global createEl / createDiv: a detached element.
  if (!g.createEl) g.createEl = (tag: string, o?: Opts | string) => apply(document.createElement(tag), o)
  if (!g.createDiv) g.createDiv = (o?: Opts | string) => apply(document.createElement('div'), o)
  // Obsidian's popout-window helpers (#51): the window in use, and checks that
  // work across windows. jsdom has one window, so they are the plain ones.
  if (!g.activeDocument) g.activeDocument = document
  if (!g.createFragment) {
    g.createFragment = (fill?: (f: DocumentFragment) => void): DocumentFragment => {
      const f = document.createDocumentFragment()
      fill?.(f)
      return f
    }
  }
  const N = Node.prototype as unknown as Record<string, unknown>
  if (!N.instanceOf) N.instanceOf = function (this: Node, type: new () => unknown) {
    return this instanceof type
  }
  if (!('doc' in Node.prototype)) {
    Object.defineProperty(Node.prototype, 'doc', { configurable: true, get(this: Node) { return this.ownerDocument ?? this } })
  }
  const F = DocumentFragment.prototype as unknown as Record<string, unknown>
  if (!F.appendText) F.appendText = function (this: DocumentFragment, t: string) {
    this.append(t)
  }
  if (!g.ResizeObserver) {
    g.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  }
  if (!g.requestAnimationFrame) g.requestAnimationFrame = (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0)
  if (!g.cancelAnimationFrame) g.cancelAnimationFrame = (id: number) => clearTimeout(id)
}

/** The parts of the `obsidian` module the views import. */
export function obsidianModule(): Record<string, unknown> {
  /** A component (text box, dropdown, button…) whose setters all chain; `inputEl` is a real element. */
  const component = (inputEl: HTMLElement): unknown => {
    const target: Record<string | symbol, unknown> = { inputEl, buttonEl: inputEl, selectEl: inputEl }
    const proxy: unknown = new Proxy(target, { get: (t, p) => (p in t ? t[p] : () => proxy) })
    return proxy
  }
  /** Obsidian's Setting: each add* puts a real control in the row and hands the callback a chaining component. */
  class Setting {
    settingEl: HTMLElement
    constructor(public containerEl: HTMLElement) {
      this.settingEl = containerEl.appendChild(document.createElement('div'))
      this.settingEl.className = 'setting-item'
      const control = (tag: string) => (cb?: (c: unknown) => void) => {
        const node = this.settingEl.appendChild(document.createElement(tag))
        cb?.(component(node))
        return proxy
      }
      const methods: Record<string, unknown> = {
        addText: control('input'),
        addTextArea: control('textarea'),
        addDropdown: control('select'),
        addToggle: control('input'),
        addSlider: control('input'),
        addColorPicker: control('input'),
        addButton: control('button'),
        addExtraButton: control('button')
      }
      const proxy: unknown = new Proxy(this, {
        get: (t, p) => (p in methods ? methods[p as string] : p in t ? (t as unknown as Record<string | symbol, unknown>)[p] : () => proxy)
      })
      return proxy as Setting
    }
  }
  /** A menu item as the tests see it: its title, tick, and what a click does. */
  interface StubMenuEntry {
    title: string
    checked: boolean | null
    disabled: boolean
    click: () => void
  }
  class Menu {
    /** The menus shown, most recent last, so a test can read and click them. */
    static shown: Menu[] = []
    items: string[] = []
    entries: StubMenuEntry[] = []
    addItem(fn: (i: unknown) => void): this {
      const entry: StubMenuEntry = { title: '', checked: null, disabled: false, click: () => {} }
      const setters: Record<string, (v: never) => unknown> = {
        // A title can be a fragment (a colour swatch and its name, #38): keep its text.
        setTitle: (s: string | DocumentFragment) => {
          const text = typeof s === 'string' ? s : (s.textContent ?? '')
          entry.title = text
          this.items.push(text)
        },
        setChecked: (c: boolean | null) => (entry.checked = c),
        setDisabled: (d: boolean) => (entry.disabled = d),
        onClick: (f: () => void) => (entry.click = f)
      }
      const chain: unknown = new Proxy(
        {},
        { get: (_t, p) => (v: never) => (p in setters && setters[p as string](v), chain) }
      )
      fn(chain)
      this.entries.push(entry)
      return this
    }
    addSeparator(): this {
      return this
    }
    showAtMouseEvent(): void {
      Menu.shown.push(this)
    }
    showAtPosition(): void {
      Menu.shown.push(this)
    }
  }
  class Component {
    load(): void {}
    unload(): void {}
    register(): void {}
    registerEvent(): void {}
    addChild<T>(c: T): T {
      return c
    }
    removeChild<T>(c: T): T {
      return c
    }
  }
  class ItemView extends Component {
    contentEl = document.createElement('div')
    app: unknown
    constructor(public leaf: unknown) {
      super()
    }
  }
  class Modal {
    contentEl = document.createElement('div')
    modalEl = document.createElement('div')
    constructor(public app: unknown) {}
    open(): void {}
    close(): void {}
    setTitle(): this {
      return this
    }
  }
  return {
    Setting,
    Menu,
    Component,
    ItemView,
    Modal,
    FuzzySuggestModal: Modal,
    PluginSettingTab: class {},
    Plugin: class {},
    Notice: class {},
    // Desktop, unless a test says otherwise (#47).
    Platform: { isMobile: false, isDesktop: true },
    TFile: class {},
    TFolder: class {},
    MarkdownRenderer: { render: async () => {} },
    normalizePath: (p: string) => p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, ''),
    parseYaml: () => ({}),
    stringifyYaml: () => '',
    Keymap: { isModEvent: (e: MouseEvent) => e.ctrlKey || e.metaKey },
    // An icon: a bare svg named for it, as Obsidian's has the lucide-<name> class.
    setIcon: (parent: HTMLElement, name: string) => {
      const svg = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('class', `svg-icon lucide-${name}`)
      parent.replaceChildren(svg)
    },
    parseLinktext: (linktext: string) => {
      const i = linktext.indexOf('#')
      return i < 0 ? { path: linktext, subpath: '' } : { path: linktext.slice(0, i), subpath: linktext.slice(i) }
    }
  }
}
