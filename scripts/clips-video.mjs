// The three clips (#189), second half: turns the recordings the clips run made
// (tests/e2e/clips/, `npm run clips:video`) into an MP4, a WebP and a GIF each,
// beside them in CLIPS_DIR (default: a temporary folder). Nothing goes into the
// repo: watch each clip, then copy the good ones where they are wanted.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { encode, mb } from './encode-video.mjs'

const dir = process.env.CLIPS_DIR ?? join(tmpdir(), 'zyx-plot-clips')
const names = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.mkv')).map((f) => f.slice(0, -4)) : []

if (!names.length) {
  console.error(`No recordings in ${dir}: run \`npm run clips:video\`.`)
  process.exit(1)
}

console.log(dir)
for (const name of names) {
  const out = { mp4: join(dir, `${name}.mp4`), webp: join(dir, `${name}.webp`), gif: join(dir, `${name}.gif`) }
  encode(join(dir, `${name}.mkv`), out)
  console.log(`${name}: MP4 ${mb(out.mp4)}, WebP ${mb(out.webp)}, GIF ${mb(out.gif)}`)
}
