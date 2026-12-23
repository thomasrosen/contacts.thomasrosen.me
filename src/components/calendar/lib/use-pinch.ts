import { useEffect, useRef, type RefObject } from 'react'
import { isCarrying } from './use-drag'
import type { Swipe } from './use-swipe'

export type Pinch = {
  /** `factor`: how much larger since the last call; `at`: the middle of the fingers, inside the area. */
  zoom: (factor: number, at: { x: number; y: number }) => void
  /**
   * The same for another direction, if there is one: a pinch goes either sideways (`zoom`) or upright
   * (`zoomY`), whichever it is when it begins; on a trackpad and with the wheel upright with Shift.
   */
  zoomY?: (factor: number, at: { x: number; y: number }) => void
  start?: () => void
  end?: () => void
  /** While a finger carries something, another one that goes sideways does this instead of zooming. */
  swipe?: Swipe
}
/** Safari's own events for a pinch on a trackpad. */
type GestureEvent = UIEvent & { scale: number; shiftKey: boolean; clientX: number; clientY: number }

/** So far fingers go, in px, before it is clear which way they pinch. */
const DECIDE = 10
/** So many times more upright than sideways is an upright pinch: thumb and finger go a little upright by themselves. */
const UPRIGHT = 2.4

/**
 * Zooming an area as one is used to: two fingers on a screen, a pinch on a trackpad, or the wheel with
 * Ctrl/Cmd. The page itself stays as large as it is. While one finger carries something, a second one
 * zooms together with it, or two others do.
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

    let distance = 0, touching = false
    /** Which way two fingers pinch, and how far apart they were before that was clear. */
    let way: 'x' | 'y' | undefined, apart = { x: 0, y: 0 }
    const gap = ([a, b]: TouchList | Touch[]) => ({ x: Math.abs(a.clientX - b.clientX), y: Math.abs(a.clientY - b.clientY) })
    /** The finger that came first: while something is carried, the one that carries. */
    let first = -1
    /** The finger beside a carrying one: where it and the other came down, and what it turned out to do. */
    let second: { id: number; x: number; y: number; heldX: number; heldY: number; way?: 'zoom' | 'swipe'; last: number; time: number; speed: number } | null = null
    const spread = ([a, b]: TouchList | Touch[]) => Math.max(30, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
    const others = (e: TouchEvent) => [...e.touches].filter((t) => !isCarrying() || t.identifier !== first)
    el.addEventListener('touchstart', (e) => {
      touching = true
      if (e.touches.length === 1) first = e.touches[0].identifier
      const free = others(e)
      if (free.length === 1 && e.touches.length === 2) {
        e.preventDefault()
        const [b] = free, held = [...e.touches].find((t) => t !== b)!
        second = { id: b.identifier, x: b.clientX, y: b.clientY, heldX: held.clientX, heldY: held.clientY, last: b.clientX, time: e.timeStamp, speed: 0 }
        distance = spread(e.touches)
        return
      }
      if (free.length !== 2) return
      e.preventDefault()
      letGo()
      distance = spread(free)
      apart = gap(free)
      way = undefined
      begin()
    }, on)
    el.addEventListener('touchmove', (e) => {
      if (!distance) return
      if (second) {
        const b = [...e.touches].find((t) => t.identifier === second!.id), held = [...e.touches].find((t) => t.identifier === first)
        if (!b || !held) return
        if (e.cancelable) e.preventDefault()
        const x = b.clientX - second.x, y = b.clientY - second.y
        if (!second.way) {
          if (Math.hypot(x, y) < 8 && Math.abs(spread(e.touches) - distance) < 12) return
          second.way = latest.current.swipe && Math.abs(x) > Math.abs(y) * 1.2 && Math.hypot(held.clientX - second.heldX, held.clientY - second.heldY) < Math.abs(x) / 2 ? 'swipe' : 'zoom'
          if (second.way === 'zoom') {
            distance = spread(e.touches)
            begin()
          }
        }
        if (second.way === 'swipe') {
          if (b.clientX !== second.last) {
            second.speed = 0.6 * ((b.clientX - second.last) / Math.max(1, e.timeStamp - second.time)) + 0.4 * second.speed
            second.last = b.clientX
            second.time = e.timeStamp
          }
          return latest.current.swipe?.move(x)
        }
      }
      const pair = second ? e.touches : others(e)
      if (pair.length !== 2) return
      if (e.cancelable) e.preventDefault()
      const now = spread(pair), [a, b] = pair
      if (latest.current.zoomY && !way) {
        const { x, y } = gap(pair), dx = Math.abs(x - apart.x), dy = Math.abs(y - apart.y)
        if (Math.max(dx, dy) < DECIDE) return
        way = dy > dx * UPRIGHT ? 'y' : 'x'
        distance = now
      }
      const zoom = (way === 'y' && latest.current.zoomY) || latest.current.zoom
      zoom(now / distance, inside((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2))
      distance = now
    }, on)
    /** A swipe beside something carried is over. */
    const letGo = (time = Infinity) => {
      const s = second
      second = null
      if (s?.way === 'swipe') latest.current.swipe?.end(s.last - s.x, time - s.time < 80 ? s.speed : 0)
    }
    const lift = (e: TouchEvent) => {
      touching = e.touches.length > 0
      if (!distance || (!second && others(e).length > 1)) return
      distance = 0
      letGo(e.timeStamp)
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
      const by = Math.max(-40, Math.min(40, (e.deltaY || e.deltaX) * (e.deltaMode ? 16 : 1)))
      const zoom = (e.shiftKey && latest.current.zoomY) || latest.current.zoom
      zoom(Math.exp(-by * 0.01), inside(e.clientX, e.clientY))
      clearTimeout(quiet)
      quiet = setTimeout(finish, 160)
    }, on)

    let scale = 1
    const gesture = (type: string, f: (e: GestureEvent) => void) =>
      el.addEventListener(type, (e) => {
        e.preventDefault()
        // on a touch screen the fingers were counted already
        if (!touching) f(e as GestureEvent)
      }, on)
    gesture('gesturestart', () => {
      scale = 1
      begin()
    })
    gesture('gesturechange', (e) => {
      const zoom = (e.shiftKey && latest.current.zoomY) || latest.current.zoom
      zoom(e.scale / scale, inside(e.clientX, e.clientY))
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
