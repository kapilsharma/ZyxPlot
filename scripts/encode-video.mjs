// Turns a screen recording into files for the web. Shared by demo-video.mjs
// (#135) and clips-video.mjs (#189). Needs ffmpeg with libwebp on the PATH.
import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'

const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: 'inherit' })

/** A file's size, as "1.2 MB". */
export const mb = (file) => `${(statSync(file).size / 1024 / 1024).toFixed(1)} MB`

/**
 * Write `raw` as an MP4, an animated WebP and a GIF: those given a path.
 *
 * Sizes in px wide; a vertical MP4 is 1080, what reels use. GitHub shows a README at most about 880 px wide, twice
 * that on a sharp screen; small enough to load quickly in Obsidian.
 */
export function encode(raw, { mp4, webp, gif }) {
  if (mp4) ffmpeg('-i', raw, '-vf', "scale='if(gt(ih,iw),1080,1280)':-2:flags=lanczos,fps=30", '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', mp4)
  if (webp) ffmpeg('-i', raw, '-vf', 'fps=12,scale=1000:-2:flags=lanczos', '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', '70', '-compression_level', '6', '-loop', '0', '-an', webp)
  if (gif) ffmpeg('-i', raw, '-vf', 'fps=10,scale=900:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', '-loop', '0', gif)
}
