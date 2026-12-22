import { useCallback, useEffect, useRef, type RefObject } from 'react'

/**
 * Scrolls to a place on request. While on the way, `gliding()` is true: what passes by isn't where someone
 * wants to be, so it shouldn't be reported. `onArrive` follows once it is there. A finger or the wheel takes
 * over at any time. Snapping rests meanwhile: it would hold on to the nearest place that is drawn already.
 */
export function useGlideTo(scroller: RefObject<HTMLElement | null>, onArrive: () => void) {
  const stop = useRef<(() => void) | null>(null)
  const arrive = useRef(onArrive)
  useEffect(() => {
    arrive.current = onArrive
  })
  useEffect(() => () => stop.current?.(), [])

  const begin = useCallback((place?: { left?: number; top?: number }) => {
    const el = scroller.current
    if (!el) return
    stop.current?.()
    el.style.scrollSnapType = 'none'
    const release = () => {
      clearTimeout(timer)
      el.removeEventListener('scrollend', ended)
      el.removeEventListener('wheel', done)
      el.removeEventListener('pointerdown', done)
      stop.current = null
    }
    const done = () => {
      release()
      arrive.current()
      // what belongs to the new place is drawn one frame later
      requestAnimationFrame(() => requestAnimationFrame(() => stop.current === null && (el.style.scrollSnapType = '')))
    }
    // the end of an earlier way that this one took over is none of its own
    const ended = () => {
      if (!place || (Math.abs((place.left ?? el.scrollLeft) - el.scrollLeft) < 2 && Math.abs((place.top ?? el.scrollTop) - el.scrollTop) < 2)) done()
    }
    const timer = setTimeout(done, 1000)
    el.addEventListener('scrollend', ended)
    el.addEventListener('wheel', done, { passive: true })
    el.addEventListener('pointerdown', done)
    stop.current = release
  }, [scroller])

  const to = useCallback(
    (place: { left?: number; top?: number }, smooth: boolean) => {
      const el = scroller.current
      if (!el) return
      const there = Math.abs((place.left ?? el.scrollLeft) - el.scrollLeft) < 1 && Math.abs((place.top ?? el.scrollTop) - el.scrollTop) < 1
      if (there && !stop.current) return
      begin(place)
      el.scrollTo({ ...place, behavior: smooth ? 'smooth' : 'instant' })
    },
    [scroller, begin],
  )
  const gliding = useCallback(() => stop.current !== null, [])
  return { begin, to, gliding }
}
