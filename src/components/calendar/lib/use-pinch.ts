import { useEffect, useRef, type RefObject } from 'react'

export type Pinch = {
  /** `factor`: how much larger since the last call; `at`: the middle of the fingers, inside the area. */
  zoom: (factor: number, at: { x: number; y: number }) => void
  start?: () => void
  end?: () => void
}
/** Safari's own events for a pinch on a trackpad. */
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number }

/**
 * Zooming an area as one is used to: two fingers on a screen, a pinch on a trackpad, or the wheel with
 * Ctrl/Cmd. The page itself stays as large as it is.
 */
export function usePinch(ref: RefObject<HTMLElement | null>, handlers: Pinch) {
  const latest = useRef(handlers)
  useEffect(() => void (latest.current = handlers))
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ac = new AbortController(), on = { signal: ac.signal, passive: false }
    const inside = (x: number, y: number) => {
      const r = el.getBoundingClientRect()
      return { x: x - r.left, y: y - r.top }
    }
    let active = false
    const begin = () => {
      if (active) return
      active = true
      latest.current.start?.()
    }
    const finish = () => {
      if (!active) return
      active = false
      latest.current.end?.()
    }

    let distance = 0
    const spread = ([a, b]: TouchList | Touch[]) => Math.max(30, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
    el.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 2) return
      e.preventDefault()
      distance = spread(e.touches)
      begin()
    }, on)
    el.addEventListener('touchmove', (e) => {
      if (!distance || e.touches.length !== 2) return
      if (e.cancelable) e.preventDefault()
      const now = spread(e.touches), [a, b] = e.touches
      latest.current.zoom(now / distance, inside((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2))
      distance = now
    }, on)
    const lift = (e: TouchEvent) => {
      if (!distance || e.touches.length > 1) return
      distance = 0
      finish()
    }
    el.addEventListener('touchend', lift, on)
    el.addEventListener('touchcancel', lift, on)

    // the wheel has no end: it is over when nothing came for a moment
    let quiet: ReturnType<typeof setTimeout> | undefined
    el.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      begin()
      // a mouse wheel jumps in large steps, a trackpad glides in small ones
      const by = Math.max(-40, Math.min(40, e.deltaY * (e.deltaMode ? 16 : 1)))
      latest.current.zoom(Math.exp(-by * 0.01), inside(e.clientX, e.clientY))
      clearTimeout(quiet)
      quiet = setTimeout(finish, 160)
    }, on)

    let scale = 1
    const gesture = (type: string, f: (e: GestureEvent) => void) =>
      el.addEventListener(type, (e) => {
        e.preventDefault()
        // on a touch screen the fingers were counted already
        if (!distance) f(e as GestureEvent)
      }, on)
    gesture('gesturestart', () => {
      scale = 1
      begin()
    })
    gesture('gesturechange', (e) => {
      latest.current.zoom(e.scale / scale, inside(e.clientX, e.clientY))
      scale = e.scale
    })
    gesture('gestureend', finish)
    return () => {
      ac.abort()
      clearTimeout(quiet)
    }
  }, [ref])
}

/** Zooming is for what can show more or less of itself; the page as a whole keeps its size. */
export function useFixedPage() {
  useEffect(() => {
    const ac = new AbortController(), on = { signal: ac.signal, passive: false }
    const no = (e: Event) => e.preventDefault()
    document.addEventListener('gesturestart', no, on)
    document.addEventListener('gesturechange', no, on)
    document.addEventListener('wheel', (e) => (e.ctrlKey || e.metaKey) && e.preventDefault(), on)
    document.addEventListener('touchmove', (e) => e.touches.length > 1 && e.cancelable && e.preventDefault(), on)
    return () => ac.abort()
  }, [])
}
