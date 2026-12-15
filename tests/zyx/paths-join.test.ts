import { describe, expect, it } from 'vitest'
import { join } from '@main/data/paths'

/**
 * join() without a regex lookbehind (#51): iOS before 16.4 can't parse one, so
 * a lookbehind anywhere in main.js would stop Zyx Plot loading there. Same
 * results as the old `/(?<!^)\/{2,}/g`.
 */
describe('join keeps a leading // and collapses every other run of slashes', () => {
  const old = (...parts: string[]): string => parts.filter((p) => p !== '').join('/').replace(/\\/g, '/').replace(/(?<!^)\/{2,}/g, '/')
  const cases: string[][] = [
    ['a', 'b'],
    ['a/', '/b'],
    ['a//b', 'c'],
    ['/a', 'b'],
    ['//server', 'share'],
    ['///x', 'y'],
    ['////x'],
    ['', 'a', '', 'b'],
    ['a\\b', 'c'],
    ['\\\\server', 'share'],
    ['/'],
    ['//'],
    ['///'],
    []
  ]
  for (const parts of cases) {
    it(JSON.stringify(parts), () => expect(join(...parts)).toBe(old(...parts)))
  }
})
