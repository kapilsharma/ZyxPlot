import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import matter from 'gray-matter'
import { describe, expect, it } from 'vitest'
import { parseFrontmatter, serializeFrontmatter } from '@main/data/frontmatter'
import { exampleProjects, hasStoryLine, walk } from './storyline-examples'

/**
 * Zyx Plot's frontmatter.ts copies gray-matter's framing rules. With the same
 * YAML engine (js-yaml 3, installed in tests/setup.ts) it must read and write
 * exactly what StoryLine does.
 */

/** What StoryLine's own frontmatter.ts does, straight through gray-matter. */
function storyLineParse(raw: string): { data: Record<string, unknown>; body: string } {
  // A fresh object each call: gray-matter caches by content and would share it.
  const parsed = matter(raw, {})
  return { data: parsed.data as Record<string, unknown>, body: parsed.content }
}
function storyLineSerialize(data: Record<string, unknown>, body: string): string {
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(data)) if (v !== undefined) clean[k] = v
  return matter.stringify(body, clean)
}

const EDGE_CASES: Record<string, string> = {
  empty: '',
  'no frontmatter': '# Just a heading\n\nText.\n',
  'empty block': '---\n---\nBody\n',
  'comment-only block': '---\n# just a comment\n---\nBody\n',
  'no closing delimiter': '---\ntitle: Open\n',
  'four dashes is not a delimiter': '----\ntitle: x\n----\nBody\n',
  'CRLF line endings': '---\r\ntitle: Win\r\n---\r\nBody\r\n',
  BOM: '﻿---\ntitle: Bom\n---\nBody\n',
  'body without trailing newline': '---\ntitle: T\n---\nNo newline',
  'blank line after block': '---\ntitle: T\n---\n\nBody\n',
  'unquoted date': '---\nbirthday: 1984-06-12\n---\n',
  'nested and lists': '---\nrelated:\n  - file: a\n    comment: null\ntags: [x, y]\n---\nB\n'
}

describe('frontmatter parity with gray-matter: edge cases', () => {
  for (const [name, raw] of Object.entries(EDGE_CASES)) {
    it(name, () => {
      const ours = parseFrontmatter(raw)
      const theirs = storyLineParse(raw)
      expect(ours).toEqual(theirs)
      expect(serializeFrontmatter(ours.data, ours.body)).toBe(storyLineSerialize(theirs.data, theirs.body))
    })
  }

  it('never hands the YAML engine a carriage return (Obsidian rejects a bare \\r)', async () => {
    const { setYaml } = await import('@main/data/frontmatter')
    const { safeDump, safeLoad } = await import('../yaml')
    const seen: string[] = []
    setYaml({
      parse: (text) => {
        seen.push(text)
        if (text.includes('\r')) throw new Error('Unexpected error at node end')
        return safeLoad(text)
      },
      stringify: (data) => safeDump(data)
    })
    try {
      const raw = "---\r\nid: mr-swales\r\ndied: '1893-08-11'\r\n---\r\n\r\nBody\r\n"
      const { data, body } = parseFrontmatter(raw)
      expect(data).toEqual({ id: 'mr-swales', died: '1893-08-11' })
      expect(body).toBe('\r\nBody\r\n')
      expect(seen.length).toBe(1)
    } finally {
      setYaml({ parse: (text) => safeLoad(text), stringify: (data) => safeDump(data) })
    }
  })

  it('serializes an empty object to the body alone', () => {
    expect(serializeFrontmatter({}, 'B')).toBe(storyLineSerialize({}, 'B'))
  })
})

describe.skipIf(!hasStoryLine)('frontmatter parity with gray-matter: every StoryLine example note', () => {
  for (const project of exampleProjects()) {
    const files = walk(project).filter((f) => f.endsWith('.md'))
    it(`${project.split(/[\\/]/).pop()} (${files.length} files)`, () => {
      for (const rel of files) {
        const raw = readFileSync(join(project, rel), 'utf8')
        const ours = parseFrontmatter(raw)
        const theirs = storyLineParse(raw)
        expect(ours, rel).toEqual(theirs)
        expect(serializeFrontmatter(ours.data, ours.body), rel).toBe(storyLineSerialize(theirs.data, theirs.body))
      }
    })
  }
})
