import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'
import { isCarrying } from './use-drag'

const SLOP = 6

/** How far a finger has to go, or how fast (px per ms), so that a swipe turns to what is next. */
export const turns = (by: number, speed: number) => (Math.abs(by) > 50 || (Math.abs(speed) > 0.35 && by * speed > 0) ? (by < 0 ? 1 : -1) : 0)

export type Swipe = { move: (by: number) => void; /** `speed` in px per ms; 0 when it was given up. */ end: (by: number, speed: number) => void }

/**
 * Pulling something sideways with the mouse or any finger, also with a second one while the first carries
 * something. A tap of such a second finger counts as a click, which browsers leave out.
 */
export function useSwipe(handlers: Swipe) {
  const latest = useRef(handlers)
  useEffect(() => void (latest.current = handlers))
  const running = useRef<AbortController | null>(null), swiped = useRef(false)
  useEffect(() => () => running.current?.abort(), [])

  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || running.current) return
      const { clientX, clientY, pointerId: id } = e, button = !e.isPrimary && isCarrying() ? (e.target as HTMLElement).closest('button') : null
      const ac = new AbortController(), on = { signal: ac.signal }
      running.current = ac
      swiped.current = false
      let active = false, last = clientX, time = e.timeStamp, speed = 0
      const over = () => {
        ac.abort()
        running.current = null
      }
      addEventListener('pointermove', (ev) => {
        if (ev.pointerId !== id) return
        const x = ev.clientX - clientX, y = ev.clientY - clientY
        if (!active) {
          if (Math.hypot(x, y) < SLOP) return
          if (Math.abs(y) > Math.abs(x)) return over()
          active = swiped.current = true
        }
        speed = 0.6 * ((ev.clientX - last) / Math.max(1, ev.timeStamp - time)) + 0.4 * speed
        last = ev.clientX
        time = ev.timeStamp
        latest.current.move(x)
      }, on)
      const finish = (ev: globalThis.PointerEvent) => {
        if (ev.pointerId !== id) return
        over()
        if (active) latest.current.end(ev.type === 'pointerup' ? last - clientX : 0, ev.type === 'pointerup' && ev.timeStamp - time < 80 ? speed : 0)
        else if (ev.type === 'pointerup') button?.click()
        // the click that follows comes right after it
        setTimeout(() => (swiped.current = false))
      }
      addEventListener('pointerup', finish, on)
      addEventListener('pointercancel', finish, on)
    },
    onClickCapture: (e: MouseEvent) => {
      if (!swiped.current) return
      e.preventDefault()
      e.stopPropagation()
    },
  }
}
