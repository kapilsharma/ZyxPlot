// @vitest-environment jsdom
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { App, Editor, MarkdownFileInfo } from 'obsidian'
import { registerIpc, disposeIpc } from '@main/ipc'
import { handleEditorFiles } from '../../src/plugin/attachments'

/**
 * Issue #4: a picture pasted or dropped into a project note goes to the board's
 * `assets/` folder and is linked as StoryLine expects. Runs the real asset
 * import on a temporary project folder; Obsidian's app and editor are stand-ins.
 */

let root = ''
const BOARD = 'main'

beforeAll(() => registerIpc())
afterAll(() => disposeIpc())
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'zyx-attach-')).replace(/\\/g, '/')
  writeFileSync(join(root, 'project.json'), '{}')
  mkdirSync(join(root, 'boards', BOARD, 'notes'), { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/**
 * An app whose vault knows just the files that exist on disk. `normalizePath`
 * strips a leading `/`, as Obsidian does for vault paths, so on Linux and macOS
 * (temp folder `/tmp/…`) the path has to be made absolute again.
 */
const onDisk = (p: string): boolean => existsSync(p) || existsSync(`/${p}`)
const app = { vault: { getFileByPath: (p: string) => (onDisk(p) ? { path: p } : null) } } as unknown as App

function editor(): Editor & { inserted: string[] } {
  const inserted: string[] = []
  return { inserted, replaceSelection: (text: string) => inserted.push(text) } as unknown as Editor & { inserted: string[] }
}

const info = (path: string): MarkdownFileInfo => ({ file: { path } }) as unknown as MarkdownFileInfo

function files(...list: File[]): FileList {
  return list as unknown as FileList
}

/**
 * A pasted or dropped file. Only `name` and `arrayBuffer()` are used; jsdom's
 * own `File` can't be read back in this test setup, so this stands in for it.
 */
const file = (name: string, bytes: number[]): File =>
  ({ name, arrayBuffer: async () => new Uint8Array(bytes).buffer }) as unknown as File
const png = (name: string): File => file(name, [137, 80, 78, 71])

/** Wait for the async save that handleEditorFiles starts. */
async function settle(ed: { inserted: string[] }, count = 1): Promise<void> {
  for (let i = 0; i < 100 && ed.inserted.length < count; i++) await new Promise((r) => setTimeout(r, 10))
}

describe('pasting into a project note (Issue #4)', () => {
  it('saves a pasted screenshot in the board assets and links it the StoryLine way', async () => {
    const ed = editor()
    const evt = new Event('paste', { cancelable: true }) as ClipboardEvent
    handleEditorFiles(app, evt, files(png('image.png')), ed, info(`${root}/boards/${BOARD}/notes/a.md`), true)
    expect(evt.defaultPrevented).toBe(true)
    await settle(ed)

    expect(ed.inserted).toHaveLength(1)
    const m = /^!\[\]\(assets\/(pasted-image-\d{14}\.png)\)$/.exec(ed.inserted[0])
    expect(m).not.toBeNull()
    expect(readFileSync(join(root, 'boards', BOARD, 'assets', m![1]))).toEqual(Buffer.from([137, 80, 78, 71]))
  })

  it('keeps a dropped file’s name (slugified) and links a PDF instead of embedding it', async () => {
    const ed = editor()
    const pdf = file('Old Letters.pdf', [37, 80, 68, 70])
    handleEditorFiles(app, new Event('drop', { cancelable: true }) as DragEvent, files(png('Castle Map.png'), pdf), ed, info(`${root}/boards/${BOARD}/characters/mina.md`), false)
    await settle(ed)
    expect(ed.inserted).toEqual(['![](assets/castle-map.png)\n[old-letters.pdf](assets/old-letters.pdf)'])
  })

  it('leaves notes outside a project to Obsidian', () => {
    const ed = editor()
    const outside = new Event('paste', { cancelable: true }) as ClipboardEvent
    handleEditorFiles(app, outside, files(png('image.png')), ed, info(`${root}/Daily/today.md`), true)
    expect(outside.defaultPrevented).toBe(false)

    // A `boards/` folder with no project.json above it is not a project either.
    const noProject = new Event('paste', { cancelable: true }) as ClipboardEvent
    handleEditorFiles(app, noProject, files(png('image.png')), ed, info(`${root}/elsewhere/boards/b/notes/a.md`), true)
    expect(noProject.defaultPrevented).toBe(false)
  })

  it('leaves the paste to Obsidian when a file is not a picture or PDF, or there are no files', () => {
    const ed = editor()
    const mixed = new Event('paste', { cancelable: true }) as ClipboardEvent
    handleEditorFiles(app, mixed, files(png('a.png'), file('notes.docx', [1])), ed, info(`${root}/boards/${BOARD}/notes/a.md`), true)
    expect(mixed.defaultPrevented).toBe(false)

    const text = new Event('paste', { cancelable: true }) as ClipboardEvent
    handleEditorFiles(app, text, files(), ed, info(`${root}/boards/${BOARD}/notes/a.md`), true)
    expect(text.defaultPrevented).toBe(false)
  })

  it('does nothing when another handler already took the paste', () => {
    const ed = editor()
    const evt = new Event('paste', { cancelable: true }) as ClipboardEvent
    evt.preventDefault()
    handleEditorFiles(app, evt, files(png('image.png')), ed, info(`${root}/boards/${BOARD}/notes/a.md`), true)
    expect(existsSync(join(root, 'boards', BOARD, 'assets'))).toBe(false)
  })
})
