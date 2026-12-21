import { App, Editor, MarkdownFileInfo, MarkdownView, Notice, normalizePath } from 'obsidian'
import { isAllowedAsset } from '@shared/assets'
import { join } from '@main/data/paths'
import { api } from '../storyline/preload'
import { assetMarkdown, boardOfPath, pastedFileName, type BoardOf } from './attachmentRules'

/**
 * Files pasted or dropped into a note inside a project (Issue #4). Obsidian
 * would save them to its own attachment folder and link them as `![[x.png]]`,
 * which StoryLine can't show. Instead they go to the board's `assets/` folder,
 * linked as `![](assets/x.png)`, the same as StoryLine does. Notes outside a
 * project, and files StoryLine doesn't take (anything but pictures and PDFs),
 * are left to Obsidian.
 */
export function handleEditorFiles(
  app: App,
  evt: ClipboardEvent | DragEvent,
  files: FileList | null | undefined,
  editor: Editor,
  info: MarkdownView | MarkdownFileInfo,
  pasted: boolean,
  foreign?: { has(root: string): boolean }
): void {
  if (evt.defaultPrevented || !files || files.length === 0) return
  const path = info.file?.path
  const board = path ? boardOfPath(path) : null
  if (!board) return
  if (!app.vault.getFileByPath(normalizePath(join(board.root, 'project.json')))) return
  // Another program's project (#129).
  if (foreign?.has(board.root)) return
  const list = Array.from(files)
  // All or nothing: with a file StoryLine doesn't take in the mix, Obsidian handles them all.
  if (!list.every((f) => isAllowedAsset(f.name))) return
  evt.preventDefault()
  void saveToAssets(board, list, editor, pasted)
}

async function saveToAssets(board: BoardOf, files: File[], editor: Editor, pasted: boolean): Promise<void> {
  const now = new Date()
  const links: string[] = []
  for (const file of files) {
    try {
      const data = new Uint8Array(await file.arrayBuffer())
      const name = pasted ? pastedFileName(file.name, now) : file.name
      const ref = await api.importAsset(board.root, board.boardId, { name, data })
      links.push(assetMarkdown(ref.file))
    } catch (err) {
      new Notice(`Could not save ${file.name}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  if (links.length > 0) editor.replaceSelection(links.join('\n'))
}
