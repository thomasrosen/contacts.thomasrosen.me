import { tr } from '@/i18n'
import type { Session } from 'splat.js'
import { useEffect, useRef } from 'react'
import { Orbit } from './orbit'

/** Most pixels the scene is drawn with, as the session was made for (maxViewW, maxViewH). */
const MOST = { w: 2560, h: 1600 }

/** The scene, to turn (drag), move (two fingers, right button or Shift) and zoom (wheel, pinch). */
export function Viewer({ session, photo }: { session: Session; photo?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const orbit = useRef<Orbit>(null)
  const draw = useRef(() => {})

  useEffect(() => {
    const el = canvas.current, { recon } = session
    if (!el || !recon) return
    const turning = new Orbit(recon)
    orbit.current = turning
    const middle = recon.cams[recon.cams.length >> 1]
    turning.toPhoto(middle, session.frames[middle.imgIdx])

    draw.current = () => {
      const { width, height } = el.getBoundingClientRect()
      if (!width || !height) return
      const scale = Math.min(devicePixelRatio, MOST.w / width, MOST.h / height), w = Math.floor(width * scale), h = Math.floor(height * scale)
      if (el.width !== w) el.width = w
      if (el.height !== h) el.height = h
      session.view.setCamera(turning.view(w, h))
    }
    draw.current()
    session.view.attach(el)
    const resize = new ResizeObserver(() => draw.current())
    resize.observe(el)

    const ac = new AbortController(), on = { signal: ac.signal, passive: false }
    const fingers = new Map<number, { x: number; y: number }>()
    const spread = () => {
      const [a, b] = [...fingers.values()]
      return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
    }
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId)
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      // the graphics card does one thing at a time: turning is smooth when training waits
      session.hold(true)
    }, on)
    el.addEventListener('pointermove', (e) => {
      const last = fingers.get(e.pointerId)
      if (!last) return
      const dx = e.clientX - last.x, dy = e.clientY - last.y, before = spread()
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (fingers.size > 1) {
        if (before) turning.zoom(before / (spread() || before))
        turning.pan(dx / 2 / el.clientHeight, dy / 2 / el.clientHeight)
      } else if (e.shiftKey || e.buttons & 2) turning.pan(dx / el.clientHeight, dy / el.clientHeight)
      else turning.turn(dx, dy)
      draw.current()
    }, on)
    const release = (e: PointerEvent) => {
      fingers.delete(e.pointerId)
      if (!fingers.size) session.hold(false)
    }
    el.addEventListener('pointerup', release, on)
    el.addEventListener('pointercancel', release, on)
    el.addEventListener('contextmenu', (e) => e.preventDefault(), on)
    el.addEventListener('wheel', (e) => {
      e.preventDefault()
      turning.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004))
      draw.current()
    }, on)
    return () => {
      ac.abort()
      resize.disconnect()
      session.hold(false)
    }
  }, [session])

  useEffect(() => {
    const camera = photo && session.recon?.cams.find((c) => session.frames[c.imgIdx].name === photo)
    if (!camera) return
    orbit.current?.toPhoto(camera, session.frames[camera.imgIdx])
    draw.current()
  }, [session, photo])

  return <canvas ref={canvas} aria-label={tr('scene.scene')} className="absolute inset-0 size-full cursor-grab touch-none active:cursor-grabbing" />
}
