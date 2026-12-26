/**
 * Zyx Plot: stands in for the `electron` module that StoryLine's main-process
 * code imports (esbuild and Vitest alias `electron` to this file). StoryLine's
 * main and renderer talk over IPC. In the plugin they share one process, so
 * `ipcMain.handle` just records the handler and `invoke` calls it.
 */
import type { DocExportOptions, DocExportResult } from '@shared/ipc'

type Handler = (event: unknown, ...args: never[]) => unknown

const handlers = new Map<string, Handler>()

export const ipcMain = {
  handle(channel: string, handler: Handler): void {
    handlers.set(channel, handler)
  },
  removeHandler(channel: string): void {
    handlers.delete(channel)
  }
}

/** Call a registered handler, as `ipcRenderer.invoke` would. */
export async function invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`Zyx Plot: no handler for "${channel}"`)
  return (await (handler as (event: unknown, ...a: unknown[]) => unknown)({}, ...args)) as T
}

/** Where a board's Markdown export goes (the plugin writes it into the vault, beside `root`, #164). */
export interface DocumentSink {
  save(markdown: string, suggestedName: string, options: DocExportOptions, root: string): Promise<DocExportResult | null>
}

let sink: DocumentSink | null = null

export function setDocumentSink(next: DocumentSink): void {
  sink = next
}

export function documentSink(): DocumentSink {
  if (!sink) throw new Error('Zyx Plot: no document sink installed.')
  return sink
}
