import { animate, motionValue, type MotionValue } from 'motion/react'
import type { PointerEvent } from 'react'

/** Comes along quickly, and swings a little when let go. */
const FOLLOW = { type: 'spring', stiffness: 700, damping: 38 } as const
const BACK = { type: 'spring', stiffness: 380, damping: 15, mass: 0.8 } as const
/** So far it comes along at most, in px, however far one pulls. */
const MOST = 12
/** So much longer it gets at most in the direction it is pulled, and thinner across (measured on iOS). */
const LONGER = 0.22, THINNER = 0.1
/** Let go this far outside, in px, nothing is chosen (as on iOS). */
const OUTSIDE = 40

/** Presses that something has answered: a button on a bar of glass gives alone, not the bar too. */
const taken = new WeakSet<Event>()

type Move = Record<'x' | 'y' | 'held', MotionValue<number>>
/** What was touched once keeps its springs. */
const moves = new WeakMap<HTMLElement, Move>()

function moveOf(el: HTMLElement): Move {
  const known = moves.get(el)
  if (known) return known
  const move: Move = { x: motionValue(0), y: motionValue(0), held: motionValue(0) }
  const draw = () => {
    const x = move.x.get(), y = move.y.get(), held = move.held.get()
    const w = el.offsetWidth, h = el.offsetHeight, way = Math.hypot(x, y)
    el.style.setProperty('--held', String(Math.min(1, Math.max(0, held))))
    if (!w || !h || (way < 0.05 && Math.abs(held) < 0.002)) {
      el.style.transform = ''
      return
    }
    // small ones grow more; a long bar gets longer by as many px as it gets thicker, not by its length
    const grow = 1 + held * Math.min(0.13, 6 / Math.sqrt(w * h))
    // upright and level on their own, so it only gets wider or higher and never slants
    const px = Math.abs(x) / MOST, py = Math.abs(y) / MOST
    const wide = grow * (1 + LONGER * px * Math.min(1, h / w) - THINNER * py)
    const high = grow * (1 + LONGER * py * Math.min(1, w / h) - THINNER * px)
    el.style.transform = `translate(${x}px,${y}px) scale(${wide},${high})`
  }
  for (const v of Object.values(move)) v.on('change', draw)
  moves.set(el, move)
  return move
}

/**
 * For `onPointerDown`: the element behaves like a drop of rubber. It grows a little while it is held,
 * comes along a bit when it is pulled, gets longer that way and swings back. Written straight to the
 * element (its `transform`), React draws nothing meanwhile. --held (0 to 1), --touch-x and --touch-y tell
 * the glass where the finger is.
 */
export function squeeze(e: PointerEvent<HTMLElement>) {
  if (e.button || !e.isPrimary || taken.has(e.nativeEvent)) return
  taken.add(e.nativeEvent)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const el = e.currentTarget, move = moveOf(el), box = el.getBoundingClientRect()
  const from = { x: e.clientX, y: e.clientY }, target = e.target as Element, id = e.pointerId, over = new AbortController()
  const touch = (p: { clientX: number; clientY: number }) => {
    el.style.setProperty('--touch-x', `${p.clientX - box.left}px`)
    el.style.setProperty('--touch-y', `${p.clientY - box.top}px`)
  }
  touch(e)
  animate(move.held, 1, FOLLOW)
  // it follows outside of itself too, and a pull that ends far away is no tap
  const moved = (m: globalThis.PointerEvent) => {
    if (m.pointerId !== id) return
    const dx = m.clientX - from.x, dy = m.clientY - from.y, far = Math.hypot(dx, dy)
    const soft = far ? (MOST * (1 - 1 / ((far * 0.2) / MOST + 1))) / far : 0
    animate(move.x, dx * soft, FOLLOW)
    animate(move.y, dy * soft, FOLLOW)
    touch(m)
  }
  const done = (m: globalThis.PointerEvent) => {
    if (m.pointerId !== id) return
    over.abort()
    for (const v of Object.values(move)) animate(v, 0, BACK)
    const pulled = Math.hypot(m.clientX - from.x, m.clientY - from.y) > 6
    const near = m.clientX > box.left - OUTSIDE && m.clientX < box.right + OUTSIDE && m.clientY > box.top - OUTSIDE && m.clientY < box.bottom + OUTSIDE
    // it slipped off the button that was pulled: the browser sees no tap there, iOS does
    const hit = document.elementFromPoint(m.clientX, m.clientY)
    const button = target.closest('button, a, [role=button]')
    if (m.type === 'pointerup' && pulled && near && button instanceof HTMLElement && el.contains(button) && !button.contains(hit)) button.click()
  }
  addEventListener('pointermove', moved, { signal: over.signal })
  addEventListener('pointerup', done, { signal: over.signal })
  addEventListener('pointercancel', done, { signal: over.signal })
}
