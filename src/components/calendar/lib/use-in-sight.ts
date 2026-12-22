import { useEffect, useRef, type RefObject } from 'react'

/** Room that is left around it if there is enough. */
const MARGIN = 40

/**
 * What is opened stays in sight: if a sheet or a header covers it, the area scrolls just as far as needed.
 * `top`/`bottom`: how much of the area is covered, in px. The entry is the one that is `aria-pressed`.
 */
export function useInSight(scroller: RefObject<HTMLElement | null>, selected: string | undefined, top: number | (() => number), bottom: number) {
  const latest = useRef(top)
  useEffect(() => void (latest.current = top))
  useEffect(() => {
    if (!selected) return
    // the room under the contents has grown by then
    const frame = requestAnimationFrame(() => {
      const el = scroller.current, entry = el?.querySelector('button[aria-pressed=true]')
      if (!el || !entry || entry.closest('[data-fixed]')) return
      const area = el.getBoundingClientRect(), r = entry.getBoundingClientRect()
      const upper = area.top + (typeof latest.current === 'function' ? latest.current() : latest.current), lower = area.bottom - bottom
      // all of it if there is room, else from its beginning
      const margin = Math.max(8, Math.min(MARGIN, (lower - upper - r.height) / 2))
      const by = r.top < upper + margin || r.height > lower - upper ? r.top - upper - margin : Math.max(0, r.bottom - lower + margin)
      if (Math.abs(by) > 1) el.scrollBy({ top: by, behavior: 'smooth' })
    })
    return () => cancelAnimationFrame(frame)
  }, [selected, bottom, scroller])
}
