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
import { execFileSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const dir = process.env.DEMO_DIR ?? join(tmpdir(), 'zyx-plot-demo')
const raw = join(dir, 'raw.mkv')
const webp = resolve('images', 'demo.webp')
const gif = join(dir, 'demo.gif')
const mp4 = join(dir, 'demo.mp4')

if (!existsSync(raw)) {
  console.error(`No recording at ${raw}: run \`npm run demo:video\`.`)
  process.exit(1)
}

const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: 'inherit' })

// Sizes in px wide. GitHub shows a README at most about 880 px wide, twice
// that on a sharp screen; small enough to load quickly in Obsidian.
ffmpeg('-i', raw, '-vf', 'scale=1280:-2:flags=lanczos,fps=30', '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', mp4)
ffmpeg('-i', raw, '-vf', 'fps=12,scale=1000:-2:flags=lanczos', '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', '70', '-compression_level', '6', '-loop', '0', '-an', webp)
ffmpeg('-i', raw, '-vf', 'fps=10,scale=900:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', '-loop', '0', gif)

const mb = (f) => `${(statSync(f).size / 1024 / 1024).toFixed(1)} MB`
console.log(`README image: ${webp} (${mb(webp)})`)
console.log(`GIF:          ${gif} (${mb(gif)})`)
console.log(`MP4:          ${mp4} (${mb(mp4)})`)
