import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { personMenuBusy } from '@/components/PersonActions'
import { useAllPicks } from '@/components/picks'
import { useApp } from '@/context'
import { growth, paneRoom } from '@/lib/paneRoom'
import { SHEET_HALF } from '@/state/ui'

/*
 * Moving and zooming a drawing in the main area (family tree, org chart), as on Apple devices:
 * - move: a finger, the wheel, two fingers on a trackpad, the middle mouse button, or a drag that
 *   begins on a person or a line; let go of with a swing, a finger lets it glide on
 * - choose: the mouse draws a rectangle on the background, everybody in it (`data-person`) is
 *   chosen, with Shift or Cmd added to who was; letting go opens their menu. The rectangle is
 *   the `Choosing` that gets `markRef`.
 * - zoom: pinch (screen or trackpad), Ctrl/Cmd + wheel, zoomAt (buttons), double tap or double
 *   click beside people and lines (closer), tap with two fingers (further away)
 * What floats above the drawing (toolbar, buttons) carries `data-tree-ui` and is left alone.
 */

/** Safari's own events for a pinch on a trackpad; it sends no wheel with Ctrl for it, as others do. */
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number }

/** A tap is shorter than this (ms) and its finger stays within so many px; two in a row count as double. */
const TAP_MS = 300, TAP_PX = 10, DOUBLE_PX = 30
/** What is left of the speed of a glide after each ms, as when scrolling on iOS; below `SLOW` px/ms it ends. */
const GLIDE = 0.998, SLOW = 0.02
/** What has a click of its own. */
const CLICKABLE = '[data-tree-ui],[data-person],[data-line],button'

export type Cam = { x: number; y: number; k: number }
const MIN_K = 0.03, MAX_K = 5
export const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k))

export function usePanZoom(initial: Cam | null, onChange: (c: Cam) => void) {
  const { selection, compact, sheetSnap, clickGround, picked, setPicked } = useApp()
  const ref = useRef<HTMLDivElement>(null)
  useAllPicks(ref, () => [...ref.current!.querySelectorAll<HTMLElement>('[data-person]')].flatMap((p) => p.dataset.person || []))
  const [size, setSize] = useState({ w: 0, h: 0 })
  const narrow = useRef(compact)
  narrow.current = compact
  const [cam, setCamState] = useState<Cam>(() => initial ?? { x: 0, y: 0, k: 1 })
  const camRef = useRef(cam)
  const [animate, setAnimate] = useState(false)
  const glide = useRef(0)
  const stopGlide = useCallback(() => {
    cancelAnimationFrame(glide.current)
    glide.current = 0
  }, [])
  useEffect(() => stopGlide, [stopGlide])
  const setCam = useCallback(
    (c: Cam, animated = false) => {
      stopGlide()
      camRef.current = c
      setAnimate(animated)
      setCamState(c)
      onChange(c)
    },
    [onChange, stopGlide],
  )

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let was = { w: el.clientWidth, h: el.clientHeight }
    const ro = new ResizeObserver(() => {
      const now = { w: el.clientWidth, h: el.clientHeight }, c = camRef.current, k = clampK(c.k * growth(was.w, now.w))
      // what is in the middle stays there
      if (was.w > 50 && now.w !== was.w && !narrow.current) setCam({ k, x: now.w / 2 - ((was.w / 2 - c.x) * k) / c.k, y: now.h / 2 - ((was.h / 2 - c.y) * k) / c.k })
      was = now
      setSize(now)
    })
    ro.observe(el)
    setSize(was)
    return () => ro.disconnect()
  }, [setCam])

  /** The part of the screen that isn't covered by toolbar, editor card or sheet. */
  const view = () => {
    const open = selection.kind !== 'none'
    const top = compact ? 140 : 80
    const right = 76 + paneRoom(ref.current).right
    const bottom = compact && open ? (sheetSnap === 'peek' ? 100 : size.h * SHEET_HALF) : 84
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
  const pointers = useRef(new Map<number, { x: number; y: number }>())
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
    // a pinch on a trackpad in Safari; on a touch screen the fingers are counted below already
    let pinch: Cam | null = null
    const onGestureStart = (e: Event) => {
      e.preventDefault()
      pinch = pointers.current.size || (e.target as HTMLElement).closest('[data-tree-ui]') ? null : camRef.current
    }
    const onGestureChange = (e: Event) => {
      e.preventDefault()
      if (!pinch) return
      const { scale, clientX, clientY } = e as GestureEvent
      const r = el.getBoundingClientRect(), c = camRef.current
      const k = clampK(pinch.k * scale)
      const px = clientX - r.left, py = clientY - r.top
      setCam({ k, x: px - ((px - c.x) * k) / c.k, y: py - ((py - c.y) * k) / c.k })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('gesturestart', onGestureStart)
    el.addEventListener('gesturechange', onGestureChange)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('gesturestart', onGestureStart)
      el.removeEventListener('gesturechange', onGestureChange)
    }
  }, [setCam])

  const drag = useRef<{ moved: boolean; x: number; y: number; cam: Cam; dist?: number } | null>(null)
  /** Since the first finger came down: may it still be a tap, and with how many fingers? */
  const tap = useRef<{ time: number; fingers: number; from: Map<number, { x: number; y: number }>; still: boolean } | null>(null)
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null)
  /** Where a single finger was in the last moments, for the speed it lets go with. */
  const trail = useRef<{ time: number; x: number; y: number }[]>([])
  /** The rectangle the mouse draws: where it began on the page and who was chosen before. */
  const markRef = useRef<HTMLDivElement>(null)
  const mark = useRef<{ x: number; y: number; had: string[]; moved: boolean } | null>(null)
  const markTo = (x: number, y: number) => {
    const m = mark.current!, box = ref.current!.getBoundingClientRect()
    const l = Math.min(m.x, x), t = Math.min(m.y, y), r = Math.max(m.x, x), b = Math.max(m.y, y)
    if (markRef.current) Object.assign(markRef.current.style, { display: 'block', left: `${l - box.left}px`, top: `${t - box.top}px`, width: `${r - l}px`, height: `${b - t}px` })
    const inside: string[] = []
    for (const p of ref.current!.querySelectorAll<HTMLElement>('[data-person]')) {
      const q = p.getBoundingClientRect(), cx = q.left + q.width / 2, cy = q.top + q.height / 2
      if (p.dataset.person && cx >= l && cx <= r && cy >= t && cy <= b) inside.push(p.dataset.person)
    }
    setPicked([...new Set([...m.had, ...inside])])
  }
  const endMark = () => {
    mark.current = null
    if (markRef.current) markRef.current.style.display = 'none'
  }
  const local = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const startGesture = (moved: boolean) => {
    trail.current = []
    const ps = [...pointers.current.values()]
    const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length, cy = ps.reduce((s, p) => s + p.y, 0) / ps.length
    drag.current = { moved, x: cx, y: cy, cam: camRef.current, dist: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : undefined }
  }
  const onPointerDown = (e: React.PointerEvent) => {
    // menus and popovers opened from here are elsewhere on the page, but their events come by
    if (!ref.current?.contains(e.target as Node)) return
    if ((e.target as HTMLElement).closest('[data-tree-ui]')) return
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return
    // the mouse draws a rectangle on the background; a tap that closes a menu does not begin one
    if (e.pointerType === 'mouse' && e.button === 0 && !(e.target as Element).closest(CLICKABLE) && !personMenuBusy())
      mark.current = { x: e.clientX, y: e.clientY, had: e.shiftKey || e.metaKey || e.ctrlKey ? picked : [], moved: false }
    const at = local(e), first = !pointers.current.size
    pointers.current.set(e.pointerId, at)
    setAnimate(false)
    // a finger that stops a glide does nothing else
    const gliding = glide.current !== 0
    stopGlide()
    if (first) tap.current = { time: e.timeStamp, fingers: 0, from: new Map(), still: !gliding }
    if (tap.current) {
      tap.current.fingers++
      tap.current.from.set(e.pointerId, at)
    }
    // a second finger: pinch (and no click at the end)
    startGesture(!first || gliding)
    if (first && e.pointerType === 'touch') trail.current = [{ time: e.timeStamp, ...at }]
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !drag.current) return
    const at = local(e)
    pointers.current.set(e.pointerId, at)
    const from = tap.current?.from.get(e.pointerId)
    if (from && Math.hypot(at.x - from.x, at.y - from.y) > TAP_PX) tap.current!.still = false
    if (e.pointerType === 'touch' && pointers.current.size === 1) trail.current = [...trail.current.filter((p) => e.timeStamp - p.time < 100), { time: e.timeStamp, ...at }]
    const m = mark.current
    if (m) {
      if (!m.moved) {
        if (Math.hypot(e.clientX - m.x, e.clientY - m.y) < 5) return
        m.moved = drag.current.moved = true
        ref.current?.setPointerCapture(e.pointerId)
      }
      return markTo(e.clientX, e.clientY)
    }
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
  /** Goes on moving with a speed (px/ms) that gets less and less. */
  const startGlide = (vx: number, vy: number) => {
    let last = performance.now()
    const step = (now: number) => {
      const ms = Math.max(0, now - last), c = camRef.current
      last = now
      setCam({ ...c, x: c.x + vx * ms, y: c.y + vy * ms })
      vx *= GLIDE ** ms
      vy *= GLIDE ** ms
      if (Math.hypot(vx, vy) > SLOW) glide.current = requestAnimationFrame(step)
    }
    glide.current = requestAnimationFrame(step)
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const at = pointers.current.get(e.pointerId)
    if (!at || !pointers.current.delete(e.pointerId)) return
    if (mark.current?.moved) {
      endMark()
      tap.current = lastTap.current = null
      return
    }
    mark.current = null
    // one finger of two lifted: go on moving with the other
    if (pointers.current.size) return startGesture(true)
    const t = tap.current, before = lastTap.current
    tap.current = lastTap.current = null
    if (t?.still && e.timeStamp - t.time < TAP_MS) {
      if (t.fingers === 2) {
        const [a, b] = [...t.from.values()]
        zoomAt(0.5, (a.x + b.x) / 2, (a.y + b.y) / 2, true)
      } else if (t.fingers === 1 && !(e.target as Element).closest(CLICKABLE)) {
        if (before && e.timeStamp - before.time < TAP_MS + 100 && Math.hypot(at.x - before.x, at.y - before.y) < DOUBLE_PX) {
          zoomAt(2, at.x, at.y, true)
          // its click is part of the zooming
          if (drag.current) drag.current.moved = true
        } else lastTap.current = { time: e.timeStamp, ...at }
      }
      return
    }
    const start = trail.current.find((p) => e.timeStamp - p.time < 100), end = trail.current.at(-1)
    trail.current = []
    // a finger that rested before it was lifted lets go of it where it is
    if (!drag.current?.moved || !start || !end || end.time - start.time < 8 || e.timeStamp - end.time > 50) return
    const ms = end.time - start.time
    const vx = (end.x - start.x) / ms, vy = (end.y - start.y) / ms
    if (Math.hypot(vx, vy) > 0.15) startGlide(vx, vy)
  }
  /** The browser took the finger away: neither a tap nor a swing. */
  const onPointerCancel = (e: React.PointerEvent) => {
    tap.current = lastTap.current = null
    endMark()
    if (pointers.current.delete(e.pointerId) && pointers.current.size) startGesture(true)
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
    if (ref.current?.contains(el) && !el.closest(CLICKABLE)) clickGround()
  }
  /** The middle button moves the drawing and does not begin the browser's own scrolling. */
  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1) e.preventDefault()
  }
  /** Forget the fingers that are down (a context menu took over). */
  const cancel = () => {
    pointers.current.clear()
    drag.current = null
    endMark()
    tap.current = lastTap.current = null
  }
  return {
    ref,
    markRef,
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
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClickCapture, onClick, onMouseDown },
  }
}
