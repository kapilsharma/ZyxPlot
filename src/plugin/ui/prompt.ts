import { App, Modal, Setting } from 'obsidian'
import { structureChoiceLabel, type StructureChoice } from '../../core/structures'

/** Promise-based replacements for StoryLine's `usePrompt` and `window.confirm`. */

export function askText(
  app: App,
  opts: { title: string; placeholder?: string; value?: string; cta?: string }
): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (v: string | null): void => {
      if (done) return
      done = true
      resolve(v)
    }
    const modal = new (class extends Modal {
      override onOpen(): void {
        this.setTitle(opts.title)
        let value = opts.value ?? ''
        const submit = (): void => {
          finish(value.trim() ? value : null)
          this.close()
        }
        new Setting(this.contentEl).addText((t) => {
          t.setPlaceholder(opts.placeholder ?? '')
            .setValue(value)
            .onChange((v) => (value = v))
          t.inputEl.addClass('zyx-input-full')
          t.inputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              submit()
            }
          })
          window.setTimeout(() => {
            t.inputEl.focus()
            t.inputEl.select()
          }, 0)
        })
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
          .addButton((b) => b.setButtonText(opts.cta ?? 'OK').setCta().onClick(submit))
      }
      override onClose(): void {
        finish(null)
        this.contentEl.empty()
      }
    })(app)
    modal.open()
  })
}

/** What the board dialog gives back: the name (trimmed, never empty) and the description ('' for none). */
export interface BoardFields {
  name: string
  description: string
  /** The board's own Manuscript level (#106); null = the project's. Only when asked with `manuscript`. */
  manuscriptLevel?: number | null
  /** The story structure to show (#143): an id, or null for None. Only when asked with `structure`. */
  structure?: string | null
  /** Reset was chosen (and confirmed) for `structure`: spread it afresh, forgetting changes. */
  structureReset?: boolean
}

/** The board dialog's Structure dropdown (#143). */
export interface BoardStructureChoice {
  /** As `structureChoices` gives them; '' is None. */
  choices: StructureChoice[]
  /** Chosen now; null = None. */
  value: string | null
  /** Ask before a reset, naming the structure. Absent: no Reset button (a new board has nothing to reset). */
  confirmReset?: (name: string) => Promise<boolean>
}

/** The Edit board dialog's Manuscript row dropdown (#106). */
export interface BoardManuscriptChoice {
  /** The levels, as `manuscriptLevelChoices` gives them. */
  choices: { value: string; label: string }[]
  /** What the project's level is called, for "Same as project (Chapter)"; null when the project has none. */
  projectLabel: string | null
  /** The board's own level now; null = the project's. */
  value: number | null
}

/**
 * The New board / Edit board dialog (#34): a name and an optional description.
 * Enter in the name, or Ctrl/Cmd+Enter in the description, saves. Resolves to
 * null on Cancel or when the name is left empty.
 */
export function askBoard(
  app: App,
  opts: { title: string; cta: string; name?: string; description?: string; manuscript?: BoardManuscriptChoice; structure?: BoardStructureChoice }
): Promise<BoardFields | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (v: BoardFields | null): void => {
      if (done) return
      done = true
      resolve(v)
    }
    const modal = new (class extends Modal {
      override onOpen(): void {
        this.modalEl.addClass('zyx-plot')
        this.setTitle(opts.title)
        let name = opts.name ?? ''
        let description = opts.description ?? ''
        let level = opts.manuscript?.value ?? null
        let structure = opts.structure?.value ?? null
        let reset = false
        const submit = (): void => {
          const fields: BoardFields = { name: name.trim(), description: description.trim() }
          if (opts.manuscript) fields.manuscriptLevel = level
          if (opts.structure) {
            fields.structure = structure
            if (reset && structure !== null) fields.structureReset = true
          }
          finish(fields.name ? fields : null)
          this.close()
        }
        new Setting(this.contentEl).setName('Name').addText((t) => {
          t.setPlaceholder('Board name')
            .setValue(name)
            .onChange((v) => (name = v))
          t.inputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              submit()
            }
          })
          window.setTimeout(() => {
            t.inputEl.focus()
            t.inputEl.select()
          }, 0)
        })
        new Setting(this.contentEl)
          .setName('Description')
          .setDesc('Optional. What this board is for, in plain text; shown when the mouse rests on its tab.')
        const area = this.contentEl.createEl('textarea', {
          cls: 'zyx-long-text',
          attr: { rows: '4', placeholder: 'e.g. Second draft, act by act' }
        })
        area.value = description
        area.addEventListener('input', () => (description = area.value))
        area.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            submit()
          }
        })
        const ms = opts.manuscript
        if (ms) {
          new Setting(this.contentEl)
            .setName('Manuscript row')
            .setDesc('The level its cells snap to on this board. Each board can have its own: a book written by chapter, another by part.')
            .addDropdown((d) => {
              d.selectEl.addClass('zyx-board-manuscript-level')
              d.addOption('', `Same as project (${ms.projectLabel ?? 'Off'})`)
              for (const c of ms.choices) d.addOption(c.value, c.label)
              d.setValue(ms.value === null ? '' : String(ms.value)).onChange((v) => (level = v === '' ? null : Number(v)))
            })
        }
        const st = opts.structure
        if (st) {
          const desc = 'A guide drawn above the Manuscript row: beats you can move over your columns. Switching keeps what you did to each structure.'
          const row = new Setting(this.contentEl).setName('Story structure').setDesc(desc)
          const chosen = (): StructureChoice | undefined => st.choices.find((c) => c.value === (structure ?? ''))
          let resetButton: { setDisabled(d: boolean): unknown; setButtonText(t: string): unknown } | null = null
          const refresh = (): void => {
            const c = chosen()
            row.setDesc(reset && c ? `${desc} "${c.label}" will start afresh when you save.` : desc)
            resetButton?.setDisabled(!c?.saved || reset)
            resetButton?.setButtonText(reset ? 'Will reset' : 'Reset…')
          }
          row.addDropdown((d) => {
            d.selectEl.addClass('zyx-board-structure')
            for (const c of st.choices) d.addOption(c.value, structureChoiceLabel(c))
            d.setValue(structure ?? '').onChange((v) => {
              structure = v === '' ? null : v
              reset = false
              refresh()
            })
          })
          const confirmReset = st.confirmReset
          if (confirmReset) {
            row.addButton((b) => {
              resetButton = b
              b.setTooltip('Forget what you changed in this structure on this board, and spread its beats afresh')
              b.buttonEl.addClass('zyx-board-structure-reset')
              b.onClick(async () => {
                const c = chosen()
                if (!c?.saved) return
                if (await confirmReset(c.label)) {
                  reset = true
                  refresh()
                }
              })
            })
          }
          refresh()
        }
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
          .addButton((b) => b.setButtonText(opts.cta).setCta().onClick(submit))
      }
      override onClose(): void {
        finish(null)
        this.contentEl.empty()
      }
    })(app)
    modal.open()
  })
}

/**
 * A few lines of text, such as a card's hover text (#13). Resolves to the text,
 * trimmed — empty when the user cleared it — or null on Cancel. Ctrl/Cmd+Enter saves.
 */
export function askLongText(
  app: App,
  opts: { title: string; desc?: string; placeholder?: string; value?: string; cta?: string }
): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (v: string | null): void => {
      if (done) return
      done = true
      resolve(v)
    }
    const modal = new (class extends Modal {
      override onOpen(): void {
        this.setTitle(opts.title)
        if (opts.desc) this.contentEl.createEl('p', { cls: 'setting-item-description', text: opts.desc })
        let value = opts.value ?? ''
        const submit = (): void => {
          finish(value.trim())
          this.close()
        }
        const area = this.contentEl.createEl('textarea', { cls: 'zyx-long-text', attr: { rows: '4', placeholder: opts.placeholder ?? '' } })
        area.value = value
        area.addEventListener('input', () => (value = area.value))
        area.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            submit()
          }
        })
        window.setTimeout(() => area.focus(), 0)
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
          .addButton((b) => b.setButtonText(opts.cta ?? 'Save').setCta().onClick(submit))
      }
      override onClose(): void {
        finish(null)
        this.contentEl.empty()
      }
    })(app)
    modal.open()
  })
}

/** Ask for a card's hover text (#13). Resolves to the new text ('' clears it) or null on Cancel. */
export function askHoverText(app: App, current: string | undefined): Promise<string | null> {
  return askLongText(app, {
    title: 'Hover text',
    desc: 'A short reminder shown when the mouse rests on the card. Leave empty to remove it.',
    placeholder: 'e.g. Ana lies about the letter. Sets up chapter 12.',
    value: current ?? ''
  })
}

export function confirmAction(
  app: App,
  opts: { title: string; message: string; cta?: string; danger?: boolean }
): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false
    const finish = (v: boolean): void => {
      if (done) return
      done = true
      resolve(v)
    }
    const modal = new (class extends Modal {
      override onOpen(): void {
        this.setTitle(opts.title)
        // Line breaks in the message are kept: some list what an action touches.
        this.contentEl.createEl('p', { cls: 'zyx-confirm-message', text: opts.message })
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
          .addButton((b) => {
            b.setButtonText(opts.cta ?? 'OK').onClick(() => {
              finish(true)
              this.close()
            })
            if (opts.danger) b.setDestructive()
            b.setCta()
          })
      }
      override onClose(): void {
        finish(false)
        this.contentEl.empty()
      }
    })(app)
    modal.open()
  })
}

/** One button of {@link chooseAction}. */
export interface ActionChoice<T extends string = string> {
  id: T
  label: string
  danger?: boolean
}

/**
 * A confirm with more than one way to go ahead (#97): Cancel, then a button
 * per choice; the last one is the highlighted one. Resolves the chosen id, or
 * null on Cancel or close.
 */
export function chooseAction<T extends string>(
  app: App,
  opts: { title: string; message: string; actions: ActionChoice<T>[] }
): Promise<T | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (v: T | null): void => {
      if (done) return
      done = true
      resolve(v)
    }
    const modal = new (class extends Modal {
      override onOpen(): void {
        this.setTitle(opts.title)
        this.contentEl.createEl('p', { cls: 'zyx-confirm-message', text: opts.message })
        const row = new Setting(this.contentEl).addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
        // A loop, not forEach: its callback would return what addButton returns (#100).
        for (const [i, action] of opts.actions.entries()) {
          row.addButton((b) => {
            b.setButtonText(action.label).onClick(() => {
              finish(action.id)
              this.close()
            })
            if (action.danger) b.setDestructive()
            if (i === opts.actions.length - 1) b.setCta()
          })
        }
      }
      override onClose(): void {
        finish(null)
        this.contentEl.empty()
      }
    })(app)
    modal.open()
  })
}

/**
 * Where to move a card (#48): a row and the column it starts at, picked from
 * lists, for screens where it can't be dragged. Resolves null on Cancel.
 */
export function askCardPlace(
  app: App,
  opts: {
    title: string
    rowWord: string
    colWord: string
    rows: { id: string; label: string }[]
    cols: { id: string; label: string }[]
    row: string
    col: string
  }
): Promise<{ row: string; col: string } | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (v: { row: string; col: string } | null): void => {
      if (done) return
      done = true
      resolve(v)
    }
    const modal = new (class extends Modal {
      override onOpen(): void {
        this.setTitle(opts.title)
        this.modalEl.addClass('zyx-plot', 'zyx-form')
        let row = opts.row
        let col = opts.col
        new Setting(this.contentEl).setName(opts.rowWord).addDropdown((d) => {
          for (const r of opts.rows) d.addOption(r.id, r.label)
          d.selectEl.addClass('zyx-move-row')
          d.setValue(row).onChange((v) => (row = v))
        })
        new Setting(this.contentEl).setName(`Starts at ${opts.colWord.toLowerCase()}`).addDropdown((d) => {
          for (const c of opts.cols) d.addOption(c.id, c.label)
          d.selectEl.addClass('zyx-move-col')
          d.setValue(col).onChange((v) => (col = v))
        })
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
          .addButton((b) =>
            b
              .setButtonText('Move')
              .setCta()
              .onClick(() => {
                finish({ row, col })
                this.close()
              })
          )
      }
      override onClose(): void {
        finish(null)
        this.contentEl.empty()
      }
    })(app)
    modal.open()
  })
}

/**
 * Which columns a card covers (#204): the first and the last, picked from
 * lists, for screens where its edge can't be dragged. Resolves null on Cancel.
 */
export function askCardSpan(
  app: App,
  opts: { colWord: string; cols: { id: string; label: string }[]; first: string; last: string }
): Promise<{ first: string; last: string } | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (v: { first: string; last: string } | null): void => {
      if (done) return
      done = true
      resolve(v)
    }
    const modal = new (class extends Modal {
      override onOpen(): void {
        this.setTitle('Columns')
        this.modalEl.addClass('zyx-plot', 'zyx-form')
        const word = opts.colWord.toLowerCase()
        const picked = { first: opts.first, last: opts.last }
        for (const end of ['first', 'last'] as const) {
          new Setting(this.contentEl).setName(end === 'first' ? `First ${word}` : `Last ${word}`).addDropdown((d) => {
            for (const c of opts.cols) d.addOption(c.id, c.label)
            d.selectEl.addClass(`zyx-span-${end}`)
            d.setValue(picked[end]).onChange((v) => (picked[end] = v))
          })
        }
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
          .addButton((b) =>
            b
              .setButtonText('Save')
              .setCta()
              .onClick(() => {
                finish(picked)
                this.close()
              })
          )
      }
      override onClose(): void {
        finish(null)
        this.contentEl.empty()
      }
    })(app)
    modal.open()
  })
}

/**
 * Where a calendar-row bar starts and ends inside its columns (#74): how far
 * into its first column it starts, and into its last it ends, in tenths.
 * Null when cancelled.
 */
export function askPosition(
  app: App,
  opts: { title: string; startAt: number; endAt: number; oneColumn: boolean }
): Promise<{ startAt: number; endAt: number } | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (v: { startAt: number; endAt: number } | null): void => {
      if (done) return
      done = true
      resolve(v)
    }
    const steps = (from: number, to: number): number[] => Array.from({ length: (to - from) / 10 + 1 }, (_, i) => from + i * 10)
    const near = (v: number): string => String(Math.round(v / 10) * 10)
    const modal = new (class extends Modal {
      override onOpen(): void {
        this.setTitle(`Position: ${opts.title}`)
        this.modalEl.addClass('zyx-plot', 'zyx-form', 'zyx-position-form')
        let startAt = Number(near(opts.startAt))
        let endAt = Number(near(opts.endAt))
        const where = opts.oneColumn ? 'its column' : 'its first column'
        new Setting(this.contentEl)
          .setName('Starts at')
          .setDesc(`How far into ${where} the bar starts.`)
          .addDropdown((d) => {
            for (const p of steps(0, 90)) d.addOption(String(p), `${p}%`)
            d.selectEl.addClass('zyx-position-start')
            d.setValue(String(startAt)).onChange((v) => (startAt = Number(v)))
          })
        new Setting(this.contentEl)
          .setName('Ends at')
          .setDesc(`How far into ${opts.oneColumn ? 'its column' : 'its last column'} the bar ends.`)
          .addDropdown((d) => {
            for (const p of steps(10, 100)) d.addOption(String(p), `${p}%`)
            d.selectEl.addClass('zyx-position-end')
            d.setValue(String(endAt)).onChange((v) => (endAt = Number(v)))
          })
        if (opts.oneColumn) this.contentEl.createDiv({ cls: 'setting-item-description', text: 'In one column the end comes after the start; if not, it is moved one step after it.' })
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
          .addButton((b) =>
            b
              .setButtonText('Save')
              .setCta()
              .onClick(() => {
                finish({ startAt, endAt })
                this.close()
              })
          )
      }
      override onClose(): void {
        finish(null)
        this.contentEl.empty()
      }
    })(app)
    modal.open()
  })
}

/**
 * Depends on… (#75): tick the bars a card's bar depends on, from the board's
 * calendar rows, with a filter for long lists. The ticked ids, or null when
 * cancelled.
 */
export function askDependsOn(
  app: App,
  opts: { title: string; options: { id: string; label: string; row: string }[]; chosen: string[]; readOnly: boolean }
): Promise<string[] | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (v: string[] | null): void => {
      if (done) return
      done = true
      resolve(v)
    }
    const modal = new (class extends Modal {
      override onOpen(): void {
        this.setTitle(`Depends on: ${opts.title}`)
        this.modalEl.addClass('zyx-plot', 'zyx-form', 'zyx-depends-form')
        const chosen = new Set(opts.chosen)
        const { contentEl } = this
        if (opts.options.length === 0) {
          contentEl.createDiv({ cls: 'setting-item-description', text: 'No other bars on this board’s calendar rows yet.' })
        } else {
          contentEl.createDiv({ cls: 'setting-item-description', text: 'The bars this one is plotted on. A line runs from each to this bar, red when this bar starts before that one ends.' })
          let filter = ''
          const list = contentEl.createDiv({ cls: 'zyx-depends-list' })
          const draw = (): void => {
            list.empty()
            const f = filter.trim().toLowerCase()
            for (const o of opts.options) {
              if (f && !o.label.toLowerCase().includes(f) && !o.row.toLowerCase().includes(f)) continue
              new Setting(list)
                .setName(o.label)
                .setDesc(o.row)
                .setClass('zyx-depends-option')
                .addToggle((t) =>
                  t
                    .setValue(chosen.has(o.id))
                    .setDisabled(opts.readOnly)
                    .onChange((on) => {
                      if (on) chosen.add(o.id)
                      else chosen.delete(o.id)
                    })
                )
            }
          }
          if (opts.options.length > 8)
            new Setting(contentEl).setName('Filter').addText((t) =>
              t.setPlaceholder('Title or row').onChange((v) => {
                filter = v
                draw()
              })
            )
          contentEl.append(list)
          draw()
        }
        new Setting(contentEl)
          .addButton((b) => b.setButtonText('Cancel').onClick(() => this.close()))
          .addButton((b) =>
            b
              .setButtonText('Save')
              .setCta()
              .setDisabled(opts.readOnly || opts.options.length === 0)
              .onClick(() => {
                finish(opts.options.map((o) => o.id).filter((id) => chosen.has(id)))
                this.close()
              })
          )
      }
      override onClose(): void {
        finish(null)
        this.contentEl.empty()
      }
    })(app)
    modal.open()
  })
}
