import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ProjectStore } from '../../src/plugin/store'
import { loadSettings } from '../../src/plugin/settings'

/** #160: a project locked by the author is read-only, with its own message, until unlocked. */
describe('locking a project (#160)', () => {
  // The store reports a refused edit on the console too; keep it out of the test log (#120).
  let logged: MockInstance
  beforeEach(() => {
    logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => logged.mockRestore())

  it('makes the store read-only and refuses edits as locked, without calling them', async () => {
    const store = new ProjectStore('Some/Project', false)
    expect(store.readOnly).toBe(false)
    store.setLocked(true)
    expect(store.locked).toBe(true)
    expect(store.readOnly).toBe(true)
    let called = false
    await store.mutate(async () => {
      called = true
      throw new Error('not reached')
    })
    expect(called).toBe(false)
    expect(store.error).toBe('Project locked. Unlock it first to edit.')
  })

  it('tells the views when it changes, and unlocks', () => {
    const store = new ProjectStore('Some/Project', false)
    let told = 0
    store.subscribe(() => told++)
    store.setLocked(true)
    store.setLocked(true)
    store.setLocked(false)
    expect(told).toBe(2)
    expect(store.readOnly).toBe(false)
  })

  it('keeps a newer version’s project read-only with its own message, locked or not', async () => {
    const store = new ProjectStore('Some/Project', true)
    expect(store.locked).toBe(false)
    expect(store.readOnly).toBe(true)
    await store.mutate(async () => {
      throw new Error('not reached')
    })
    expect(store.error).toContain('saved by a newer version')
  })

  it('still lets a locked project change how the board looks; a newer version’s project not even that', async () => {
    const locked = new ProjectStore('Some/Project', false)
    locked.setLocked(true)
    let called = false
    await locked.mutateView(async () => {
      called = true
      throw new Error('stop here')
    })
    expect(called).toBe(true)

    const newer = new ProjectStore('Some/Project', true)
    called = false
    await newer.mutateView(async () => {
      called = true
      throw new Error('not reached')
    })
    expect(called).toBe(false)
    expect(newer.error).toContain('saved by a newer version')
  })

  it('remembers locked projects in the settings, and nothing else', () => {
    expect(loadSettings(undefined).lockedProjects).toEqual([])
    expect(loadSettings({ lockedProjects: ['Books/One', 7, null] }).lockedProjects).toEqual(['Books/One'])
    expect(loadSettings({ lockedProjects: 'Books/One' }).lockedProjects).toEqual([])
  })
})
