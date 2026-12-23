import { animate, type AnimationPlaybackControls } from 'motion/react'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { clampPpm } from './timeline'
import { usePinch, type Pinch } from './use-pinch'

/** What part of time is on the screen: the minute at the left edge, and px per minute. */
export type TimeScale = { left: number; ppm: number }

const EASE = [0.22, 1, 0.36, 1] as const

/**
 * Moving through time and zooming, from hours to centuries: drag (it glides on), wheel, two fingers,
 * Ctrl/Cmd + wheel, arrow keys, + and −. `range`: what is shown first, in minutes. With another width (a
 * panel opens) everything stays where it is. `zoomY`: what an upright pinch does.
 */
export function useTimeScale(ref: RefObject<HTMLElement | null>, width: number, range: [number, number], zoomY?: Pinch['zoomY']) {
  const pad = Math.min(48, width * 0.06)
  const fit = useCallback(([a, b]: [number, number]): TimeScale => {
    const ppm = clampPpm((width - pad * 2) / Math.max(1, b - a))
    return { ppm, left: (a + b) / 2 - width / 2 / ppm }
  }, [width, pad])
  /** The stretch that `show` would need for this scale. */
  const seen = useCallback(({ left, ppm }: TimeScale): [number, number] => [left + pad / ppm, left + (width - pad) / ppm], [width, pad])
  const [scale, setScale] = useState<TimeScale>(() => fit(range))
  const current = useRef(scale)
  const running = useRef<AnimationPlaybackControls | null>(null)
  const set = useCallback((s: TimeScale) => {
    current.current = s
    setScale(s)
  }, [])
  const halt = useCallback(() => running.current?.stop(), [])

  const zoomAt = useCallback((factor: number, x: number) => {
    const { left, ppm } = current.current, next = clampPpm(ppm * factor)
    set({ ppm: next, left: left + x / ppm - x / next })
  }, [set])

  /** Glides to a stretch of time; the zoom changes evenly, so far jumps stay easy to follow. */
  const show = useCallback((to: [number, number]) => {
    halt()
    const a = { ...current.current }, b = fit(to)
    const mid = (s: TimeScale) => s.left + width / 2 / s.ppm
    const [ma, mb] = [mid(a), mid(b)]
    running.current = animate(0, 1, {
      duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 0.7,
      ease: EASE,
      onUpdate: (t) => {
        const ppm = a.ppm * (b.ppm / a.ppm) ** t
        // the way in px at the zoom of the moment: no rushing past while zoomed in
        const k = b.ppm === a.ppm ? t : (1 / a.ppm - 1 / ppm) / (1 / a.ppm - 1 / b.ppm)
        set({ ppm, left: ma + (mb - ma) * k - width / 2 / ppm })
      },
    })
  }, [fit, halt, set, width])
  const zoom = useCallback((factor: number) => {
    halt()
    const from = current.current.ppm, x = width / 2
    let done = 1
    running.current = animate(0, 1, {
      duration: 0.35,
      ease: EASE,
      onUpdate: (t) => {
        const f = factor ** t
        zoomAt(f / done, x)
        done = f
      },
    })
    return from
  }, [halt, width, zoomAt])

  const middle = useRef<number | null>(null)
  usePinch(ref, {
    zoomY,
    start: () => {
      halt()
      middle.current = null
    },
    zoom: (factor, { x }) => {
      const { left, ppm } = current.current
      // two fingers also carry the time along
      if (middle.current !== null) set({ ppm, left: left - (x - middle.current) / ppm })
      middle.current = x
      zoomAt(factor, x)
    },
  })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ac = new AbortController(), on = { signal: ac.signal }
    const fingers = new Map<number, { x: number; y: number }>()
    let moved = false, speed = 0, time = 0

    el.addEventListener('wheel', (e) => {
      // with a key held down it zooms, see usePinch
      if (e.ctrlKey || e.metaKey) return
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        e.preventDefault()
        halt()
        const { left, ppm } = current.current
        set({ ppm, left: left + (e.deltaX || e.deltaY) / ppm })
      }
    }, { ...on, passive: false })

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      halt()
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (fingers.size === 1) moved = false
      speed = 0
      time = e.timeStamp
    }, on)
    addEventListener('pointermove', (e) => {
      const p = fingers.get(e.pointerId)
      if (!p) return
      const { left, ppm } = current.current
      if (fingers.size === 1) {
        const dx = e.clientX - p.x
        if (!moved && Math.abs(dx) < 4 && (e.pointerType !== 'mouse' || Math.abs(e.clientY - p.y) < 4)) return
        moved = true
        set({ ppm, left: left - dx / ppm })
        // with the mouse up and down as well; a finger scrolls by itself
        if (e.pointerType === 'mouse') el.scrollTop -= e.clientY - p.y
        const dt = Math.max(1, e.timeStamp - time)
        speed = 0.7 * (dx / dt) + 0.3 * speed
        time = e.timeStamp
      } else moved = true
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }, on)
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || fingers.size) return
      if (e.type === 'pointerup' && moved && Math.abs(speed) > 0.15 && e.timeStamp - time < 60) {
        let px = 0
        running.current = animate(0, 1, {
          type: 'inertia',
          velocity: speed * 1000,
          power: 0.35,
          timeConstant: 280,
          onUpdate: (v) => {
            const { left, ppm } = current.current
            set({ ppm, left: left - (v - px) / ppm })
            px = v
          },
        })
      }
    }
    addEventListener('pointerup', up, on)
    addEventListener('pointercancel', up, on)
    // a drag that ends on an entry doesn't open it
    el.addEventListener('click', (e) => {
      if (!moved) return
      e.stopPropagation()
      e.preventDefault()
      moved = false
    }, { ...on, capture: true })
    el.addEventListener('keydown', (e) => {
      const { left, ppm } = current.current
      if (e.key === '+' || e.key === '=') zoom(1.6)
      else if (e.key === '-') zoom(1 / 1.6)
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') set({ ppm, left: left + ((e.key === 'ArrowLeft' ? -1 : 1) * 80) / ppm })
      else return
      e.preventDefault()
    }, on)
    return () => {
      ac.abort()
      halt()
    }
  }, [ref, halt, set, zoom, zoomAt])

  return { scale, show, zoom, seen }
}
