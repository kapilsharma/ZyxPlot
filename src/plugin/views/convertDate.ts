import { App, Modal, Setting } from 'obsidian'
import { convertAll, parseYear, storeGregorian, type Calendar } from '../../core/calendars'

/**
 * "Convert a date" (#58): type a year in Gregorian or any of the project's
 * calendars, see it in all of them. Nothing is saved.
 */
export class ConvertDateModal extends Modal {
  constructor(
    app: App,
    private readonly calendars: readonly Calendar[]
  ) {
    super(app)
  }

  override onOpen(): void {
    this.modalEl.addClass('zyx-plot', 'zyx-form')
    this.setTitle('Convert a date')
    const { contentEl } = this
    const shorts = this.calendars.map((c) => c.short)
    const example = shorts.length ? `85000 BC, 1875 or 14583 ${shorts[0]}` : '85000 BC or 1875'
    new Setting(contentEl)
      .setDesc(
        shorts.length
          ? `A year in Gregorian or in ${shorts.join(', ')}. A leading ~ marks it approximate.`
          : 'This project has no calendars yet (add them in Project settings), so only Gregorian is shown.'
      )
      .addText((t) => {
        t.setPlaceholder(example).onChange((v) => this.show(v))
        t.inputEl.addClass('zyx-input-full')
        window.setTimeout(() => t.inputEl.focus(), 0)
      })
    this.resultEl = contentEl.createDiv({ cls: 'zyx-convert-result' })
  }

  private resultEl: HTMLElement | null = null

  private show(text: string): void {
    const el = this.resultEl
    if (!el) return
    el.empty()
    if (!text.trim()) return
    const r = parseYear(text, this.calendars)
    if (!r.ok) {
      el.createDiv({ cls: 'zyx-convert-error', text: r.error })
      return
    }
    const { astro, approx, rounded } = r.value
    const table = el.createEl('table', { cls: 'zyx-convert-table' })
    for (const row of convertAll(astro, this.calendars, approx)) {
      const tr = table.createEl('tr')
      tr.createEl('th', { text: row.name })
      tr.createEl('td', { text: row.text ?? 'before its year 1' })
    }
    el.createDiv({ cls: 'zyx-convert-note', text: `Saved in a note as: ${storeGregorian(astro, approx)}` })
    if (rounded) el.createDiv({ cls: 'zyx-convert-note', text: 'That falls between two Earth years, so it was rounded to the nearest one.' })
  }

  override onClose(): void {
    this.contentEl.empty()
  }
}
