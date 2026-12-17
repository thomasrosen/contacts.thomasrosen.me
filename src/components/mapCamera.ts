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

/** What `takeMapCamera` would return, without taking it. */
export const peekMapCamera = () => pending

export function takeMapCamera(): MapCamera | null {
  const cam = pending
  pending = null
  return cam
}

export function onMapCamera(fn: () => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

// Whether the world map is on screen with its style loaded: the phone's grow animation waits
// for it, so it grows the map and not the „loading“ placeholder.
let shown = false
const shownWaiters = new Set<() => void>()

export function setMapShown(on: boolean) {
  shown = on
  if (!on) return
  for (const w of shownWaiters) w()
  shownWaiters.clear()
}

/** Resolves once the world map is drawn, or after `maxMs` at the latest. */
export function whenMapShown(maxMs: number) {
  return new Promise<void>((resolve) => {
    if (shown) return resolve()
    shownWaiters.add(resolve)
    setTimeout(() => {
      shownWaiters.delete(resolve)
      resolve()
    }, maxMs)
  })
}
