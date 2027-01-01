import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { feelMenu } from '@/lib/haptics'

/** As long as until a menu opens (lift.ts): a slow tap is still a tap. */
const HOLD_MS = 500
/** So far a finger may slip, in px; a mouse that moves marks things. */
const SLOP = 10, MOUSE_SLOP = 3

/** The look of a day that is held, the same as of an event that is drawn into the hours. */
export const HELD = 'rounded-[4px] bg-foreground/5 outline outline-1 -outline-offset-1 outline-dashed outline-foreground/50'

/**
 * Pressing something long, with a finger or the mouse: after a moment it is `held`, and once it is let go `act` runs. Until
 * then moving away gives it up, as does scrolling or a second finger. A short press stays a click.
 */
export function useHold<T>(act?: (data: T) => void) {
  const [held, setHeld] = useState<T>()
  const latest = useRef(act), stop = useRef<(() => void) | undefined>(undefined), done = useRef(false)
  useEffect(() => void (latest.current = act))
  useEffect(() => () => stop.current?.(), [])

  const press = useCallback(
    (data: T) => ({
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        stop.current?.()
        if (e.button !== 0 || !e.isPrimary || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
        const { clientX, clientY, pointerId: id, currentTarget: el } = e, touch = e.pointerType !== 'mouse'
        const ac = new AbortController(), on = { signal: ac.signal }
        let active = false
        const timer = setTimeout(() => {
          active = true
          setHeld(() => data)
          if (touch) feelMenu()
        }, HOLD_MS)
        const over = () => {
          clearTimeout(timer)
          ac.abort()
          stop.current = undefined
          if (active) setHeld(undefined)
        }
        stop.current = over
        addEventListener('pointermove', (ev) => ev.pointerId === id && Math.hypot(ev.clientX - clientX, ev.clientY - clientY) > (touch ? SLOP : MOUSE_SLOP) && over(), on)
        addEventListener('pointerup', (ev) => {
          if (ev.pointerId !== id) return
          over()
          if (!active) return
          // no click on it, nor on what opens under the finger
          done.current = true
          setTimeout(() => (done.current = false))
          if (touch) el.addEventListener('touchend', (t) => t.cancelable && t.preventDefault(), { once: true, passive: false })
          latest.current?.(data)
        }, on)
        addEventListener('pointercancel', (ev) => ev.pointerId === id && over(), on)
        addEventListener('pointerdown', (ev) => ev.pointerId !== id && over(), on)
        // Android sends one for a long press
        addEventListener('contextmenu', (ev) => touch && ev.preventDefault(), on)
      },
      onClickCapture: (e: MouseEvent) => {
        if (!done.current) return
        e.preventDefault()
        e.stopPropagation()
      },
    }),
    [],
  )
  return { held, press: act && press }
}
