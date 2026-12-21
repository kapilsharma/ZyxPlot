import { TFile, type App, type Plugin } from 'obsidian'
import { projectFileKind } from '../core/projectFile'

const NAME = 'project.json'

/**
 * Which `project.json` files of the vault belong to other programs (#129). They
 * are read once at the start and again when they change, so menus and links can
 * ask without waiting. A file not read yet counts as ours; opening a project
 * always reads the file itself.
 */
export class ForeignProjects {
  private readonly paths = new Set<string>()

  constructor(private readonly app: App) {}

  register(plugin: Plugin): void {
    const { vault, workspace } = this.app
    // Before the layout is ready, Obsidian reports every file as created.
    workspace.onLayoutReady(() => {
      void this.refresh()
      const check = (file: unknown): void => {
        if (file instanceof TFile && file.name === NAME) void this.check(file)
      }
      plugin.registerEvent(vault.on('create', check))
      plugin.registerEvent(vault.on('modify', check))
      plugin.registerEvent(vault.on('delete', (file) => void this.paths.delete(file.path)))
      plugin.registerEvent(
        vault.on('rename', (file, oldPath) => {
          this.paths.delete(oldPath)
          check(file)
        })
      )
    })
  }

  /** Read every `project.json` of the vault again. */
  async refresh(): Promise<void> {
    await Promise.all(this.app.vault.getFiles().filter((f) => f.name === NAME).map((f) => this.check(f)))
  }

  private async check(file: TFile): Promise<void> {
    let foreign = false
    try {
      foreign = projectFileKind(await this.app.vault.cachedRead(file)) === 'foreign'
    } catch {
      // Gone meanwhile, or can't be read: not known to be another program's.
    }
    if (foreign) this.paths.add(file.path)
    else this.paths.delete(file.path)
  }

  /** Whether the project folder `root` ('' = vault root) holds another program's file. */
  has(root: string): boolean {
    return this.paths.has(root ? `${root}/${NAME}` : NAME)
  }
}
