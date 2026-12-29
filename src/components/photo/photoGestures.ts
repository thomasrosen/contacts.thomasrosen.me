/*
 * Fingers, mouse and trackpad on an open photo (PhotoViewer.tsx): paging, zooming, moving what is
 * zoomed in, pulling it away, and on a phone up and down between it and what is known about it.
 */

import { personMenuBusy } from '@/components/PersonActions'
import { REST, GLIDE, HERO, type Pose } from './photoMove'
import type { Media } from '@/model/media'
import { startTransition } from 'react'

/** Safari's own events for a pinch on a trackpad; every other browser sends a wheel with Ctrl. */
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number }

type Ref<T> = { readonly current: T }
/** The photo and what can be done with it. The functions only use refs, so those of the first time stay right. */
type Hand = {
  stage: Ref<HTMLElement | null>
  root: Ref<HTMLElement | null>
  scroller: Ref<HTMLElement | null>
  /** as it is right now */
  live: Ref<{ go: (id: string | undefined) => void; close: () => Promise<void>; list: string[]; idx: number; size: { w: number; h: number }; m: Media; compact: boolean; open: boolean; info: boolean; showInfo: (on: boolean) => void }>
  room: Ref<{ w: number; h: number; compact: boolean }>
  pose: Ref<Pose>
  /** phone: 0 the whole photo … 1 what is known about it is up */
  up: Ref<{ at: number; to: number; scrolled: number }>
  lifting: Ref<{ stop: () => void } | null>
  /** when the photo was last dragged */
  dragged: { current: number }
  stop: () => void
  /** writes `pose` and `up` to the elements */
  apply: () => void
  settle: (to: Partial<Pose>, ms?: number) => void
  lift: (to: 0 | 1, speed?: number) => void
  way: () => number
  inside: (p: Zoom) => Zoom
  maxZoom: () => number
  stretch: (s: number) => number
  pinched: (x: number, y: number) => void
  zoomTo: (s: number, x: number, y: number, from?: Zoom) => Zoom
  setZoomed: (on: boolean) => void
  setBare: (on: boolean) => void
  setRising: (on: boolean) => void
}
type Zoom = Pick<Pose, 'x' | 'y' | 's'>

/** Listens until what it gives is called. */
export function photoGestures({ stage, root, scroller, live, room, pose, up, lifting, dragged, stop, apply, settle, lift, way, inside, maxZoom, stretch, pinched, zoomTo, setZoomed, setBare, setRising }: Hand) {
  const el = stage.current!
  const fingers = new Map<number, { x: number; y: number }>()
  let mode: '' | 'page' | 'pull' | 'pan' | 'pinch' | 'lift' = ''
  let from = { x: 0, y: 0, pose: { ...REST }, dist: 1, up: 0 }
  let last = { x: 0, y: 0, t: 0 }, speed = { x: 0, y: 0 }
  const begin = () => {
    const [a, b] = [...fingers.values()]
    from = { x: b ? (a.x + b.x) / 2 : a.x, y: b ? (a.y + b.y) / 2 : a.y, pose: { ...pose.current }, dist: b ? Math.hypot(a.x - b.x, a.y - b.y) : 1, up: up.current.at }
  }
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest('[data-editing],[data-controls],[data-words],a')) return
    // beside the text that was marked
    if (getSelection()?.type === 'Range') getSelection()!.removeAllRanges()
    stop()
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    last = { x: e.clientX, y: e.clientY, t: e.timeStamp }
    speed = { x: 0, y: 0 }
    mode = fingers.size === 2 ? 'pinch' : ''
    // the whole photo is what one zooms
    if (mode && up.current.at) {
      mode = ''
      fingers.clear()
      if (live.current.open) live.current.showInfo(false)
      return
    }
    begin()
  }
  const move = (e: PointerEvent) => {
    if (!fingers.has(e.pointerId)) return
    if (personMenuBusy()) return void fingers.clear()
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const dt = Math.max(1, e.timeStamp - last.t)
    speed = { x: 0.7 * speed.x + (0.3 * (e.clientX - last.x)) / dt, y: 0.7 * speed.y + (0.3 * (e.clientY - last.y)) / dt }
    last = { x: e.clientX, y: e.clientY, t: e.timeStamp }
    const { size, list, idx, compact, open } = live.current
    if (mode === 'pinch' && fingers.size === 2) {
      const [a, b] = [...fingers.values()]
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2
      const s = stretch(from.pose.s * (Math.hypot(a.x - b.x, a.y - b.y) / from.dist))
      const p = zoomTo(s, from.x, from.y, from.pose)
      Object.assign(pose.current, { s: p.s, x: p.x + cx - from.x, y: p.y + cy - from.y, off: 0 })
      return apply()
    }
    const dx = e.clientX - from.x, dy = e.clientY - from.y
    if (!mode) {
      if (Math.hypot(dx, dy) < 7) return
      if (from.pose.s > 1.01) mode = 'pan'
      // with the mouse only what is zoomed in is moved; pages have keys
      else if (e.pointerType === 'mouse' && !compact) return
      else if (Math.abs(dx) > Math.abs(dy)) mode = 'page'
      // up and down is scrolling then (and `pulled` below)
      else if (open) mode = ''
      else if (compact) mode = dy > 0 && !up.current.at ? 'pull' : 'lift'
      else if (dy > 0) mode = 'pull'
      else live.current.showInfo(true)
      if (!mode) return void fingers.clear()
      if (mode === 'lift') {
        lifting.current?.stop()
        from.up = up.current.at
        setBare(false)
        startTransition(() => setRising(true))
      }
      try {
        el.setPointerCapture(e.pointerId)
      } catch {
        /* lifted already */
      }
    }
    if (mode === 'page') {
      const end = (dx > 0 && idx === 0) || (dx < 0 && idx === list.length - 1)
      pose.current.off = from.pose.off + (end ? dx * 0.3 : dx)
    } else if (mode === 'pull') {
      const gone = Math.min(1, Math.max(0, dy) / (size.h * 0.6))
      Object.assign(pose.current, { x: dx, y: dy, s: 1 - gone * 0.4, gone })
    } else if (mode === 'lift') {
      const at = from.up - dy / way()
      up.current.at = Math.min(1, Math.max(0, at))
      // further than up: it scrolls already
      if (scroller.current) scroller.current.scrollTop = Math.max(0, at - 1) * way()
    } else if (mode === 'pan') Object.assign(pose.current, { x: from.pose.x + dx, y: from.pose.y + dy })
    apply()
  }
  const lifted = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return
    const { size, list, idx, go, close } = live.current
    const was = mode
    if (was) dragged.current = e.timeStamp
    if (was === 'lift') letGo(-speed.y / way(), e.timeStamp - last.t)
    else if (was === 'pinch') {
      if (fingers.size) {
        // the other finger goes on moving it; how fast the two were says nothing about that one
        mode = 'pan'
        speed = { x: 0, y: 0 }
        last = { ...[...fingers.values()][0], t: e.timeStamp }
        return begin()
      }
      pinched(last.x, last.y)
    } else if (was === 'page') {
      const { off } = pose.current
      const dir = off < -size.w / 4 || speed.x < -0.4 ? 1 : off > size.w / 4 || speed.x > 0.4 ? -1 : 0
      const next = Math.sign(off) === -dir ? list[idx + dir] : undefined
      if (next) go(next)
      else settle({ off: 0 })
    } else if (was === 'pull') {
      if (pose.current.y > size.h * 0.16 || speed.y > 0.5) void close()
      else settle(REST)
    } else if (was === 'pan') {
      // glides on a little, unless the finger rested or the pinch before went beyond an end
      const glide = e.timeStamp - last.t < 80 ? 160 : 0
      if (pose.current.s < 1.02 || pose.current.s > maxZoom()) pinched(last.x, last.y)
      else settle(inside({ s: pose.current.s, x: pose.current.x + speed.x * glide, y: pose.current.y + speed.y * glide }), 0.5)
    }
    mode = ''
  }

  // ---- phone: up and down between the photo and what is known about it
  /** the finger is gone: on to where it was heading */
  const letGo = (v: number, rested: number) => {
    const fast = rested < 80 ? v : 0, to = up.current.at + fast * GLIDE > 0.5 ? 1 : 0
    const { info, showInfo } = live.current
    lift(to, fast)
    if (info !== !!to) showInfo(!!to)
  }
  /** pulling the page down when it is at its top; anything else in it scrolls by itself */
  let pull: { x: number; y: number; way: number; mode: '' | 'yes' | 'no' } | null = null
  let pulledAt = { y: 0, t: 0, v: 0 }
  const box = scroller.current!
  const pullStart = (e: TouchEvent) => {
    const { open } = live.current, at = e.target as Element
    const own = e.touches.length > 1 || at.closest('[data-editing],[data-controls],[data-row],input[type=range],.maplibregl-map')
    pull = null
    if (!open || own || box.scrollTop > 0) return
    const { clientX: x, clientY: y } = e.touches[0]
    pull = { x, y, way: at.closest('[data-known]') ? room.current.h * (1 - HERO) : way(), mode: '' }
    pulledAt = { y, t: e.timeStamp, v: 0 }
  }
  const pulling = (e: TouchEvent) => {
    if (!pull || pull.mode === 'no') return
    const { clientX: x, clientY: y } = e.touches[0], dy = y - pull.y
    if (!pull.mode) {
      // one that already scrolls cannot be stopped any more
      if (dy <= Math.abs(x - pull.x) || !e.cancelable || e.touches.length > 1 || personMenuBusy()) {
        if (dy || x !== pull.x) pull.mode = 'no'
        return
      }
      pull.mode = 'yes'
      lifting.current?.stop()
      ;(document.activeElement as HTMLElement | null)?.blur()
    }
    e.preventDefault()
    const dt = Math.max(1, e.timeStamp - pulledAt.t)
    pulledAt = { y, t: e.timeStamp, v: 0.7 * pulledAt.v + (0.3 * (y - pulledAt.y)) / dt }
    up.current.at = Math.min(1, Math.max(0, 1 - dy / pull.way))
    apply()
  }
  const pulled = (e: TouchEvent) => {
    if (pull?.mode === 'yes') {
      dragged.current = e.timeStamp
      letGo(-pulledAt.v / pull.way, e.timeStamp - pulledAt.t)
    }
    pull = null
  }
  box.addEventListener('touchstart', pullStart, { passive: true })
  box.addEventListener('touchmove', pulling, { passive: false })
  box.addEventListener('touchend', pulled)
  box.addEventListener('touchcancel', pulled)

  // ---- trackpad: a pinch zooms, two fingers move what is zoomed in, or page
  /** how far the fingers have zoomed, also beyond where the picture follows; 0: no pinch */
  let wants = 0
  let quiet: ReturnType<typeof setTimeout> | undefined
  const pinch = (by: number, x: number, y: number) => {
    if (live.current.open) return live.current.showInfo(false)
    if (!wants) {
      stop()
      pose.current.off = 0
      wants = pose.current.s
    }
    wants = Math.min(maxZoom() * 3, Math.max(0.3, wants * by))
    Object.assign(pose.current, inside(zoomTo(stretch(wants), x, y)))
    setZoomed(pose.current.s > 1.01)
    apply()
  }
  const pinchEnd = (x: number, y: number) => {
    clearTimeout(quiet)
    if (!wants) return
    wants = 0
    // what the trackpad still sends after this does not turn the page
    Object.assign(swipe, { at: performance.now(), done: true })
    pinched(x, y)
  }
  const wheel = (e: WheelEvent) => {
    if ((e.target as Element).closest('[data-row]')) return
    e.preventDefault()
    const { size, list, idx, go } = live.current
    const line = e.deltaMode ? 16 : 1, dx = e.deltaX * line, dy = e.deltaY * line
    const now = e.timeStamp
    if (e.ctrlKey || e.metaKey) {
      // a mouse wheel jumps in large steps, a trackpad glides in small ones
      pinch(Math.exp(-Math.max(-40, Math.min(40, dy)) * 0.012), e.clientX, e.clientY)
      // the wheel has no end: it is over when nothing came for a moment
      clearTimeout(quiet)
      quiet = setTimeout(() => pinchEnd(e.clientX, e.clientY), 160)
      return
    }
    const { compact, open, showInfo } = live.current
    if (compact && !wants && pose.current.s <= 1.01 && Math.abs(dy) > Math.abs(dx)) {
      const goes = now - swipe.at < 160
      swipe.at = now
      // what is left of the swipe that opened or closed it
      if (goes && swipe.done) return
      if (!goes) Object.assign(swipe, { done: false, sum: 0 })
      if (open && (dy > 0 || box.scrollTop > 0)) {
        box.scrollTop += dy
        return
      }
      swipe.sum += dy
      if (open ? swipe.sum > -40 : swipe.sum < 40) return
      swipe.done = true
      return showInfo(!open)
    }
    if (wants || pose.current.s > 1.01) {
      Object.assign(swipe, { at: now, done: true })
      if (wants) return
      stop()
      Object.assign(pose.current, inside({ s: pose.current.s, x: pose.current.x - dx, y: pose.current.y - dy }))
      return apply()
    }
    // one swipe on the trackpad, which keeps on sending for a while, is one page
    const goes = now - swipe.at < 160
    swipe.at = now
    if (goes && swipe.done) return
    if (!goes) Object.assign(swipe, { done: false, sum: 0 })
    swipe.sum += Math.abs(dx) > Math.abs(dy) ? dx : 0
    if (Math.abs(swipe.sum) < Math.min(60, size.w / 6)) return
    swipe.done = true
    go(list[idx + Math.sign(swipe.sum)])
  }
  const swipe = { at: 0, sum: 0, done: false }
  // on a touch screen Safari sends these too, but there the fingers are counted already
  let touching = false, scale = 1
  const touch = (e: TouchEvent) => (touching = e.touches.length > 0)
  const gesture = (e: Event) => {
    e.preventDefault()
    if (touching) return
    const g = e as GestureEvent
    if (g.type === 'gestureend') return pinchEnd(g.clientX, g.clientY)
    if (g.type === 'gesturechange') pinch(g.scale / scale, g.clientX, g.clientY)
    scale = g.scale || 1
  }
  const all = root.current!
  const touches = ['touchstart', 'touchend', 'touchcancel'] as const, gestures = ['gesturestart', 'gesturechange', 'gestureend']
  for (const t of touches) all.addEventListener(t, touch, { passive: true })
  for (const t of gestures) all.addEventListener(t, gesture)
  all.addEventListener('wheel', wheel, { passive: false })
  el.addEventListener('pointerdown', down)
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', lifted)
  el.addEventListener('pointercancel', lifted)
  return () => {
    clearTimeout(quiet)
    box.removeEventListener('touchstart', pullStart)
    box.removeEventListener('touchmove', pulling)
    box.removeEventListener('touchend', pulled)
    box.removeEventListener('touchcancel', pulled)
    for (const t of touches) all.removeEventListener(t, touch)
    for (const t of gestures) all.removeEventListener(t, gesture)
    all.removeEventListener('wheel', wheel)
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', lifted)
    el.removeEventListener('pointercancel', lifted)
  }
}
