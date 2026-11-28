import { App, FuzzySuggestModal, Modal, Setting, TFolder, normalizePath } from 'obsidian'

/**
 * Finding and choosing projects in the vault. A project is any folder holding
 * a `project.json` (StoryLine's rule); the vault root itself can be one.
 */

/** Roots (vault-relative folder paths, `''` = vault root) of every project in the vault. */
export function findProjectRoots(app: App): string[] {
  return app.vault
    .getFiles()
    .filter((f) => f.name === 'project.json')
    .map((f) => f.parent?.path ?? '')
    .map((root) => (root === '/' ? '' : root))
    .sort((a, b) => a.localeCompare(b))
}

/** A label for a project root. */
export const rootLabel = (root: string): string => root || '(vault root)'

/** Pick one of the vault's projects. */
export class ProjectPickerModal extends FuzzySuggestModal<string> {
  constructor(
    app: App,
    private readonly roots: string[],
    private readonly onPick: (root: string) => void
  ) {
    super(app)
    this.setPlaceholder('Open a Zyx Plot project…')
  }
  getItems(): string[] {
    return this.roots
  }
  getItemText(root: string): string {
    return rootLabel(root)
  }
  onChooseItem(root: string): void {
    this.onPick(root)
  }
}

/** Pick a folder of the vault (including the root). */
export class FolderPickerModal extends FuzzySuggestModal<TFolder> {
  constructor(
    app: App,
    private readonly onPick: (folder: TFolder) => void,
    placeholder = 'Choose a folder…'
  ) {
    super(app)
    this.setPlaceholder(placeholder)
  }
  getItems(): TFolder[] {
    return this.app.vault.getAllLoadedFiles().filter((f): f is TFolder => f instanceof TFolder)
  }
  getItemText(folder: TFolder): string {
    return folder.isRoot() ? '/' : folder.path
  }
  onChooseItem(folder: TFolder): void {
    this.onPick(folder)
  }
}

/** Ask for a single line of text. */
export class TextPromptModal extends Modal {
  private value: string
  constructor(
    app: App,
    private readonly opts: { title: string; label: string; value?: string; cta: string },
    private readonly onSubmit: (value: string) => void
  ) {
    super(app)
    this.value = opts.value ?? ''
  }
  override onOpen(): void {
    this.setTitle(this.opts.title)
    const submit = (): void => {
      const v = this.value.trim()
      if (!v) return
      this.close()
      this.onSubmit(v)
    }
    new Setting(this.contentEl).setName(this.opts.label).addText((t) => {
      t.setValue(this.value).onChange((v) => (this.value = v))
      t.inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          submit()
        }
      })
      window.setTimeout(() => t.inputEl.focus(), 0)
    })
    new Setting(this.contentEl).addButton((b) => b.setButtonText(this.opts.cta).setCta().onClick(submit))
  }
  override onClose(): void {
    this.contentEl.empty()
  }
}

/** Join a parent folder path and a child name into a vault path. */
export function childPath(parent: string, name: string): string {
  return normalizePath(parent && parent !== '/' ? `${parent}/${name}` : name)
}
