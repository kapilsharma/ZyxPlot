import { promises as fs } from 'node:fs'
import { dirname } from 'node:path'
import type { Io } from '../src/storyline/main/data/io'

/** The `Io` the tests run on: the real file system, so StoryLine's temp-folder tests work unchanged. */
export const nodeIo: Io = {
  readText: (path) => fs.readFile(path, 'utf8'),
  readBinary: async (path) => new Uint8Array(await fs.readFile(path)),
  async stat(path) {
    try {
      const s = await fs.stat(path)
      return { mtimeMs: s.mtimeMs, isDirectory: s.isDirectory(), size: s.size }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw err
    }
  },
  async writeText(path, text) {
    await fs.mkdir(dirname(path), { recursive: true })
    await fs.writeFile(path, text, 'utf8')
  },
  async writeBinary(path, data) {
    await fs.mkdir(dirname(path), { recursive: true })
    await fs.writeFile(path, data)
  },
  mkdirp: async (path) => {
    await fs.mkdir(path, { recursive: true })
  },
  async list(path) {
    const entries = await fs.readdir(path, { withFileTypes: true })
    return {
      files: entries.filter((e) => e.isFile()).map((e) => e.name),
      folders: entries.filter((e) => e.isDirectory()).map((e) => e.name)
    }
  },
  removeFile: (path) => fs.rm(path, { force: true }),
  removeDir: (path) => fs.rm(path, { recursive: true, force: true }),
  rename: (from, to) => fs.rename(from, to),
  copyFile: async (from, to) => {
    await fs.mkdir(dirname(to), { recursive: true })
    await fs.copyFile(from, to)
  }
}
