import { describe, expect, it } from 'vitest'
import { distance, midpoint, pinchCamera } from '../../src/plugin/views/pinch'

describe('pinch to zoom the family tree (#48)', () => {
  const start = { camera: { x: 10, y: 20, k: 1 }, mid: { x: 110, y: 120 }, dist: 100 }

  it('zooms by how far the fingers spread', () => {
    expect(pinchCamera(start, start.mid, 200, 0.1, 4).k).toBe(2)
    expect(pinchCamera(start, start.mid, 50, 0.1, 4).k).toBe(0.5)
  })

  it('keeps the spot between the fingers under them', () => {
    const cam = pinchCamera(start, start.mid, 200, 0.1, 4)
    // The tree point (100, 100) was at the midpoint before; it still is.
    expect({ x: 100 * cam.k + cam.x, y: 100 * cam.k + cam.y }).toEqual(start.mid)
  })

  it('follows the fingers when they move together', () => {
    const cam = pinchCamera(start, { x: 160, y: 120 }, 100, 0.1, 4)
    expect(cam).toEqual({ x: 60, y: 20, k: 1 })
  })

  it('stays within the zoom limits', () => {
    expect(pinchCamera(start, start.mid, 10_000, 0.1, 4).k).toBe(4)
    expect(pinchCamera(start, start.mid, 1, 0.1, 4).k).toBe(0.1)
    expect(pinchCamera({ ...start, dist: 0 }, start.mid, 50, 0.1, 4).k).toBe(1)
  })

  it('measures two fingers', () => {
    expect(midpoint({ x: 0, y: 0 }, { x: 10, y: 20 })).toEqual({ x: 5, y: 10 })
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5)
  })
})
