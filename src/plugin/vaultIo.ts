import { normalizePath, type DataAdapter } from 'obsidian'
import { enoent, type Io } from '@main/data/io'
import { basename, dirname } from '@main/data/paths'

/**
 * The `Io` the plugin runs on: Obsidian's vault adapter. Paths are vault-relative.
 *
 * The adapter (not the Vault API) is used because project files include
 * `.json`, and migration backups live in hidden `.zn-story-line-backup-vN`
 * folders the Vault index does not track. The Vault notices adapter writes
 * through its own file watcher, so the file explorer stays current.
 */
/**
 * `onWrite` is told about every path written, so the plugin can skip the vault
 * event its own write causes. `trash` moves an existing file to the trash the
 * way the user's "Deleted files" setting says (#97), and a whole folder too
 * (#131); without it, Obsidian's `.trash` folder is used.
 */
export function createVaultIo(
  adapter: DataAdapter,
  onWrite: (path: string) => void = () => {},
  trash?: (path: string) => Promise<void>
): Io {
  const p = (path: string): string => normalizePath(path)

  async function mkdirp(path: string): Promise<void> {
    const target = p(path)
    if (target === '/' || target === '' || (await adapter.exists(target))) return
    const parent = dirname(target)
    if (parent) await mkdirp(parent)
    if (!(await adapter.exists(target))) await adapter.mkdir(target)
  }

  return {
    async readText(path) {
      if (!(await adapter.exists(p(path)))) throw enoent(path)
      return adapter.read(p(path))
    },
    async readBinary(path) {
      if (!(await adapter.exists(p(path)))) throw enoent(path)
      return new Uint8Array(await adapter.readBinary(p(path)))
    },
    async stat(path) {
      const s = await adapter.stat(p(path))
      return s ? { mtimeMs: s.mtime, isDirectory: s.type === 'folder', size: s.size } : null
    },
    async writeText(path, text) {
      await mkdirp(dirname(p(path)))
      onWrite(p(path))
      await adapter.write(p(path), text)
      onWrite(p(path))
    },
    async writeBinary(path, data) {
      await mkdirp(dirname(p(path)))
      const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
      onWrite(p(path))
      await adapter.writeBinary(p(path), buffer)
    },
    mkdirp,
    async list(path) {
      const target = p(path)
      if (!(await adapter.exists(target))) throw enoent(path)
      const listed = await adapter.list(target)
      return { files: listed.files.map((f) => basename(f)), folders: listed.folders.map((f) => basename(f)) }
    },
    async removeFile(path) {
      if (await adapter.exists(p(path))) await adapter.remove(p(path))
    },
    async trashFile(path) {
      if (!(await adapter.exists(p(path)))) return
      if (trash) await trash(p(path))
      else await adapter.trashLocal(p(path))
    },
    async trashDir(path) {
      if (!(await adapter.exists(p(path)))) return
      if (trash) await trash(p(path))
      else await adapter.trashLocal(p(path))
    },
    async removeDir(path) {
      if (await adapter.exists(p(path))) await adapter.rmdir(p(path), true)
    },
    async rename(from, to) {
      await mkdirp(dirname(p(to)))
      onWrite(p(to))
      await adapter.rename(p(from), p(to))
    },
    async copyFile(from, to) {
      await mkdirp(dirname(p(to)))
      if (await adapter.exists(p(to))) await adapter.remove(p(to))
      onWrite(p(to))
      await adapter.copy(p(from), p(to))
    }
  }
}
