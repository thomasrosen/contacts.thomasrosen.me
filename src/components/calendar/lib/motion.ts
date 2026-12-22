import type { Transition } from 'motion/react'
import { flushSync } from 'react-dom'

/** Everything that moves with a finger or settles: the same spring. */
export const spring: Transition = { type: 'spring', stiffness: 420, damping: 38, mass: 0.9 }
/** CSS transitions with the same feeling. */
export const glide = 'duration-300 ease-(--cal-ease)'

const MOST = 90

/** Gives everything visible that has an identity (`data-morph`) its name for the transition. */
function nameAll(names: Set<string>) {
  const named: HTMLElement[] = []
  const seen = new Set<string>()
  for (const el of document.querySelectorAll<HTMLElement>('[data-morph]')) {
    const id = el.dataset.morph!
    if (seen.has(id) || seen.size >= MOST) continue
    const r = el.getBoundingClientRect()
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth || !r.width || !r.height) continue
    seen.add(id)
    names.add(id)
    el.style.viewTransitionName = `m-${id.replace(/[^\w-]/g, '_')}`
    named.push(el)
  }
  return named
}

let running = false

/**
 * Changes what is shown, and lets everything that is there before and after travel to its new place.
 * Browsers without view transitions just change.
 */
export function morph(change: () => void) {
  if (!document.startViewTransition || running || matchMedia('(prefers-reduced-motion: reduce)').matches) return change()
  running = true
  const names = new Set<string>()
  let named = nameAll(names)
  const clear = () => named.forEach((el) => (el.style.viewTransitionName = ''))
  const t = document.startViewTransition(() => {
    clear()
    flushSync(change)
    named = nameAll(names)
  })
  // a hidden page skips the animation and says so with an error
  t.ready.catch(() => {})
  void t.finished.catch(() => {}).finally(() => {
    clear()
    running = false
  })
}
