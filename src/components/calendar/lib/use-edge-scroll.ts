import { useCallback, useEffect, useRef, type RefObject } from 'react'

const ZONE = 52, SPEED = 13, WAIT_MS = 450

export type EdgeScroll = { onScroll: () => void; onSide?: (way: -1 | 1) => void; /** What covers the edges, in px. */ top?: number | (() => number); left?: number; bottom?: number }

/**
 * While something is carried to the edge of an area, more of it comes into sight: up and down it scrolls,
 * at the sides (`onSide`) it turns to what is next after a moment, again and again. Call `at` with every move and `stop` at the end.
 */
export function useEdgeScroll(ref: RefObject<HTMLElement | null>, { onScroll, onSide, top = 0, left = 0, bottom = 0 }: EdgeScroll) {
  const latest = useRef({ onScroll, onSide, top, left, bottom })
  useEffect(() => void (latest.current = { onScroll, onSide, top, left, bottom }))
  /** Where the pointer is and where it was at first: picked up at an edge, nothing happens until it goes further there. */
  const place = useRef<{ x: number; y: number; fromX: number; fromY: number } | null>(null)
  const frame = useRef(0), side = useRef<{ way: number; since: number }>({ way: 0, since: 0 })

  const tick = useCallback(() => {
    const el = ref.current, p = place.current
    if (!el || !p) return
    const { onScroll, onSide, top, left, bottom } = latest.current
    const r = el.getBoundingClientRect(), upper = r.top + (typeof top === 'function' ? top() : top), lower = r.bottom - bottom
    const zone = Math.min(ZONE, (lower - upper) * 0.14), from = Math.min(upper + zone, p.fromY - 10), to = Math.max(lower - zone, p.fromY + 10)
    // above the area there may be something else to go to
    const by = p.y < r.top ? 0 : p.y < from ? (p.y - from) / zone : p.y > to ? (p.y - to) / zone : 0
    if (by) {
      // slowly at first
      el.scrollTop += Math.sign(by) * Math.max(1, Math.min(1, Math.abs(by)) ** 1.6 * SPEED)
      onScroll()
    }
    const reach = Math.min(44, (r.width - left) * 0.12)
    const way = p.x < Math.min(r.left + left + reach, p.fromX - 16) ? -1 : p.x > Math.max(r.right - reach, p.fromX + 16) ? 1 : 0
    const now = performance.now()
    if (way !== side.current.way) side.current = { way, since: now }
    else if (way && onSide && now - side.current.since > WAIT_MS) {
      side.current.since = now + 350
      onSide(way)
    }
    // eslint-disable-next-line react-hooks/immutability
    frame.current = requestAnimationFrame(tick)
  }, [ref])
  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current)
    place.current = null
    side.current.way = 0
  }, [])
  const at = useCallback((x: number, y: number) => {
    const running = place.current
    place.current = { x, y, fromX: running?.fromX ?? x, fromY: running?.fromY ?? y }
    if (!running) frame.current = requestAnimationFrame(tick)
  }, [tick])
  useEffect(() => stop, [stop])
  return { at, stop }
}
