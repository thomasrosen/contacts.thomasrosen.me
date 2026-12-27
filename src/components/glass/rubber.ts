import { animate, motionValue, useReducedMotion, type MotionValue } from 'motion/react'
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'

/** Comes along quickly, and swings a little when let go. */
const FOLLOW = { type: 'spring', stiffness: 700, damping: 38 } as const
const BACK = { type: 'spring', stiffness: 380, damping: 15, mass: 0.8 } as const
/** So far it comes along at most, in px, however far one pulls. */
const MOST = 24
/** So much longer it gets at most in the direction it is pulled, and thinner across. */
const LONGER = 0.3, THINNER = 0.16
/** Let go this far outside, in px, nothing is chosen (as on iOS). */
const OUTSIDE = 40

/**
 * Behaves like a drop of rubber: grows a little while it is held, comes along a bit when it is pulled,
 * gets longer that way and swings back. Written straight to the element, React draws nothing meanwhile.
 * --held (0 to 1), --touch-x and --touch-y tell the glass where the finger is.
 */
export function useRubber(ref: RefObject<HTMLElement | null>, still = false) {
  const calm = !!useReducedMotion() || still
  const [move] = useState<Record<'x' | 'y' | 'held', MotionValue<number>>>(() => ({ x: motionValue(0), y: motionValue(0), held: motionValue(0) }))
  const from = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const draw = () => {
      const el = ref.current
      if (!el) return
      const x = move.x.get(), y = move.y.get(), held = move.held.get()
      const w = el.offsetWidth, h = el.offsetHeight, way = Math.hypot(x, y)
      el.style.setProperty('--held', String(Math.min(1, Math.max(0, held))))
      if (way < 0.05 && Math.abs(held) < 0.002) {
        el.style.transform = ''
        return
      }
      // small ones grow more; a long bar gets longer by as many px as it gets thicker, not by its length
      const grow = 1 + held * Math.min(0.13, 6 / Math.sqrt(w * h)), pull = way / MOST
      const ux = way ? x / way : 0, uy = way ? y / way : 0, slim = Math.min(1, h / w), flat = Math.min(1, w / h)
      const a = grow * (1 + pull * (LONGER * ux * ux * slim - THINNER * uy * uy * slim))
      const d = grow * (1 + pull * (LONGER * uy * uy * flat - THINNER * ux * ux * flat))
      const b = grow * pull * (LONGER + THINNER) * ux * uy * slim * flat
      el.style.transform = `matrix(${a},${b},${b},${d},${x},${y})`
    }
    const off = Object.values(move).map((v) => v.on('change', draw))
    return () => off.forEach((f) => f())
  }, [ref, move])

  const letGo = () => {
    if (!from.current) return
    from.current = null
    for (const v of Object.values(move)) animate(v, 0, BACK)
  }
  if (calm) return {}
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button || !e.isPrimary) return
      from.current = { x: e.clientX, y: e.clientY }
      const el = e.currentTarget, box = el.getBoundingClientRect()
      el.style.setProperty('--touch-x', `${e.clientX - box.left}px`)
      el.style.setProperty('--touch-y', `${e.clientY - box.top}px`)
      animate(move.held, 1, FOLLOW)
      // it follows outside of itself too, and a pull that ends far away is no tap
      const target = e.target as Element, id = e.pointerId
      const moved = (m: globalThis.PointerEvent) => {
        if (m.pointerId !== id || !from.current) return
        const dx = m.clientX - from.current.x, dy = m.clientY - from.current.y, far = Math.hypot(dx, dy)
        const soft = far ? (MOST * (1 - 1 / ((far * 0.35) / MOST + 1))) / far : 0
        animate(move.x, dx * soft, FOLLOW)
        animate(move.y, dy * soft, FOLLOW)
        el.style.setProperty('--touch-x', `${m.clientX - box.left}px`)
        el.style.setProperty('--touch-y', `${m.clientY - box.top}px`)
      }
      const done = (m: globalThis.PointerEvent) => {
        if (m.pointerId !== id) return
        over.abort()
        letGo()
        const pulled = from0 && Math.hypot(m.clientX - from0.x, m.clientY - from0.y) > 6
        const near = m.clientX > box.left - OUTSIDE && m.clientX < box.right + OUTSIDE && m.clientY > box.top - OUTSIDE && m.clientY < box.bottom + OUTSIDE
        // it slipped off the button that was pulled: the browser sees no tap there, iOS does
        const hit = document.elementFromPoint(m.clientX, m.clientY)
        const button = target.closest('button, a, [role=button]')
        if (m.type === 'pointerup' && pulled && near && button instanceof HTMLElement && el.contains(button) && !button.contains(hit)) button.click()
      }
      const from0 = from.current, over = new AbortController()
      addEventListener('pointermove', moved, { signal: over.signal })
      addEventListener('pointerup', done, { signal: over.signal })
      addEventListener('pointercancel', done, { signal: over.signal })
    },
  }
}
