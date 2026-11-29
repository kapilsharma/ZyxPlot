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
            if (opts.danger) b.setWarning()
            else b.setCta()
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
