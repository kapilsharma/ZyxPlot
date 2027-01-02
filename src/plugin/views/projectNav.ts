import { setIcon, type WorkspaceLeaf } from 'obsidian'
import type { Project } from '@shared/types'
import { hasFamilyFeatures, rowLabel, timelineLabel } from '@shared/project'
import { pluralize } from '@renderer/lib/text'
import type ZyxPlotPlugin from '../main'
import type { ProjectStore } from '../store'
import { ProjectSettingsModal } from './projectSettings'

/** The view types the tab strip switches between (registered in main.ts). */
export const NAV_VIEWS = {
  boards: 'zyx-plot-board',
  characters: 'zyx-plot-characters',
  family: 'zyx-plot-family',
  places: 'zyx-plot-places',
  timeline: 'zyx-plot-timeline'
} as const
export type NavTab = keyof typeof NAV_VIEWS | 'settings'

/**
 * StoryLine's project header: the project name and the tabs Boards,
 * Characters, Family, Chapters and Settings (ProjectView.tsx), and Places (#115). The axis tabs
 * use the project's own labels; Family is hidden for a general project.
 * Notes is left out on purpose: notes are ordinary Obsidian files here.
 *
 * A tab click switches *this* Obsidian tab to the other view, carrying the
 * board along, so the project behaves like one window as in StoryLine.
 * Settings opens the project settings.
 */
export function renderProjectNav(
  parent: HTMLElement,
  opts: { plugin: ZyxPlotPlugin; store: ProjectStore; leaf: WorkspaceLeaf; current: NavTab; boardId: string | null }
): void {
  const { plugin, store, current } = opts
  const project = store.snapshot?.project
  if (!project) return
  const head = parent.createDiv({ cls: 'project-head' })
  const title = head.createDiv({ cls: 'project-title-row' })
  title.createEl('h1', { cls: 'project-title', text: project.name })
  // #160: the lock, beside the name in every view, so a locked project shows it.
  const lock = title.createEl('button', {
    cls: ['zyx-lock', 'clickable-icon', store.locked ? 'is-locked' : ''].join(' '),
    attr: {
      'aria-label': store.newerVersion
        ? 'Read-only: saved by a newer version of Zyx Plot'
        : store.locked
          ? 'Locked: nothing in this project can be changed. Click to unlock.'
          : 'Lock the project against accidental changes'
    }
  })
  setIcon(lock, store.readOnly ? 'lock' : 'lock-open')
  lock.disabled = store.newerVersion
  lock.addEventListener('click', () => void plugin.toggleLock(store))
  const nav = head.createEl('nav', { cls: 'tabs' })
  for (const t of projectTabs(project)) {
    const b = nav.createEl('button', { cls: ['tab', t.key === current ? 'active' : ''].join(' '), text: t.label })
    b.addEventListener('click', () => goToProjectTab(t.key, opts))
  }
  renderProjectBanner(parent, plugin, store)
}

/** The project's tabs, named with its own words. */
export function projectTabs(project: Project): Array<{ key: NavTab; label: string }> {
  return [
    { key: 'boards', label: 'Boards' },
    { key: 'characters', label: pluralize(rowLabel(project)) },
    ...(hasFamilyFeatures(project) ? [{ key: 'family' as const, label: 'Family' }] : []),
    { key: 'places', label: 'Places' },
    { key: 'timeline', label: pluralize(timelineLabel(project)) },
    { key: 'settings', label: 'Settings' }
  ]
}

/** Switch this Obsidian tab to another of the project's tabs, or open its settings. */
export function goToProjectTab(
  key: NavTab,
  opts: { plugin: ZyxPlotPlugin; store: ProjectStore; leaf: WorkspaceLeaf; current: NavTab; boardId: string | null }
): void {
  const { plugin, store, leaf, current, boardId } = opts
  if (key === 'settings') {
    new ProjectSettingsModal(plugin.app, store, plugin).open()
    return
  }
  if (key === current) return
  void leaf.setViewState({ type: NAV_VIEWS[key], active: true, state: { root: store.root, boardId } })
}

/** Why the project can't be changed, when it can't (#160). */
export function renderProjectBanner(parent: HTMLElement, plugin: ZyxPlotPlugin, store: ProjectStore): void {
  if (store.newerVersion) {
    parent.createDiv({ cls: 'zyx-banner', text: 'Read-only: this project was saved by a newer version. Update Zyx Plot to edit it.' })
  } else if (store.locked) {
    // #160: why nothing can be changed, and the way out.
    const bar = parent.createDiv({ cls: 'zyx-banner zyx-locked' })
    bar.createSpan({ text: '🔒 Locked: nothing in this project can be changed until you unlock it.' })
    bar.createEl('button', { text: 'Unlock' }).addEventListener('click', () => void plugin.toggleLock(store))
  }
}
