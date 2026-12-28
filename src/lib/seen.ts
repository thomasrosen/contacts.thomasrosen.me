/*
 * What is to be seen of the screen. iOS neither makes the page smaller for its keyboard nor moves fixed
 * boxes: only `visualViewport` says what is left, and that it may have been pushed down (`offsetTop`).
 */

/** Less than this is not a keyboard, but the bar of Safari or the row over a real keyboard. */
const KEYBOARD = 150

/** The part of the screen that is to be seen; `keys`: a screen keyboard covers the rest. */
export function seen() {
  const vv = window.visualViewport, all = document.documentElement.clientHeight
  return vv ? { top: vv.offsetTop, bottom: vv.offsetTop + vv.height, keys: all - vv.height > KEYBOARD } : { top: 0, bottom: all, keys: false }
}

const listeners = new Set<() => void>()
let keys = false
/** Is a screen keyboard open? (for useSyncExternalStore) */
export const hasKeys = () => keys
export const onKeys = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

/** What is typed into stays in sight when its dialog gets smaller. */
function follow() {
  const el = document.activeElement, box = el?.closest('[data-slot=dialog-content]')
  if (!el || !box) return
  for (let p = el.parentElement; p; p = p === box ? null : p.parentElement) {
    if (p.scrollHeight <= p.clientHeight || !/auto|scroll/.test(getComputedStyle(p).overflowY)) continue
    const at = el.getBoundingClientRect(), room = p.getBoundingClientRect()
    // a text higher than the room scrolls in itself
    if (at.height > room.height) return
    if (at.bottom > room.bottom - 12) p.scrollTop += at.bottom - room.bottom + 12
    else if (at.top < room.top + 12) p.scrollTop -= room.top + 12 - at.top
    return
  }
}

/** Tells the styles while a keyboard is open what is left (--seen-*, index.css), for all dialogs. */
export function watchSeen() {
  const vv = window.visualViewport
  if (!vv) return
  const root = document.documentElement
  let height = 0
  const look = () => {
    const s = seen()
    if (s.keys) {
      root.style.setProperty('--seen-t', `${s.top}px`)
      root.style.setProperty('--seen-h', `${s.bottom - s.top}px`)
      root.style.setProperty('--seen-b', '0px')
    } else if (keys) for (const name of ['--seen-t', '--seen-h', '--seen-b']) root.style.removeProperty(name)
    if (s.keys !== keys) {
      keys = s.keys
      listeners.forEach((fn) => fn())
    }
    // once the dialog has its new size, which takes a moment (ui/dialog.tsx)
    if (s.keys && height !== vv.height) setTimeout(follow, 150)
    height = vv.height
  }
  look()
  vv.addEventListener('resize', look)
  vv.addEventListener('scroll', look)
}
