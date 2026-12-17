/**
 * Where the big map should look next: set by a small place map when it is tapped, taken by the
 * world map once (when it opens, or right away if it is already open).
 */
export type MapCamera = { center: [number, number]; zoom: number }

let pending: MapCamera | null = null
const listeners = new Set<() => void>()

export function requestMapCamera(cam: MapCamera) {
  pending = cam
  for (const l of listeners) l()
}

export function takeMapCamera(): MapCamera | null {
  const cam = pending
  pending = null
  return cam
}

export function onMapCamera(fn: () => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

