import { useEffect, useLayoutEffect, type RefObject } from 'react'
import { seen } from '@/components/doc/EditorBar'

/** Between the search and a screen keyboard, and between what is found and the top of the screen. */
const GAP = 8
/** Pulled down this far it closes, or this fast (px per ms). */
const FAR = 90, FAST = 0.5

/**
 * Phone, while one searches: lifts the bar at the bottom right above the screen keyboard, and tells how
 * much room is left above it (--room). iOS moves neither by itself, see doc/EditorBar.tsx.
 */
export function useOverKeyboard(bar: RefObject<HTMLElement | null>, on: boolean) {
  useLayoutEffect(() => {
    const el = bar.current, vv = window.visualViewport
    if (!on || !el) return
    let lift = 0
    const place = () => {
      const s = seen(), bottom = el.getBoundingClientRect().bottom - lift
      lift = s.keys ? Math.min(0, s.bottom - GAP - bottom) : 0
      el.style.transform = lift ? `translateY(${lift}px)` : ''
      const row = el.querySelector<HTMLElement>('[data-search-bar]')?.offsetHeight ?? 48
      el.style.setProperty('--room', `${bottom + lift - row - GAP * 2 - s.top}px`)
    }
    place()
    // it says late how far the keyboard has slid
    const timers = [50, 150, 300, 500, 800].map((ms) => setTimeout(place, ms))
    const ro = new ResizeObserver(place)
    ro.observe(el)
    vv?.addEventListener('resize', place)
    vv?.addEventListener('scroll', place)
    window.addEventListener('resize', place)
    return () => {
      timers.forEach(clearTimeout)
      ro.disconnect()
      vv?.removeEventListener('resize', place)
      vv?.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
      el.style.transform = ''
    }
  }, [bar, on])
}

/** A window that is swiped down to close it, also from its content once that is at its top. */
export function useSwipeDown(box: RefObject<HTMLElement | null>, onClose: () => void, on: boolean) {
  useEffect(() => {
    const el = box.current
    if (!on || !el) return
    const over = new AbortController(), { signal } = over
    let from: { x: number; y: number; at: number } | null = null, pulls = false
    const back = () => {
      from = null
      pulls = false
      el.style.transition = 'translate 0.25s ease-out'
      el.style.translate = ''
    }
    el.addEventListener('touchstart', (e) => {
      if (e.touches.length > 1) return back()
      const scroller = el.querySelector('[data-scrolls]'), inside = scroller?.contains(e.target as Node)
      from = inside && scroller!.scrollTop > 0 ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp }
      pulls = false
    }, { signal, passive: true })
    el.addEventListener('touchmove', (e) => {
      if (!from) return
      const dx = e.touches[0].clientX - from.x, dy = e.touches[0].clientY - from.y
      if (!pulls) {
        if (Math.hypot(dx, dy) < 6) return
        // sideways, or up into the list: not meant for the window
        if (dy < Math.abs(dx)) return void (from = null)
        pulls = true
        el.style.transition = 'none'
      }
      if (e.cancelable) e.preventDefault()
      el.style.translate = `0 ${Math.max(0, dy)}px`
    }, { signal, passive: false })
    el.addEventListener('touchend', (e) => {
      if (!from || !pulls) return void (from = null)
      const dy = e.changedTouches[0].clientY - from.y
      if (dy > FAR || (dy > 20 && dy / (e.timeStamp - from.at) > FAST)) return onClose()
      back()
    }, { signal })
    el.addEventListener('touchcancel', back, { signal })
    return () => over.abort()
  }, [box, onClose, on])
}
