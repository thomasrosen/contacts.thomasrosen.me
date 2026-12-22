import { useEffect, useRef, type MouseEvent, type PointerEvent, type RefObject } from 'react'

const HOLD_MS = 280, SLOP = 5

export type Drag<T> = {
  start?: (data: T, e: globalThis.PointerEvent) => void
  move: (data: T, by: { x: number; y: number }, e: globalThis.PointerEvent) => void
  /** `e` is missing when the drag was given up. */
  end: (data: T, e?: globalThis.PointerEvent) => void
}

/** Something is being carried right now, anywhere. */
let carrying = false
export const isCarrying = () => carrying

/**
 * Keeps an area still while a finger carries something in it. A browser asks when the finger comes down
 * whether anyone may want to stop the scrolling, so this has to listen all the time.
 */
export function useStill(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const still = (e: TouchEvent) => carrying && e.cancelable && e.preventDefault()
    el.addEventListener('touchmove', still, { passive: false })
    return () => el.removeEventListener('touchmove', still)
  }, [ref])
}

/**
 * Picking something up and putting it down: with the mouse as soon as it moves, with a finger after
 * holding it for a moment (a quick swipe still scrolls). What is marked with `data-grab` (and `touch-none`)
 * follows the finger at once. A plain click or tap passes through.
 */
export function useDrag<T>(handlers: Drag<T>) {
  const latest = useRef(handlers)
  useEffect(() => void (latest.current = handlers))
  const stop = useRef<(() => void) | null>(null)
  const dragged = useRef(false)
  useEffect(() => () => stop.current?.(), [])

  return (data: T) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || stop.current || carrying) return
      e.stopPropagation()
      const from = { x: e.clientX, y: e.clientY }, id = e.pointerId, touch = e.pointerType !== 'mouse', first = e.nativeEvent
      const atOnce = !touch || !!(e.target as HTMLElement).closest('[data-grab]')
      const cursor = getComputedStyle(e.target as HTMLElement).cursor
      let active = false
      dragged.current = false
      const begin = () => {
        active = carrying = true
        dragged.current = true
        if (touch) navigator.vibrate?.(10)
        document.body.style.cursor = cursor === 'ns-resize' ? cursor : 'grabbing'
        latest.current.start?.(data, first)
      }
      const hold = atOnce ? undefined : setTimeout(begin, HOLD_MS)
      const move = (ev: globalThis.PointerEvent) => {
        if (ev.pointerId !== id) return
        const by = { x: ev.clientX - from.x, y: ev.clientY - from.y }
        if (!active) {
          if (Math.hypot(by.x, by.y) < SLOP) return
          // a finger that moves before the hold is over scrolls
          if (!atOnce) return finish()
          begin()
        }
        latest.current.move(data, by, ev)
      }
      const finish = (ev?: globalThis.PointerEvent) => {
        clearTimeout(hold)
        ac.abort()
        stop.current = null
        carrying = false
        document.body.style.cursor = ''
        if (active) latest.current.end(data, ev)
        // the click that follows a drag comes right after it
        setTimeout(() => (dragged.current = false))
      }
      const ac = new AbortController()
      const on = { signal: ac.signal }
      addEventListener('pointermove', move, on)
      addEventListener('pointerup', (ev) => ev.pointerId === id && finish(ev), on)
      addEventListener('pointercancel', (ev) => ev.pointerId === id && finish(), on)
      // a second finger means zooming
      addEventListener('pointerdown', (ev) => ev.pointerId !== id && !active && finish(), on)
      addEventListener('keydown', (ev) => ev.key === 'Escape' && active && (ev.preventDefault(), finish()), { ...on, capture: true })
      addEventListener('contextmenu', (ev) => touch && ev.preventDefault(), on)
      stop.current = () => finish()
    },
    onClickCapture: (e: MouseEvent) => {
      if (dragged.current) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
  })
}
