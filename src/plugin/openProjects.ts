import { normalize } from '@main/data/paths'

/**
 * The projects open in the plugin, one store each (#163, epic #161).
 *
 * Kept apart from the plugin class so the two rules that need care can be
 * tested without Obsidian: which project a vault path belongs to, and when a
 * project nobody looks at any more is let go.
 */

/** What the registry needs of a store. */
export interface Held {
  readonly root: string
  dispose(): void
}

/** How long a project stays held after its last tab closes (#161, decision 2). */
export const FREE_MS = 5000

/** `path` relative to `root`, or null when it lies outside. Both normalized. */
export function relativeTo(root: string, path: string): string | null {
  if (root === '') return path
  return path.startsWith(root + '/') ? path.slice(root.length + 1) : null
}

export class OpenProjects<S extends Held> {
  /** Normalized root → its store. */
  private readonly stores = new Map<string, S>()
  /** Normalized root → when its store was added: a store is never freed younger than `FREE_MS`. */
  private readonly added = new Map<string, number>()
  private timer: number | null = null

  /**
   * `inUse(root)` says whether any tab still shows the project at `root`
   * (normalized); `release(store)` lets go of one that has none.
   */
  constructor(
    private readonly inUse: (root: string) => boolean,
    private readonly release: (store: S) => void
  ) {}

  get(root: string): S | null {
    return this.stores.get(normalize(root)) ?? null
  }

  add(store: S): void {
    const key = normalize(store.root)
    const old = this.stores.get(key)
    if (old && old !== store) old.dispose()
    this.stores.set(key, store)
    this.added.set(key, Date.now())
    // Opened for a tab that is about to show it; if none ever does, let it go.
    this.sweepSoon()
  }

  /** Every open store, oldest first. */
  all(): S[] {
    return [...this.stores.values()]
  }

  /**
   * The store whose project holds `path`, and the path inside it. When one
   * project sits in another's folder (link files allow it), the inner one, the
   * longest root, wins.
   */
  owner(path: string): { store: S; rel: string } | null {
    const p = normalize(path)
    let best: { store: S; rel: string; len: number } | null = null
    for (const [root, store] of this.stores) {
      const rel = relativeTo(root, p)
      if (rel !== null && (best === null || root.length > best.len)) best = { store, rel, len: root.length }
    }
    return best && { store: best.store, rel: best.rel }
  }

  /**
   * The project a command acts on (#164), in this order: the project the active
   * tab shows (`activeRoot`, a Zyx Plot view or link file); the one holding the
   * file in the active tab (`activeFile`, a card's or character's note); the one
   * whose tab was last active (`lastRoot`); the one opened last. Only open
   * projects count; null when none is.
   */
  front(activeRoot: string | null, activeFile: string | null, lastRoot: string | null): S | null {
    return (
      (activeRoot !== null ? this.get(activeRoot) : null) ??
      (activeFile !== null ? this.owner(activeFile)?.store : null) ??
      (lastRoot !== null ? this.get(lastRoot) : null) ??
      this.all().at(-1) ??
      null
    )
  }

  /** Let go of the project at `root` now (its folder moved away, or no tab shows it). */
  free(root: string): void {
    const key = normalize(root)
    const store = this.stores.get(key)
    if (!store) return
    this.stores.delete(key)
    this.added.delete(key)
    store.dispose()
    this.release(store)
  }

  /**
   * Tabs changed: in `FREE_MS`, free every project no tab shows. A tab closed
   * and another of the same project opened meanwhile keeps it, read once.
   */
  sweepSoon(): void {
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => {
      this.timer = null
      this.sweep()
    }, FREE_MS)
  }

  /**
   * Free every project no tab shows, now, except one opened in the last
   * `FREE_MS` (its tab may not be there yet); a later sweep sees to that one.
   */
  sweep(): void {
    const now = Date.now()
    let young = false
    for (const root of [...this.stores.keys()]) {
      if (now - (this.added.get(root) ?? 0) < FREE_MS) young = true
      else if (!this.inUse(root)) this.free(root)
    }
    if (young) this.sweepSoon()
  }

  /** The plugin is unloading: dispose every store, release nothing. */
  dispose(): void {
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.timer = null
    for (const store of this.stores.values()) store.dispose()
    this.stores.clear()
    this.added.clear()
  }
}
