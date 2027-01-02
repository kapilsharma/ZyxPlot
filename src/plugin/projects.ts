import { App, FuzzySuggestModal, Modal, Setting, TFolder, normalizePath } from 'obsidian'

/**
 * Finding and choosing projects in the vault. A project is any folder holding
 * a `project.json` (StoryLine's rule) that isn't another program's (#129); the
 * vault root itself can be one.
 */

/** Roots (vault-relative folder paths, `''` = vault root) of every project in the vault. */
export function findProjectRoots(app: App, isForeign: (root: string) => boolean): string[] {
  return app.vault
    .getFiles()
    .filter((f) => f.name === 'project.json')
    .map((f) => f.parent?.path ?? '')
    .map((root) => (root === '/' ? '' : root))
    .filter((root) => !isForeign(root))
    .sort((a, b) => a.localeCompare(b))
}

/** A label for a project root. */
export const rootLabel = (root: string): string => root || '(vault root)'

/** The picker's last entry: write the example project instead (#80). */
const EXAMPLE_ITEM = { example: true } as const
type PickerItem = string | typeof EXAMPLE_ITEM

/** Pick one of the vault's projects, or (last) try the example project (#80). */
export class ProjectPickerModal extends FuzzySuggestModal<PickerItem> {
  constructor(
    app: App,
    private readonly roots: string[],
    private readonly onPick: (root: string) => void,
    private readonly onExample?: () => void
  ) {
    super(app)
    this.setPlaceholder('Open a Zyx Plot project…')
  }
  getItems(): PickerItem[] {
    return this.onExample ? [...this.roots, EXAMPLE_ITEM] : this.roots
  }
  getItemText(item: PickerItem): string {
    return typeof item === 'string' ? rootLabel(item) : 'Try the example project…'
  }
  onChooseItem(item: PickerItem): void {
    if (typeof item === 'string') this.onPick(item)
    else this.onExample?.()
  }
}

/** Every folder of the vault, the root included. */
const vaultFolders = (app: App): TFolder[] => app.vault.getAllLoadedFiles().filter((f): f is TFolder => f instanceof TFolder)

/** Whether the vault has a folder besides its root: if not, there is nothing to choose between (#199). */
export const hasFolders = (app: App): boolean => vaultFolders(app).some((f) => !f.isRoot())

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
    return vaultFolders(this.app)
  }
  getItemText(folder: TFolder): string {
    return folder.isRoot() ? '/' : folder.path
  }
  onChooseItem(folder: TFolder): void {
    this.onPick(folder)
  }
}

/** Ask for a single line of text. */
/** An optional dropdown under the text, such as the new project's story structure (#143). */
export interface PromptChoice {
  label: string
  desc?: string
  options: { value: string; label: string }[]
  value: string
}

export class TextPromptModal extends Modal {
  private value: string
  private choice: string
  constructor(
    app: App,
    private readonly opts: { title: string; label: string; value?: string; cta: string; choice?: PromptChoice },
    private readonly onSubmit: (value: string, choice: string) => void
  ) {
    super(app)
    this.value = opts.value ?? ''
    this.choice = opts.choice?.value ?? ''
  }
  override onOpen(): void {
    this.setTitle(this.opts.title)
    const submit = (): void => {
      const v = this.value.trim()
      if (!v) return
      this.close()
      this.onSubmit(v, this.choice)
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
    const c = this.opts.choice
    if (c) {
      const row = new Setting(this.contentEl).setName(c.label)
      if (c.desc) row.setDesc(c.desc)
      row.addDropdown((d) => {
        d.selectEl.addClass('zyx-prompt-choice')
        for (const o of c.options) d.addOption(o.value, o.label)
        d.setValue(this.choice).onChange((v) => (this.choice = v))
      })
    }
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
