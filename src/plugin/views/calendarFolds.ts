import { App, Modal, Setting } from 'obsidian'
import { formatGregorian, parseYear, type Calendar } from '../../core/calendars'
import type { Interval } from '../../core/timeScale'

/** One stretch per line, `from – to`, in Gregorian or any calendar. */
export function parseFolds(text: string, calendars: readonly Calendar[]): { ok: true; ranges: Interval[] } | { ok: false; error: string } {
  const ranges: Interval[] = []
  for (const [i, raw] of text.split('\n').entries()) {
    const line = raw.trim()
    if (!line) continue
    const parts = line.split(/\s+(?:–|-|to)\s+/)
    if (parts.length !== 2) return { ok: false, error: `Line ${i + 1}: write it as “from – to”, like 300000 BC – 100000 BC.` }
    const a = parseYear(parts[0], calendars)
    const b = parseYear(parts[1], calendars)
    if (!a.ok) return { ok: false, error: `Line ${i + 1}: ${a.error}` }
    if (!b.ok) return { ok: false, error: `Line ${i + 1}: ${b.error}` }
    ranges.push({ start: Math.min(a.value.astro, b.value.astro), end: Math.max(a.value.astro, b.value.astro) })
  }
  return { ok: true, ranges }
}

/** The stretches as text again, one per line, in Gregorian. */
export function foldsText(ranges: readonly Interval[]): string {
  return ranges.map((r) => `${formatGregorian(r.start).replace(/,/g, '')} – ${formatGregorian(r.end).replace(/,/g, '')}`).join('\n')
}

/**
 * Choose the empty stretches the calendar view folds (#60), instead of folding
 * them automatically. One per line: `300000 BC – 100000 BC`.
 */
export class FoldsModal extends Modal {
  constructor(
    app: App,
    private readonly calendars: readonly Calendar[],
    private readonly current: readonly Interval[],
    private readonly onSave: (ranges: Interval[]) => void
  ) {
    super(app)
  }

  override onOpen(): void {
    this.modalEl.addClass('zyx-plot', 'zyx-form')
    this.setTitle('Stretches to fold')
    const { contentEl } = this
    let text = foldsText(this.current)
    const shorts = this.calendars.map((c) => c.short)
    new Setting(contentEl).setDesc(
      `One stretch per line, from – to: 300000 BC – 100000 BC${shorts.length ? `, or in ${shorts.join(', ')}` : ''}. Each is drawn as a short break mark instead of to scale.`
    )
    const area = contentEl.createEl('textarea', { cls: 'zyx-folds-input', attr: { rows: '6', placeholder: '300000 BC – 100000 BC' } })
    area.value = text
    area.addEventListener('input', () => (text = area.value))
    const error = contentEl.createDiv({ cls: 'zyx-convert-error' })
    const foot = new Setting(contentEl)
    foot.addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
    foot.addButton((b) =>
      b
        .setButtonText('Fold these')
        .setCta()
        .onClick(() => {
          const r = parseFolds(text, this.calendars)
          if (!r.ok) {
            error.setText(r.error)
            return
          }
          this.onSave(r.ranges)
          this.close()
        })
    )
  }

  override onClose(): void {
    this.contentEl.empty()
  }
}
