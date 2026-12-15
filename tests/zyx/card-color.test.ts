import { describe, expect, it } from 'vitest'
import {
  CARD_COLOR_NAMES,
  TEXT_ON,
  cardColorLabel,
  cardColors,
  luminance,
  mix,
  normalizeCardColor,
  parseCardColor,
  textOn
} from '../../src/plugin/cardColor'

describe('reading a card’s color: (#38)', () => {
  it('reads the named colours, whatever their case', () => {
    for (const name of CARD_COLOR_NAMES) expect(parseCardColor(name)).toEqual({ kind: 'named', name })
    expect(parseCardColor(' Red ')).toEqual({ kind: 'named', name: 'red' })
    expect(parseCardColor('gray')).toEqual({ kind: 'named', name: 'grey' })
  })

  it('reads hex colours, short or long, with or without #', () => {
    expect(parseCardColor('#F80')).toEqual({ kind: 'hex', hex: '#ff8800' })
    expect(parseCardColor('ff8800')).toEqual({ kind: 'hex', hex: '#ff8800' })
    expect(parseCardColor('#1A2b3C')).toEqual({ kind: 'hex', hex: '#1a2b3c' })
  })

  it('understands nothing else, so it is not shown', () => {
    for (const v of ['', '  ', 'teal', '#12', '#12345', '#ggg', 'rgb(0,0,0)', 5, null, undefined]) expect(parseCardColor(v)).toBeNull()
  })

  it('normalizes what someone types, or rejects it', () => {
    expect(normalizeCardColor('BLUE')).toBe('blue')
    expect(normalizeCardColor('abc')).toBe('#aabbcc')
    expect(normalizeCardColor('teal')).toBeNull()
  })

  it('labels a colour for the menus', () => {
    expect(cardColorLabel('purple')).toBe('Purple')
    expect(cardColorLabel('#ABC')).toBe('#aabbcc')
    expect(cardColorLabel('teal')).toBe('teal')
  })
})

describe('drawing it where Obsidian’s theme isn’t there (#38)', () => {
  it('mixes a tint of a named colour into the card background', () => {
    expect(mix('#ff0000', '#ffffff', 0.5)).toBe('#ff8080')
    const light = cardColors('red', 'light')!
    expect(light.text).toBeNull()
    // A light tint: much nearer white than red.
    expect(luminance(light.background)).toBeGreaterThan(0.6)
    const dark = cardColors('red', 'dark')!
    expect(luminance(dark.background)).toBeLessThan(0.1)
  })

  it('uses a hex colour as it is, with text that reads on it', () => {
    expect(cardColors('#000000', 'light')).toEqual({ background: '#000000', text: TEXT_ON.light })
    expect(cardColors('#ffff00', 'dark')).toEqual({ background: '#ffff00', text: TEXT_ON.dark })
    expect(textOn('#1a237e')).toBe(TEXT_ON.light)
    expect(textOn('#ffe0b2')).toBe(TEXT_ON.dark)
  })

  it('draws nothing for no colour or one not understood', () => {
    expect(cardColors(undefined, 'light')).toBeNull()
    expect(cardColors('teal', 'dark')).toBeNull()
  })
})
