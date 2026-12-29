import { useEffect, useRef } from 'react'

/** A canvas as sharp as the screen, drawn anew when its size changes. */
export function useCanvas(draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
  const ref = useRef<HTMLCanvasElement>(null), latest = useRef(draw)
  const paint = useRef(() => {
    const el = ref.current, c = el?.getContext('2d')
    if (!el || !c) return
    const w = el.clientWidth, h = el.clientHeight, dpr = devicePixelRatio
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr)
      el.height = Math.round(h * dpr)
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, w, h)
    latest.current(c, w, h)
  })
  useEffect(() => {
    latest.current = draw
    paint.current()
  })
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(() => paint.current())
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return ref
}
