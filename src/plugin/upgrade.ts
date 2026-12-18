import { App, Modal, Setting } from 'obsidian'
import type { MigrationReport, MigrationRename } from '@main/data/migrate'
import { rootLabel } from './projects'

/**
 * Zyx Plot #82: upgrading a project to the 2.0 format (schema 5) is asked, never
 * silent. After it, Zyx Plot 1.x opens the project read-only, which matters to an
 * author whose vault syncs to a device that hasn't updated yet.
 */
export function askUpgrade(app: App, root: string, from: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false
    const finish = (v: boolean): void => {
      if (done) return
      done = true
      resolve(v)
    }
    new (class extends Modal {
      override onOpen(): void {
        this.setTitle('Upgrade this project?')
        const el = this.contentEl
        el.createEl('p', {
          text: `"${rootLabel(root)}" was saved in an older format (schema ${from}). Zyx Plot 2 upgrades it before opening it: characters, family trees and pictures move from each board to the project, so boards can share characters.`
        })
        el.createEl('p', { text: 'A backup is saved in the project folder first (.zn-story-line-backup-v4).' })
        el.createEl('p', {
          text: 'After the upgrade, Zyx Plot 1.x opens this project read-only. If you use this vault on other devices, update Zyx Plot there too.'
        })
        new Setting(el)
          .addButton((b) => b.setButtonText('Not now').onClick(() => this.close()))
          .addButton((b) =>
            b
              .setButtonText('Upgrade')
              .setCta()
              .onClick(() => {
                finish(true)
                this.close()
              })
          )
      }
      override onClose(): void {
        finish(false)
        this.contentEl.empty()
      }
    })(app).open()
  })
}

const KIND_LABEL: Record<MigrationRename['kind'], string> = {
  character: 'Characters',
  view: 'Family trees',
  asset: 'Pictures'
}

/**
 * What the upgrade renamed. Two boards that each had a character with the same
 * id may hold one person or two, so nothing is merged: the author checks the
 * list and merges the real duplicates in the Characters tab.
 */
export class UpgradeReportModal extends Modal {
  constructor(
    app: App,
    private readonly root: string,
    private readonly report: MigrationReport
  ) {
    super(app)
  }

  override onOpen(): void {
    this.setTitle('Project upgraded')
    const el = this.contentEl
    el.createEl('p', {
      text: `"${rootLabel(this.root)}" now keeps its characters, family trees and pictures at project level. Some of them had the same name on two boards, so the later board's copy was renamed. Nothing was merged.`
    })
    for (const kind of ['character', 'view', 'asset'] as const) {
      const rows = this.report.renames.filter((r) => r.kind === kind)
      if (rows.length === 0) continue
      el.createEl('h4', { text: KIND_LABEL[kind] })
      const list = el.createEl('ul')
      for (const r of rows) {
        const what = r.name ? `${r.name} (${r.from})` : r.from
        list.createEl('li', { text: `${what} on board "${r.boardId}" is now ${r.to}` })
      }
    }
    if (this.report.renames.some((r) => r.kind === 'character')) {
      el.createEl('p', {
        text: 'If two of these are the same person, merge them in the Characters tab: right-click the duplicate and choose Merge into…'
      })
    }
    new Setting(el).addButton((b) => b.setButtonText('OK').setCta().onClick(() => this.close()))
  }

  override onClose(): void {
    this.contentEl.empty()
  }
}
