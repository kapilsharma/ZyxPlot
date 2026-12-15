/**
 * Pinch to zoom the family tree on a touch screen (#48). Pure, so it is
 * unit-tested: the camera for two fingers, given where they started.
 */

export interface Camera {
  x: number
  y: number
  /** Zoom. */
  k: number
}
export interface Point {
  x: number
  y: number
}

export interface PinchStart {
  camera: Camera
  /** Between the two fingers, in viewport coordinates. */
  mid: Point
  /** How far apart they were. */
  dist: number
}

export const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * The camera now: zoomed by how much the fingers spread or closed, and moved so
 * the spot that was between them when they landed stays between them, as
 * Ctrl+scroll keeps the spot under the cursor. Zoom stays within min…max.
 */
export function pinchCamera(start: PinchStart, mid: Point, dist: number, min: number, max: number): Camera {
  const ratio = start.dist > 0 ? dist / start.dist : 1
  const k = Math.max(min, Math.min(max, start.camera.k * ratio))
  // The tree point under the starting midpoint.
  const wx = (start.mid.x - start.camera.x) / start.camera.k
  const wy = (start.mid.y - start.camera.y) / start.camera.k
  return { k, x: mid.x - wx * k, y: mid.y - wy * k }
}
