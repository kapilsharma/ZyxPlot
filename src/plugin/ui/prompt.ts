import { App, Modal, Setting } from 'obsidian'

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
          t.inputEl.setCssStyles({ width: '100%' })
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
}

/**
 * The New board / Edit board dialog (#34): a name and an optional description.
 * Enter in the name, or Ctrl/Cmd+Enter in the description, saves. Resolves to
 * null on Cancel or when the name is left empty.
 */
export function askBoard(
  app: App,
  opts: { title: string; cta: string; name?: string; description?: string }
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
        const submit = (): void => {
          finish(name.trim() ? { name: name.trim(), description: description.trim() } : null)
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
        this.contentEl.createEl('p', { text: opts.message })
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
