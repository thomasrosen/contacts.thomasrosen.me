/**
 * Whom a drawing should scroll to next: set from elsewhere („Person im Stammbaum anschauen“), taken
 * by the drawing once (when it opens, or right away if it is already open).
 */
function focusRequest() {
  let pending: string | null = null
  const listeners = new Set<() => void>()
  return {
    request(id: string) {
      pending = id
      for (const l of listeners) l()
    },
    peek: () => pending,
    take() {
      const id = pending
      pending = null
      return id
    },
    on(fn: () => void) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
  }
}

export const treeFocus = focusRequest()
export const orgFocus = focusRequest()
