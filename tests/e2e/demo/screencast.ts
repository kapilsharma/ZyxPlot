import { browser } from '@wdio/globals'
import { spawn, type ChildProcess } from 'node:child_process'

/**
 * Records the page itself, drawn at a size of its own, over Chromium's DevTools
 * protocol (#191). For a video that doesn't fit the screen: a vertical one at
 * 1080×1920. Nothing else on the screen can get into it.
 */

const FPS = 30

let socket: WebSocket | null = null
let nextId = 0
const waiting = new Map<number, { resolve: () => void; reject: (e: Error) => void }>()
let latest: Buffer | null = null

function send(method: string, params: Record<string, unknown> = {}): Promise<void> {
  const id = ++nextId
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    socket!.send(JSON.stringify({ id, method, params }))
  })
}

function receive(data: string): void {
  const msg = JSON.parse(data) as { id?: number; error?: { message: string }; method?: string; params?: { data: string; sessionId: number } }
  if (msg.id !== undefined) {
    const call = waiting.get(msg.id)
    waiting.delete(msg.id)
    if (msg.error) call?.reject(new Error(msg.error.message))
    else call?.resolve()
  } else if (msg.method === 'Page.screencastFrame') {
    latest = Buffer.from(msg.params!.data, 'base64')
    // Chromium sends the next frame only after this one is acknowledged.
    socket?.send(JSON.stringify({ id: ++nextId, method: 'Page.screencastFrameAck', params: { sessionId: msg.params!.sessionId } }))
  }
}

/** The video's size, in px. */
let size = { width: 0, height: 0 }

/** Obsidian's zoom, as its own Ctrl + and Ctrl - set it. */
const setZoom = (factor: number): Promise<void> =>
  browser.execute((f) => {
    ;(window as unknown as { require: (m: string) => { webFrame: { setZoomFactor(f: number): void } } }).require('electron').webFrame.setZoomFactor(f)
  }, factor)

/** Lay the page out at `width`×`height` CSS px, drawn `scale` times as sharp, until {@link closePage}. */
export async function shapePage(width: number, height: number, scale: number): Promise<void> {
  const caps = browser.capabilities as unknown as { 'goog:chromeOptions'?: { debuggerAddress?: string } }
  const address = caps['goog:chromeOptions']?.debuggerAddress
  if (!address) throw new Error('no DevTools address to record the page from')
  const pages = (await (await fetch(`http://${address}/json`)).json()) as { type: string; url: string; webSocketDebuggerUrl: string }[]
  const url = await browser.getUrl()
  const page = pages.find((p) => p.type === 'page' && p.url === url)
  if (!page) throw new Error(`no page at ${url} to record`)
  socket = new WebSocket(page.webSocketDebuggerUrl)
  socket.onmessage = (e) => receive(String(e.data))
  await new Promise<void>((resolve, reject) => {
    socket!.onopen = () => resolve()
    socket!.onerror = () => reject(new Error('could not connect to the page'))
  })
  // Chromium sends frames at the screen's own sharpness, whatever it is told. So the page is made
  // as large as the video, and Obsidian zoomed in until the layout is the size asked for.
  const sharp = await browser.execute(() => window.devicePixelRatio)
  const zoom = scale / sharp
  size = { width: width * scale, height: height * scale }
  await send('Emulation.setDeviceMetricsOverride', { width: Math.round(width * zoom), height: Math.round(height * zoom), deviceScaleFactor: 0, mobile: false })
  await setZoom(zoom)
  await browser.pause(500)
}

/** Back to the window's own size. */
export async function closePage(): Promise<void> {
  if (!socket) return
  await setZoom(1)
  // Chromium drops the size with the connection.
  socket.close()
  socket = null
  waiting.clear()
}

let ffmpeg: ChildProcess | null = null
let ended: Promise<number | null> | null = null
let timer: ReturnType<typeof setInterval> | null = null

/** Record the page into `file`, at a steady frame rate: Chromium sends a frame only when something changes. */
export async function startScreencast(file: string): Promise<void> {
  latest = null
  await send('Page.startScreencast', { format: 'jpeg', quality: 95 })
  await browser.waitUntil(() => latest !== null, { timeoutMsg: 'the page sent no frames' })
  ffmpeg = spawn(
    'ffmpeg',
    ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-',
      '-vf', `scale=${size.width}:${size.height}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '8', '-pix_fmt', 'yuv420p', file],
    { stdio: ['pipe', 'ignore', 'inherit'] }
  )
  ended = new Promise((resolve) => ffmpeg!.on('exit', resolve))
  const start = Date.now()
  let written = 0
  timer = setInterval(() => {
    // Catches up after a busy moment, so the video keeps real time.
    for (const due = ((Date.now() - start) * FPS) / 1000; written < due; written++) ffmpeg!.stdin!.write(latest)
  }, 1000 / FPS)
}

export async function stopScreencast(): Promise<void> {
  if (!ffmpeg) return
  clearInterval(timer!)
  ffmpeg.stdin!.end()
  const code = await ended
  ffmpeg = null
  await send('Page.stopScreencast')
  if (code) throw new Error(`ffmpeg stopped (${code})`)
}
