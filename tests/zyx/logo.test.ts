import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LOGO_ICON, LOGO_ICON_SVG, LOGO_Z_PATH } from '../../src/plugin/logo'

// #109: the ribbon icon is the logo's Z on its own, in the theme's colour.
const logo = readFileSync(join(__dirname, '../../images/logo.svg'), 'utf8')

describe('logo and ribbon icon (#109)', () => {
  it('the logo is the raspberry Z over the cyan N, both drawn with the icon’s Z', () => {
    const paths = [...logo.matchAll(/<path d="([^"]+)" fill="([^"]+)"/g)]
    expect(paths.map((p) => p[2])).toEqual(['#31bbec', '#d6336c'])
    for (const p of paths) expect(p[1]).toBe(LOGO_Z_PATH)
  })

  it('the icon is one Z in the theme’s colour, with no colour of its own', () => {
    expect(LOGO_ICON).toBe('zyx-plot')
    expect(LOGO_ICON_SVG.match(/<path/g)).toHaveLength(1)
    expect(LOGO_ICON_SVG).toContain('fill="currentColor"')
    expect(LOGO_ICON_SVG).not.toMatch(/#[0-9a-f]{3,6}/i)
  })

  it('the Z fits inside the icon’s 100 × 100 box', () => {
    const [, scale] = /scale\(([\d.]+)\)/.exec(LOGO_ICON_SVG) ?? []
    const k = Number(scale)
    // The Z's box is 0..130.6 × 0..151.5 around its centre 65.3,76.3, placed at 50,50.
    const box = [50 - 65.3 * k, 50 - 76.3 * k, 50 + (130.6 - 65.3) * k, 50 + (151.5 - 76.3) * k]
    for (const v of box) {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(100)
    }
  })
})
