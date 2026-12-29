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

const fits = new Set<() => void>()
/** Turns the big map so that all of the open list of places is to be seen (LifePage). */
export const requestMapFit = () => fits.forEach((f) => f())
export function onMapFit(fn: () => void) {
  fits.add(fn)
  return () => void fits.delete(fn)
}

/** The next tap on the big map says where a new place is: asked for in the settings, taken by the map like a camera. */
let placing = false
const placingListeners = new Set<() => void>()
export function requestPlacing() {
  placing = true
  for (const l of placingListeners) l()
}
export function onPlacing(fn: () => void) {
  const take = () => {
    if (!placing) return
    placing = false
    fn()
  }
  take()
  placingListeners.add(take)
  return () => void placingListeners.delete(take)
}
