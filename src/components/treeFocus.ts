/**
 * Whom the family tree should scroll to next: set by „Person im Stammbaum anschauen“, taken by the
 * tree once (when it opens, or right away if it is already open).
 */
let pending: string | null = null
const listeners = new Set<() => void>()

export function requestTreeFocus(id: string) {
  pending = id
  for (const l of listeners) l()
}

export const peekTreeFocus = () => pending

export function takeTreeFocus() {
  const id = pending
  pending = null
  return id
}

export function onTreeFocus(fn: () => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
