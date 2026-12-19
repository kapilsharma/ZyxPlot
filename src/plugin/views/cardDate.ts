import { App, Modal, Setting, type ButtonComponent } from 'obsidian'
import type { Calendar } from '../../core/calendars'
import { cardSpan, parseDateInput, spanLines, storedDateProblems } from '../../core/dates'

/** What the Date form saves: Gregorian text, or undefined to clear. */
export interface DatePatch {
  date: string | undefined
  end: string | undefined
}

/**
 * A card's dates (#59): `date` and optionally `end`, typed in Gregorian or any
 * of the project's calendars, shown live in all of them, and always saved as
 * Gregorian years. A date typed straight into Properties in another calendar,
 * or one that can't be read, is shown with a way to fix it.
 */
export class CardDateModal extends Modal {
  private dateText: string
  private endText: string
  private previewEl: HTMLElement | null = null
  private saveButton: ButtonComponent | null = null

  constructor(
    app: App,
    private readonly opts: {
      title: string
      stored: { date?: string; end?: string }
      calendars: readonly Calendar[]
      readOnly: boolean
      onSave: (patch: DatePatch) => Promise<void>
    }
  ) {
    super(app)
    this.dateText = opts.stored.date ?? ''
    this.endText = opts.stored.end ?? ''
  }

  override onOpen(): void {
    this.modalEl.addClass('zyx-plot', 'zyx-form', 'zyx-date-form')
    this.setTitle(`Date: ${this.opts.title}`)
    const { contentEl } = this
    const { calendars, stored, readOnly } = this.opts
    const shorts = calendars.map((c) => c.short)

    // Typed straight into Properties: not Gregorian, or unreadable (#59).
    const problems = storedDateProblems(stored, calendars)
    for (const p of problems) {
      const s = new Setting(contentEl).setDesc(p.message).setClass('zyx-date-problem')
      if (p.gregorian && !readOnly) {
        s.addButton((b) =>
          b.setButtonText('Convert to Gregorian').onClick(async () => {
            const fixed = { date: stored.date, end: stored.end, [p.field]: p.gregorian }
            await this.opts.onSave({ date: fixed.date, end: fixed.end })
            this.close()
          })
        )
      }
    }

    // #102: a month or day too, as an ISO date.
    const hint = shorts.length
      ? `A year in Gregorian or ${shorts.join(', ')}: 85000 BC, 1875, 14583 ${shorts[0]}. Or a month or day: 2027-03, 2027-03-15. ~ in front means about.`
      : 'A Gregorian year: 85000 BC or 1875. Or a month or day: 2027-03, 2027-03-15. ~ in front means about.'
    new Setting(contentEl).setName('Date').setDesc(hint).addText((t) => {
      t.setPlaceholder('85000 BC').setValue(this.dateText).setDisabled(readOnly).onChange((v) => {
        this.dateText = v
        this.preview()
      })
      t.inputEl.addEventListener('keydown', (e) => e.key === 'Enter' && void this.save())
      window.setTimeout(() => t.inputEl.focus(), 0)
    })
    new Setting(contentEl).setName('End').setDesc('Optional: when it ends, for a span of time.').addText((t) => {
      t.setPlaceholder('84750 BC').setValue(this.endText).setDisabled(readOnly).onChange((v) => {
        this.endText = v
        this.preview()
      })
      t.inputEl.addEventListener('keydown', (e) => e.key === 'Enter' && void this.save())
    })
    this.previewEl = contentEl.createDiv({ cls: 'zyx-convert-result' })

    const foot = new Setting(contentEl)
    foot.addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
    if (stored.date || stored.end) {
      foot.addButton((b) =>
        b
          .setButtonText('Clear dates')
          .setDisabled(readOnly)
          .onClick(async () => {
            await this.opts.onSave({ date: undefined, end: undefined })
            this.close()
          })
      )
    }
    foot.addButton((b) => {
      b.setButtonText('Save date').setCta().setDisabled(readOnly).onClick(() => void this.save())
      this.saveButton = b
    })
    this.preview()
  }

  /** Show the dates in every calendar as they are typed, or what is wrong. */
  private preview(): void {
    const el = this.previewEl
    if (!el) return
    el.empty()
    const r = parseDateInput(this.dateText, this.endText, this.opts.calendars)
    this.saveButton?.setDisabled(this.opts.readOnly || !r.ok)
    if (!r.ok) {
      el.createDiv({ cls: 'zyx-convert-error', text: r.error })
      return
    }
    const span = cardSpan({ date: r.date, end: r.end }, this.opts.calendars)
    if (!span) {
      el.createDiv({ cls: 'zyx-convert-note', text: 'No date: saving clears it.' })
      return
    }
    const table = el.createEl('table', { cls: 'zyx-convert-table' })
    for (const line of spanLines(span, this.opts.calendars)) {
      const tr = table.createEl('tr')
      tr.createEl('th', { text: line.name })
      tr.createEl('td', { text: line.text })
    }
    const saved = r.end ? `${r.date} to ${r.end}` : r.date
    el.createDiv({ cls: 'zyx-convert-note', text: `Saved in the note as: ${saved}` })
    for (const n of r.notes) el.createDiv({ cls: 'zyx-convert-note', text: n })
  }

  private async save(): Promise<void> {
    if (this.opts.readOnly) return
    const r = parseDateInput(this.dateText, this.endText, this.opts.calendars)
    if (!r.ok) {
      this.preview()
      return
    }
    await this.opts.onSave({ date: r.date, end: r.end })
    this.close()
  }

  override onClose(): void {
    this.contentEl.empty()
  }
}

/**
 * A new card made by clicking an empty spot on the calendar view (#61): its
 * title and the column it goes in (every card sits in a column on the grid),
 * dated where it was clicked.
 */
export class NewDatedCardModal extends Modal {
  private title = ''
  private column: string

  constructor(
    app: App,
    private readonly opts: {
      row: string
      dateText: string
      dateLines: string
      columns: { id: string; label: string }[]
      suggested: string
      onCreate: (title: string, columnId: string) => Promise<void>
    }
  ) {
    super(app)
    this.column = opts.suggested
  }

  override onOpen(): void {
    this.modalEl.addClass('zyx-plot', 'zyx-form', 'zyx-date-form')
    this.setTitle('New card')
    const { contentEl, opts } = this
    new Setting(contentEl).setDesc(`${opts.row}, ${opts.dateLines}`)
    new Setting(contentEl).setName('Title').addText((t) => {
      t.setPlaceholder('Card title').onChange((v) => (this.title = v))
      t.inputEl.addEventListener('keydown', (e) => e.key === 'Enter' && void this.create())
      window.setTimeout(() => t.inputEl.focus(), 0)
    })
    new Setting(contentEl)
      .setName('Column')
      .setDesc('Where it sits on the grid. Suggested: the column of the card nearest in time.')
      .addDropdown((d) => {
        for (const c of opts.columns) d.addOption(c.id, c.label)
        d.setValue(this.column).onChange((v) => (this.column = v))
      })
    const foot = new Setting(contentEl).setDesc(`Saved with date: ${opts.dateText}`)
    foot.addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
    foot.addButton((b) => b.setButtonText('Create').setCta().onClick(() => void this.create()))
  }

  private async create(): Promise<void> {
    if (!this.title.trim()) return
    await this.opts.onCreate(this.title.trim(), this.column)
    this.close()
  }

  override onClose(): void {
    this.contentEl.empty()
  }
}
