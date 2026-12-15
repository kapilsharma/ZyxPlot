import { describe, expect, it } from 'vitest'
import {
  folderFollowsLink,
  isLinkPath,
  linkFollowsFolder,
  linkPathFor,
  linkTargets,
  projectFromUri,
  projectUri
} from '../../src/plugin/projectLink'

describe('project link files (#28)', () => {
  it('puts the link file beside the project folder, named after it', () => {
    expect(linkPathFor('Novels/Thettana', 'Writing')).toBe('Novels/Thettana.zyxp')
    expect(linkPathFor('Thettana', 'Writing')).toBe('Thettana.zyxp')
    expect(linkPathFor('Novels/Thettana/', 'Writing')).toBe('Novels/Thettana.zyxp')
  })

  it('puts a vault-root project’s link file in the root, named after the vault', () => {
    expect(linkPathFor('', 'Writing')).toBe('Writing.zyxp')
  })

  it('resolves a link file to the folder beside it, then the folder it sits in', () => {
    expect(linkTargets('Novels/Thettana.zyxp')).toEqual(['Novels/Thettana', 'Novels'])
    expect(linkTargets('Thettana.zyxp')).toEqual(['Thettana', ''])
    expect(linkTargets('Writing.zyxp')).toEqual(['Writing', ''])
  })

  it('recognises link files whatever the case of the extension', () => {
    expect(isLinkPath('a/B.zyxp')).toBe(true)
    expect(isLinkPath('a/B.ZYXP')).toBe(true)
    expect(isLinkPath('a/B.md')).toBe(false)
  })

  it('moves the link file with a renamed or moved project folder', () => {
    expect(linkFollowsFolder('Novels/Thettana', 'Novels/Thettana II', 'W')).toEqual({
      from: 'Novels/Thettana.zyxp',
      to: 'Novels/Thettana II.zyxp'
    })
    expect(linkFollowsFolder('Novels/Thettana', 'Archive/Thettana', 'W')).toEqual({
      from: 'Novels/Thettana.zyxp',
      to: 'Archive/Thettana.zyxp'
    })
    expect(linkFollowsFolder('Thettana', 'Novels/Thettana', 'W')).toEqual({ from: 'Thettana.zyxp', to: 'Novels/Thettana.zyxp' })
  })

  it('does nothing for the vault root or an unchanged path', () => {
    expect(linkFollowsFolder('', 'X', 'W')).toBeNull()
    expect(linkFollowsFolder('A/B', 'A/B', 'W')).toBeNull()
  })

  it('renames the project folder when its link file is renamed in place', () => {
    expect(folderFollowsLink('Novels/Thettana.zyxp', 'Novels/Thettana II.zyxp')).toEqual({
      from: 'Novels/Thettana',
      to: 'Novels/Thettana II'
    })
    expect(folderFollowsLink('Thettana.zyxp', 'Book.zyxp')).toEqual({ from: 'Thettana', to: 'Book' })
  })

  it('does not move the project folder when the link file moves elsewhere', () => {
    expect(folderFollowsLink('Novels/Thettana.zyxp', 'Archive/Thettana.zyxp')).toBeNull()
    expect(folderFollowsLink('Novels/Thettana.zyxp', 'Novels/Thettana.md')).toBeNull()
    expect(folderFollowsLink('Novels/Thettana.zyxp', 'Novels/Thettana.zyxp')).toBeNull()
  })
})

describe('obsidian://zyxplot links (#28)', () => {
  it('builds an encoded link', () => {
    expect(projectUri('My Vault', 'Novels/Thettana')).toBe('obsidian://zyxplot?vault=My%20Vault&project=Novels%2FThettana')
    expect(projectUri('W', '')).toBe('obsidian://zyxplot?vault=W&project=')
  })

  it('reads the project from the link’s parameters', () => {
    expect(projectFromUri({ action: 'zyxplot', vault: 'W', project: 'Novels/Thettana' })).toEqual({ root: 'Novels/Thettana' })
    expect(projectFromUri({ project: '/Novels/Thettana/' })).toEqual({ root: 'Novels/Thettana' })
    expect(projectFromUri({ project: 'Novels\\Thettana' })).toEqual({ root: 'Novels/Thettana' })
    expect(projectFromUri({ project: '' })).toEqual({ root: '' })
    expect(projectFromUri({ project: 'Novels/Thettana/project.json' })).toEqual({ root: 'Novels/Thettana' })
    expect(projectFromUri({ project: 'project.json' })).toEqual({ root: '' })
    expect(projectFromUri({ project: 'Novels/Thettana.zyxp' })).toEqual({ linkPath: 'Novels/Thettana.zyxp' })
  })

  it('names no project without a project parameter', () => {
    expect(projectFromUri({ action: 'zyxplot', vault: 'W' })).toBeNull()
  })
})

describe('obsidian://zyxplot links to a board or item (#36)', () => {
  it('adds the board, item and heading to the link', () => {
    expect(projectUri('W', 'Novels/Thettana', { board: 'Act One', item: { kind: 'card', name: 'The Arrival' }, heading: 'Aftermath' })).toBe(
      'obsidian://zyxplot?vault=W&project=Novels%2FThettana&board=Act%20One&item=card%3AThe%20Arrival&heading=Aftermath'
    )
    expect(projectUri('W', 'Novels/Thettana', { board: null, item: null, heading: '' })).toBe('obsidian://zyxplot?vault=W&project=Novels%2FThettana')
  })
})
