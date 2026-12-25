import { App, Modal, Setting } from 'obsidian'
import { DEFAULT_ROW_LABEL, DEFAULT_TIMELINE_LABEL, levelLabel, readMeta, type ProjectMeta } from '@shared/project'
import { DEFAULT_CARD_STATUSES } from '@shared/cardStatus'
import type { ProjectKind } from '@shared/types'
import { api } from '../../storyline/preload'
import type { ProjectStore } from '../store'
import type ZyxPlotPlugin from '../main'
import { NOTE_VIEW_DESC, NOTE_VIEW_OPTIONS, asNoteView } from '../settings'
import { calendarProblems, serializeCalendars, type Calendar } from '../../core/calendars'
import { boardsOnProjectLevel, cardsHiddenByLevel, hiddenCardsMessage } from '../../core/manuscriptLevelChange'
import { confirmAction } from '../ui/prompt'
import { boardsWithoutStructure, structureChoices, structureTemplate, withStructureChosen } from '../../core/structures'
import { orderedColumnIds } from '@renderer/components/board/grid-utils'
import type { BoardData } from '@shared/ipc'

/**
 * The Project section of StoryLine's Settings: name, column levels, the
 * Manuscript row, row label, project kind and card statuses. Saved to
 * project.json through StoryLine's `saveProjectMeta`.
 */
export class ProjectSettingsModal extends Modal {
  private meta!: ProjectMeta
  /** The calendars being edited (#58); saved with the rest on "Save project settings". */
  private calendars: Calendar[] = []
  private problemEl: HTMLElement | null = null

  constructor(
    app: App,
    private readonly store: ProjectStore,
    /** The plugin, for the General section (StoryLine keeps "Note opened from a board" there). */
    private readonly plugin?: ZyxPlotPlugin
  ) {
    super(app)
  }

  override onOpen(): void {
    this.modalEl.addClass('zyx-plot', 'zyx-form')
    this.setTitle('Project settings')
    const project = this.store.snapshot?.project
    if (!project) return
    this.meta = structuredClone(readMeta(project))
    this.calendars = this.store.calendars.map((c) => ({ ...c }))
    this.draw()
  }

  private draw(): void {
    const { contentEl, meta } = this
    const ro = this.store.readOnly
    contentEl.empty()
    const set = <K extends keyof ProjectMeta>(key: K, value: ProjectMeta[K], redraw = false): void => {
      meta[key] = value
      if (redraw) this.draw()
    }

    if (this.plugin) {
      const plugin = this.plugin
      new Setting(contentEl).setName('General').setHeading()
      new Setting(contentEl)
        .setName('Note opened from a board')
        .setDesc(NOTE_VIEW_DESC)
        .addDropdown((d) =>
          d
            .addOption('tab', NOTE_VIEW_OPTIONS.tab)
            .addOption('popup', NOTE_VIEW_OPTIONS.popup)
            .addOption('panel', NOTE_VIEW_OPTIONS.panel)
            .setValue(plugin.prefs.boardNoteView)
            .onChange((v) => {
              plugin.prefs.boardNoteView = asNoteView(v)
              void plugin.saveSettings()
            })
        )
      new Setting(contentEl).setDesc('Card size, image cards, progress colours and family-tree sizes are under Obsidian’s Settings → Zyx Plot.')
      new Setting(contentEl).setName('Project').setHeading()
    }

    new Setting(contentEl).setName('Project name').addText((t) => t.setValue(meta.name).onChange((v) => set('name', v)))

    new Setting(contentEl)
      .setName('Column levels')
      .setDesc('Outermost first: "Novel", "Part", "Chapter", "Scene". The last level is what cards sit on; the others group it and can each carry a note. One level is a plain list.')
      .setHeading()
    const levels = meta.timelineLevelLabels
    levels.forEach((label, i) => {
      new Setting(contentEl)
        .setName(`Level ${i + 1}`)
        .addText((t) =>
          t
            .setPlaceholder(i === levels.length - 1 ? DEFAULT_TIMELINE_LABEL : `Level ${i + 1}`)
            .setValue(label)
            .onChange((v) => (levels[i] = v))
        )
        .addExtraButton((b) =>
          b
            .setIcon('x')
            .setTooltip('Remove this level')
            .setDisabled(levels.length === 1)
            .onClick(() => set('timelineLevelLabels', levels.filter((_, idx) => idx !== i), true))
        )
    })
    new Setting(contentEl)
      .addButton((b) => b.setButtonText('+ Level above').onClick(() => set('timelineLevelLabels', ['', ...levels], true)))
      .addButton((b) => b.setButtonText('+ Level below').onClick(() => set('timelineLevelLabels', [...levels, ''], true)))

    new Setting(contentEl)
      .setName('Manuscript row')
      .setDesc('A row on top of the boards for quick notes on the text and links to where it is written, one cell per column at this level. A board can have its own level: right-click its tab → Edit board…. Show or hide it on a board with 👀 in that board’s toolbar.')
      .addDropdown((d) => {
        d.selectEl.addClass('zyx-manuscript-level')
        d.addOption('', 'Off')
        for (const [i, label] of levels.entries()) {
          d.addOption(String(i), label.trim() || (i === levels.length - 1 ? DEFAULT_TIMELINE_LABEL : `Level ${i + 1}`))
        }
        if (meta.manuscriptLevel !== null && meta.manuscriptLevel >= levels.length) d.addOption(String(meta.manuscriptLevel), `Level ${meta.manuscriptLevel + 1}`)
        d.setValue(meta.manuscriptLevel === null ? '' : String(meta.manuscriptLevel)).onChange((v) => set('manuscriptLevel', v === '' ? null : Number(v)))
      })

    new Setting(contentEl)
      .setName('Default story structure')
      .setDesc('The guide drawn above the Manuscript row: Hero’s Journey, Save the Cat, or none. New boards start with it, and when you change it you can add it to the boards that have none. Each board can change its own: right-click its tab → Edit board….')
      .addDropdown((d) => {
        d.selectEl.addClass('zyx-default-structure')
        const choices = structureChoices(null)
        for (const c of choices) d.addOption(c.value, c.label)
        // One this version doesn't know (written by hand, or by a later version) stays selectable.
        const now = meta.defaultStructure ?? ''
        if (!choices.some((c) => c.value === now)) d.addOption(now, now)
        d.setValue(now).onChange((v) => set('defaultStructure', v === '' ? null : v))
      })

    new Setting(contentEl)
      .setName('Row label')
      .setDesc('What the rows are called: "Characters", "Topics", "Phases".')
      .addText((t) => t.setPlaceholder(DEFAULT_ROW_LABEL).setValue(meta.rowLabel).onChange((v) => set('rowLabel', v)))

    new Setting(contentEl)
      .setName('Project kind')
      .setDesc('A general project hides the family tree and the family fields on a row.')
      .addDropdown((d) =>
        d
          .addOption('story', 'Story — rows are people')
          .addOption('general', 'General — rows are anything else')
          .setValue(meta.kind)
          .onChange((v) => set('kind', v as ProjectKind))
      )

    new Setting(contentEl)
      .setName('Card statuses')
      .setDesc('Where a scene stands. The icon shows at the left of its card. Changing an icon or meaning updates every card; a removed status stops showing.')
      .setHeading()
    const statuses = meta.cardStatuses
    statuses.forEach((s, i) => {
      new Setting(contentEl)
        .addText((t) => {
          t.setPlaceholder('🙂').setValue(s.icon).onChange((v) => (s.icon = v))
          t.inputEl.addClass('status-icon-input')
        })
        .addText((t) => t.setPlaceholder('What this status means').setValue(s.label).onChange((v) => (s.label = v)))
        .addExtraButton((b) =>
          b
            .setIcon('arrow-up')
            .setDisabled(i === 0)
            .onClick(() => {
              ;[statuses[i - 1], statuses[i]] = [statuses[i], statuses[i - 1]]
              this.draw()
            })
        )
        .addExtraButton((b) =>
          b
            .setIcon('arrow-down')
            .setDisabled(i === statuses.length - 1)
            .onClick(() => {
              ;[statuses[i + 1], statuses[i]] = [statuses[i], statuses[i + 1]]
              this.draw()
            })
        )
        .addExtraButton((b) => b.setIcon('x').setTooltip('Remove this status').onClick(() => set('cardStatuses', statuses.filter((_, idx) => idx !== i), true)))
    })
    new Setting(contentEl)
      .addButton((b) => b.setButtonText('+ Status').onClick(() => set('cardStatuses', [...statuses, { id: '', icon: '', label: '' }], true)))
      .addButton((b) => b.setButtonText('Reset to defaults').onClick(() => set('cardStatuses', structuredClone(DEFAULT_CARD_STATUSES), true)))

    this.drawCalendars(contentEl)

    const foot = new Setting(contentEl).setDesc(this.store.root || '(vault root)')
    foot.addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
    foot.addButton((b) =>
      b
        .setButtonText('Save project settings')
        .setCta()
        .setDisabled(ro)
        .onClick(async () => {
          if (!meta.name.trim()) return
          const problems = calendarProblems(this.calendars)
          if (problems.length) {
            this.problemEl?.setText(problems[0])
            this.problemEl?.scrollIntoView({ block: 'nearest' })
            return
          }
          if (!(await this.confirmManuscriptLevel())) return
          const addTo = await this.boardsForNewDefault()
          await this.store.mutate((root) => api.saveProjectMeta(root, meta))
          for (const b of addTo) {
            // Only offered when the new default is a structure, so it is one here.
            const next = withStructureChosen(b.board, meta.defaultStructure, orderedColumnIds(b.timeline, b.colGroups))
            await this.store.mutate((root) => api.saveBoard(root, next))
          }
          if (serializeCalendars(this.calendars) !== serializeCalendars(this.store.calendars)) await this.store.saveCalendars(this.calendars)
          this.close()
        })
    )
  }

  /**
   * #147: when the default story structure changes to one, offer it to the
   * boards that have never had a structure; the default alone only reaches
   * boards made later. The boards to add it to, or none when declined.
   */
  private async boardsForNewDefault(): Promise<BoardData[]> {
    const snapshot = this.store.snapshot
    const id = this.meta.defaultStructure
    if (!snapshot || !id || id === readMeta(snapshot.project).defaultStructure) return []
    const template = structureTemplate(id)
    const without = new Set(boardsWithoutStructure(snapshot.boards.map((d) => d.board)))
    const boards = snapshot.boards.filter((d) => without.has(d.board))
    if (!template || boards.length === 0) return []
    const names = boards.map((b) => b.board.name).join(', ')
    const ok = await confirmAction(this.app, {
      title: `Show ${template.name} on your boards?`,
      message: `Also show ${template.name} on ${boards.length === 1 ? 'the board' : `the ${boards.length} boards`} with no structure yet: ${names}? Either way, new boards start with it.`,
      cta: 'Show it'
    })
    return ok ? boards : []
  }

  /**
   * Ask before saving a Manuscript level that would hide manuscript cards
   * (#121). On Cancel nothing is saved and the dropdown goes back to the saved
   * level; the other edits stay in the open dialog.
   */
  private async confirmManuscriptLevel(): Promise<boolean> {
    const snapshot = this.store.snapshot
    if (!snapshot) return true
    const saved = readMeta(snapshot.project).manuscriptLevel
    // Boards with a level of their own (#106) don't follow the project's.
    const count = cardsHiddenByLevel(boardsOnProjectLevel(snapshot.boards), saved, this.meta.manuscriptLevel)
    if (saved === null || count === 0) return true
    const ok = await confirmAction(this.app, {
      title: 'Hide manuscript cards?',
      message: hiddenCardsMessage(count, levelLabel(snapshot.project, saved)),
      cta: 'Hide and save'
    })
    if (!ok) {
      this.meta.manuscriptLevel = saved
      this.draw()
    }
    return ok
  }

  /**
   * Calendars (#58): saved to calendars.json, not project.json (StoryLine drops
   * project.json keys it doesn't know). Dates are always stored as Gregorian
   * years; these calendars are only ever calculated from them.
   */
  private drawCalendars(contentEl: HTMLElement): void {
    const list = this.calendars
    new Setting(contentEl)
      .setName('Calendars')
      .setDesc('Your story’s own calendars, besides Gregorian. Each starts at its year 1 in a Gregorian year, and its year lasts a number of Earth years: Visok, VC, 376640 BC, 20. Dates are saved as Gregorian years; other calendars are worked out from them.')
      .setHeading()
    list.forEach((c, i) => {
      const s = new Setting(contentEl)
        .addText((t) => t.setPlaceholder('Name').setValue(c.name).onChange((v) => (c.name = v)))
        .addText((t) => {
          t.setPlaceholder('Short').setValue(c.short).onChange((v) => (c.short = v))
          t.inputEl.addClass('zyx-calendar-short')
        })
        .addText((t) => t.setPlaceholder('Year 1 starts, e.g. 376640 BC').setValue(c.start).onChange((v) => (c.start = v)))
        .addText((t) => {
          t.setPlaceholder('Earth years per year')
            .setValue(Number.isFinite(c.yearLength) ? String(c.yearLength) : '')
            .onChange((v) => (c.yearLength = v.trim() === '' ? Number.NaN : Number(v)))
          t.inputEl.addClass('zyx-calendar-length')
        })
        .addExtraButton((b) =>
          b
            .setIcon('arrow-up')
            .setDisabled(i === 0)
            .onClick(() => {
              ;[list[i - 1], list[i]] = [list[i], list[i - 1]]
              this.draw()
            })
        )
        .addExtraButton((b) =>
          b
            .setIcon('arrow-down')
            .setDisabled(i === list.length - 1)
            .onClick(() => {
              ;[list[i + 1], list[i]] = [list[i], list[i + 1]]
              this.draw()
            })
        )
        .addExtraButton((b) =>
          b
            .setIcon('x')
            .setTooltip('Remove this calendar')
            .onClick(() => {
              list.splice(i, 1)
              this.draw()
            })
        )
      s.settingEl.addClass('zyx-calendar-row')
    })
    new Setting(contentEl).addButton((b) =>
      b.setButtonText('+ Calendar').onClick(() => {
        list.push({ name: '', short: '', start: '', yearLength: 1 })
        this.draw()
      })
    )
    this.problemEl = contentEl.createDiv({ cls: 'zyx-calendar-problem' })
  }

  override onClose(): void {
    this.contentEl.empty()
  }
}
