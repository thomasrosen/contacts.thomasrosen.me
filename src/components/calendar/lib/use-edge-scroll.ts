import { useCallback, useEffect, useRef, type RefObject } from 'react'

const ZONE = 52, SPEED = 13, WAIT_MS = 650

export type EdgeScroll = { onScroll: () => void; onSide?: (way: -1 | 1) => void; /** What covers the edges, in px. */ top?: number | (() => number); left?: number; bottom?: number }

/**
 * While something is carried to the edge of an area, more of it comes into sight: up and down it scrolls,
 * at the sides (`onSide`) it turns to what is next after a moment. Call `at` with every move and `stop` at the end.
 */
export function useEdgeScroll(ref: RefObject<HTMLElement | null>, { onScroll, onSide, top = 0, left = 0, bottom = 0 }: EdgeScroll) {
  const latest = useRef({ onScroll, onSide, top, left, bottom })
  useEffect(() => void (latest.current = { onScroll, onSide, top, left, bottom }))
  /** Where the pointer is, and how far up and down it has been: picked up at an edge, nothing scrolls until it goes further there. */
  const place = useRef<{ x: number; y: number; high: number; low: number } | null>(null)
  const frame = useRef(0), side = useRef<{ way: number; since: number }>({ way: 0, since: 0 })

  const tick = useCallback(() => {
    const el = ref.current, p = place.current
    if (!el || !p) return
    const { onScroll, onSide, top, left, bottom } = latest.current
    const r = el.getBoundingClientRect(), upper = r.top + (typeof top === 'function' ? top() : top), lower = r.bottom - bottom
    const zone = Math.min(ZONE, (lower - upper) * 0.14), from = Math.min(upper + zone, p.low - 10), to = Math.max(lower - zone, p.high + 10)
    const by = p.y < from ? (p.y - from) / zone : p.y > to ? (p.y - to) / zone : 0
    if (by) {
      // slowly at first
      el.scrollTop += Math.sign(by) * Math.max(1, Math.min(1, Math.abs(by)) ** 1.6 * SPEED)
      onScroll()
    }
    const way = p.x < r.left + left + 20 ? -1 : p.x > r.right - 20 ? 1 : 0
    const now = performance.now()
    if (way !== side.current.way) side.current = { way, since: now }
    else if (way && onSide && now - side.current.since > WAIT_MS) {
      side.current.since = now + 250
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
    // `low`/`high`: where it was picked up
    place.current = { x, y, low: running?.low ?? y, high: running?.high ?? y }
    if (!running) frame.current = requestAnimationFrame(tick)
  }, [tick])
  useEffect(() => stop, [stop])
  return { at, stop }
}
