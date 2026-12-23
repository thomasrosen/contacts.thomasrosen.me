import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useApp } from '@/context'

/*
 * Moving and zooming a drawing in the main area (family tree, org chart), like the graph: drag,
 * wheel or two fingers; zoom with pinch, Ctrl/Cmd + wheel or zoomAt (buttons). What floats above
 * the drawing (toolbar, buttons) carries `data-tree-ui` and is left alone.
 */

export type Cam = { x: number; y: number; k: number }
const MIN_K = 0.03, MAX_K = 5
export const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k))

export function usePanZoom(initial: Cam | null, onChange: (c: Cam) => void) {
  const { selection, compact, sheetSnap, clickGround } = useApp()
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  const [cam, setCamState] = useState<Cam>(() => initial ?? { x: 0, y: 0, k: 1 })
  const camRef = useRef(cam)
  const [animate, setAnimate] = useState(false)
  const setCam = useCallback(
    (c: Cam, animated = false) => {
      camRef.current = c
      setAnimate(animated)
      setCamState(c)
      onChange(c)
    },
    [onChange],
  )

  /** The part of the screen that isn't covered by toolbar, editor card or sheet. */
  const view = () => {
    const open = selection.kind !== 'none'
    const top = compact ? 140 : 80
    const right = !compact && open ? 26 * 16 + 12 + 60 : 76
    const bottom = compact && open ? (sheetSnap === 'peek' ? 100 : size.h / 2) : 24
    const left = 16
    return { left, top, w: Math.max(100, size.w - left - right), h: Math.max(100, size.h - top - bottom) }
  }
  /** Bring a point of the drawing to the middle of that part. */
  const centre = (at: { x: number; y: number }, animated = true, zoom?: number) => {
    const v = view()
    const k = zoom ?? Math.max(camRef.current.k, 0.9)
    setCam({ k, x: v.left + v.w / 2 - at.x * k, y: v.top + v.h / 2 - at.y * k }, animated)
  }

  /** Show a part of the drawing as big as it fits, but not bigger than `max`. */
  const showRect = (r: { x: number; y: number; w: number; h: number }, max = 1.1) => {
    const v = view()
    const k = clampK(Math.min(max, v.w / r.w, v.h / r.h))
    centre({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, true, k)
    return k
  }

  const zoomAt = (f: number, px?: number, py?: number, animated = false) => {
    const c = camRef.current
    const k = clampK(c.k * f)
    const x0 = px ?? size.w / 2, y0 = py ?? size.h / 2
    setCam({ k, x: x0 - ((x0 - c.x) * k) / c.k, y: y0 - ((y0 - c.y) * k) / c.k }, animated)
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('[data-tree-ui]')) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        const c = camRef.current
        const k = clampK(c.k * Math.exp(-e.deltaY * 0.01))
        const px = e.clientX - r.left, py = e.clientY - r.top
        setCam({ k, x: px - ((px - c.x) * k) / c.k, y: py - ((py - c.y) * k) / c.k })
      } else {
        const c = camRef.current
        const f = e.deltaMode === 1 ? 16 : 1
        setCam({ ...c, x: c.x - e.deltaX * f, y: c.y - e.deltaY * f })
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setCam])

  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const drag = useRef<{ moved: boolean; x: number; y: number; cam: Cam; dist?: number } | null>(null)
  const local = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const startGesture = (moved: boolean) => {
    const ps = [...pointers.current.values()]
    const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length, cy = ps.reduce((s, p) => s + p.y, 0) / ps.length
    drag.current = { moved, x: cx, y: cy, cam: camRef.current, dist: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : undefined }
  }
  const onPointerDown = (e: React.PointerEvent) => {
    // menus and popovers opened from here are elsewhere on the page, but their events come by
    if (!ref.current?.contains(e.target as Node)) return
    if ((e.target as HTMLElement).closest('[data-tree-ui]')) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    pointers.current.set(e.pointerId, local(e))
    setAnimate(false)
    // a second finger: pinch (and no click at the end)
    startGesture(pointers.current.size > 1)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !drag.current) return
    pointers.current.set(e.pointerId, local(e))
    const ps = [...pointers.current.values()]
    const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length, cy = ps.reduce((s, p) => s + p.y, 0) / ps.length
    const d = drag.current
    if (!d.moved) {
      if (Math.hypot(cx - d.x, cy - d.y) < 5) return
      d.moved = true
      ref.current?.setPointerCapture(e.pointerId)
    }
    let k = d.cam.k
    if (ps.length > 1 && d.dist) k = clampK(d.cam.k * (Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) / d.dist))
    // the point under the fingers stays under them
    setCam({ k, x: cx - ((d.x - d.cam.x) * k) / d.cam.k, y: cy - ((d.y - d.cam.y) * k) / d.cam.k })
  }
  const onPointerUp = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return
    // one finger of two lifted: go on moving with the other
    if (pointers.current.size) startGesture(true)
  }
  const onClickCapture = (e: React.MouseEvent) => {
    // the end of a drag is no click on what is below
    if (drag.current?.moved) {
      e.stopPropagation()
      e.preventDefault()
    }
    if (!pointers.current.size) drag.current = null
  }
  /** Beside everything that can be clicked. */
  const onClick = (e: React.MouseEvent) => {
    const el = e.target as Element
    if (ref.current?.contains(el) && !el.closest('[data-tree-ui],[data-person],[data-line],button')) clickGround()
  }
  /** Forget the fingers that are down (a context menu took over). */
  const cancel = () => {
    pointers.current.clear()
    drag.current = null
  }
  return {
    ref,
    size,
    cam,
    camRef,
    animate,
    setCam,
    view,
    centre,
    showRect,
    zoomAt,
    cancel,
    transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})`,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onClickCapture, onClick },
  }
}
