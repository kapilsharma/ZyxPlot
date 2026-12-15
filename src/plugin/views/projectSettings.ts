import { App, Modal, Setting } from 'obsidian'
import { DEFAULT_ROW_LABEL, DEFAULT_TIMELINE_LABEL, readMeta, type ProjectMeta } from '@shared/project'
import { DEFAULT_CARD_STATUSES } from '@shared/cardStatus'
import type { ProjectKind } from '@shared/types'
import { api } from '../../storyline/preload'
import type { ProjectStore } from '../store'
import type ZyxPlotPlugin from '../main'
import { NOTE_VIEW_DESC, NOTE_VIEW_OPTIONS, asNoteView } from '../settings'

/**
 * The Project section of StoryLine's Settings: name, column levels, the
 * Manuscript row, row label, project kind and card statuses. Saved to
 * project.json through StoryLine's `saveProjectMeta`.
 */
export class ProjectSettingsModal extends Modal {
  private meta!: ProjectMeta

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
      .setDesc('A row on top of every board for the novel itself, one cell per column at this level. Show or hide it per board with 📖.')
      .addDropdown((d) => {
        d.addOption('', 'Off')
        for (const [i, label] of levels.entries()) {
          d.addOption(String(i), label.trim() || (i === levels.length - 1 ? DEFAULT_TIMELINE_LABEL : `Level ${i + 1}`))
        }
        if (meta.manuscriptLevel !== null && meta.manuscriptLevel >= levels.length) d.addOption(String(meta.manuscriptLevel), `Level ${meta.manuscriptLevel + 1}`)
        d.setValue(meta.manuscriptLevel === null ? '' : String(meta.manuscriptLevel)).onChange((v) => set('manuscriptLevel', v === '' ? null : Number(v)))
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
          t.inputEl.setCssStyles({ width: '3.5em' })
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

    const foot = new Setting(contentEl).setDesc(this.store.root || '(vault root)')
    foot.addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
    foot.addButton((b) =>
      b
        .setButtonText('Save project settings')
        .setCta()
        .setDisabled(ro)
        .onClick(async () => {
          if (!meta.name.trim()) return
          await this.store.mutate((root) => api.saveProjectMeta(root, meta))
          this.close()
        })
    )
  }

  override onClose(): void {
    this.contentEl.empty()
  }
}
