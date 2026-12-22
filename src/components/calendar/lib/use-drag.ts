import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'

const HOLD_MS = 300, SLOP = 5

export type Drag<T> = {
  start?: (data: T, e: globalThis.PointerEvent) => void
  move: (data: T, by: { x: number; y: number }, e: globalThis.PointerEvent) => void
  /** `e` is missing when the drag was given up. */
  end: (data: T, e?: globalThis.PointerEvent) => void
}

/**
 * Picking something up and putting it down: with the mouse as soon as it moves, with a finger after
 * holding it for a moment (a quick swipe still scrolls). A plain click or tap passes through.
 */
export function useDrag<T>(handlers: Drag<T>) {
  const latest = useRef(handlers)
  useEffect(() => void (latest.current = handlers))
  const stop = useRef<(() => void) | null>(null)
  const dragged = useRef(false)
  useEffect(() => () => stop.current?.(), [])

  return (data: T) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || stop.current) return
      e.stopPropagation()
      const from = { x: e.clientX, y: e.clientY }, id = e.pointerId, touch = e.pointerType !== 'mouse', first = e.nativeEvent
      let active = false
      dragged.current = false
      const begin = () => {
        active = true
        dragged.current = true
        if (touch) navigator.vibrate?.(10)
        document.body.style.cursor = 'grabbing'
        latest.current.start?.(data, first)
      }
      const hold = touch ? setTimeout(begin, HOLD_MS) : undefined
      const move = (ev: globalThis.PointerEvent) => {
        if (ev.pointerId !== id) return
        const by = { x: ev.clientX - from.x, y: ev.clientY - from.y }
        if (!active) {
          if (Math.hypot(by.x, by.y) < SLOP) return
          // a finger that moves before the hold is over scrolls
          if (touch) return finish()
          begin()
        }
        latest.current.move(data, by, ev)
      }
      const finish = (ev?: globalThis.PointerEvent) => {
        clearTimeout(hold)
        ac.abort()
        stop.current = null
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
      addEventListener('keydown', (ev) => ev.key === 'Escape' && active && (ev.preventDefault(), finish()), { ...on, capture: true })
      // keeps the page still while a finger carries something
      addEventListener('touchmove', (ev) => active && ev.preventDefault(), { ...on, passive: false })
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
