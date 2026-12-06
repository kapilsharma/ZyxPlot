import { describe, it, expect } from 'vitest'
import { switchNoteView } from '../../src/plugin/settings'

describe('switchNoteView (#9)', () => {
  it('switches between popup and side tab, and says which one is on', () => {
    expect(switchNoteView('popup')).toEqual({ next: 'panel', notice: 'Notes from the board now open to the side.' })
    expect(switchNoteView('panel')).toEqual({ next: 'popup', notice: 'Notes from the board now open in a popup.' })
  })
})
