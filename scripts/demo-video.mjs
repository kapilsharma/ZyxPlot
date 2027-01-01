// The README demo (#135), second half: turns the recording the demo run made
// (tests/e2e/demo/, `npm run demo:video`) into the files people see.
//
// - images/demo.webp: the animated image at the top of the README. It plays on
//   GitHub and in Obsidian's community plugin pages.
// - demo.gif: the same as a GIF, in case WebP does not play somewhere.
// - demo.mp4: a sharper video, to upload to GitHub by hand if wanted.
//
// The GIF and the MP4 stay in DEMO_DIR (default: a temporary folder) and are
// not committed. Needs ffmpeg with libwebp on the PATH.
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { encode, mb } from './encode-video.mjs'

const dir = process.env.DEMO_DIR ?? join(tmpdir(), 'zyx-plot-demo')
const raw = join(dir, 'raw.mkv')
const webp = resolve('images', 'demo.webp')
const gif = join(dir, 'demo.gif')
const mp4 = join(dir, 'demo.mp4')

if (!existsSync(raw)) {
  console.error(`No recording at ${raw}: run \`npm run demo:video\`.`)
  process.exit(1)
}

encode(raw, { mp4, webp, gif })

console.log(`README image: ${webp} (${mb(webp)})`)
console.log(`GIF:          ${gif} (${mb(gif)})`)
console.log(`MP4:          ${mp4} (${mb(mp4)})`)
