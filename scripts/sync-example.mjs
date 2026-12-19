// npm run example:sync (#80): copy the example project from the public vault into
// examples/zyx-stories/, which the build bundles into main.js. Run it by hand before
// a release; `npm run build` never runs it.
//
// Source: ../../ZyxPublicObsidian/Projects/ZyxPlot/Zyx Stories (from the repo root),
// or the folder in ZYXPLOT_EXAMPLE_DIR.
//
// Only Markdown and JSON are copied: no pictures or other binaries, no assets/
// folders, no dotfiles, no StoryLine backups. Line endings become LF and
// project.json loses lastOpened, so a sync with no real change gives no git diff.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXAMPLE_DIR, listFiles } from './example-module.mjs'

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)))
const source = resolve(process.env.ZYXPLOT_EXAMPLE_DIR ?? join(repo, '..', '..', 'ZyxPublicObsidian', 'Projects', 'ZyxPlot', 'Zyx Stories'))

if (!existsSync(join(source, 'project.json'))) {
  console.error(`No example project at ${source} (no project.json). Set ZYXPLOT_EXAMPLE_DIR to its folder.`)
  process.exit(1)
}

const skipped = []
const keep = (path) => {
  const parts = path.split('/')
  if (parts.some((p) => p.startsWith('.') || p === 'assets' || p.startsWith('.zn-story-line-backup-'))) return false
  return /\.(md|json)$/i.test(path)
}

rmSync(EXAMPLE_DIR, { recursive: true, force: true })
let count = 0
let bytes = 0
for (const path of listFiles(source)) {
  if (!keep(path)) {
    skipped.push(path)
    continue
  }
  let text = readFileSync(join(source, path), 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  if (path === 'project.json') {
    const project = JSON.parse(text)
    delete project.lastOpened
    text = JSON.stringify(project, null, 2) + '\n'
  }
  const out = join(EXAMPLE_DIR, path)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, text)
  count++
  bytes += Buffer.byteLength(text)
}

console.log(`Copied ${count} files (${(bytes / 1024).toFixed(1)} KB) from ${source}`)
console.log(`to ${EXAMPLE_DIR}`)
if (skipped.length) console.log(`Skipped ${skipped.length}: ${skipped.join(', ')}`)
