import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setIo } from '../../src/storyline/main/data/io'
import { deleteNote, listNoteIds, writeNote } from '../../src/storyline/main/data/repository'
import { deleteCardPrompt } from '../../src/core/deleteCard'
import { nodeIo } from '../nodeIo'

// #97: "Delete card" can take the note with it.

describe('deleteCardPrompt', () => {
  it('offers the card alone, then the card and its note', () => {
    const p = deleteCardPrompt(false, 'The war begins')
    expect(p.title).toBe('Delete card')
    expect(p.actions.map((a) => a.id)).toEqual(['card', 'cardAndNote'])
    expect(p.message).toContain('“The war begins”')
    expect(p.message).toContain('trash')
  })

  it('warns about the prose on a manuscript card, with the card alone highlighted', () => {
    const p = deleteCardPrompt(true, 'Chapter 3')
    expect(p.title).toBe('Delete manuscript card')
    expect(p.message).toContain('manuscript prose')
    // The last button is the highlighted one.
    expect(p.actions.map((a) => a.id)).toEqual(['cardAndNote', 'card'])
  })

  it('offers only the card when its note is missing', () => {
    expect(deleteCardPrompt(false, undefined).actions.map((a) => a.id)).toEqual(['card'])
    expect(deleteCardPrompt(true, undefined).actions.map((a) => a.id)).toEqual(['card'])
  })

  it('names an untitled note', () => {
    expect(deleteCardPrompt(false, '  ').message).toContain('“Untitled”')
  })
})

describe('deleteNote', () => {
  let root = ''
  afterEach(() => {
    setIo(nodeIo)
    if (root) rmSync(root, { recursive: true, force: true })
  })

  async function oneNote(): Promise<void> {
    root = mkdtempSync(join(tmpdir(), 'zyx-delete-'))
    await writeNote(root, 'b1', { id: 'a-note', uid: 'u1', title: 'A note', boards: ['b1'], body: 'Text\n' })
  }

  it('moves the note to the trash when the file system has one', async () => {
    await oneNote()
    const trashed: string[] = []
    setIo({ ...nodeIo, trashFile: async (path) => { trashed.push(path); await nodeIo.removeFile(path) } })
    await deleteNote(root, 'b1', 'a-note')
    expect(trashed).toHaveLength(1)
    expect(trashed[0]).toMatch(/a-note\.md$/)
    expect(await listNoteIds(root, 'b1')).toEqual([])
  })

  it('removes the file when there is no trash', async () => {
    await oneNote()
    await deleteNote(root, 'b1', 'a-note')
    expect(await listNoteIds(root, 'b1')).toEqual([])
  })
})
