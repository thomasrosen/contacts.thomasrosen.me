import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type SyntheticEvent } from 'react'
import { useMenuHome } from './topLayer'

/*
 * What lies between an open menu and everything behind it: a press beside the menu only closes that, and neither opens,
 * scrolls nor moves what one hit. It is not seen. Every menu and small window of ui/menu.tsx, ui/popover.tsx and
 * ui/combobox.tsx has one. Those that only offer something while one types in a text beside them have none.
 */

/** Is a button or finger down? A menu that opens with the press itself must get the rest of it, too. */
let down = false
const waiting = new Set<() => void>()
const onUp = (fn: () => void) => {
  waiting.add(fn)
  return () => void waiting.delete(fn)
}
if (typeof window !== 'undefined') {
  const on = { capture: true, passive: true }, set = (to: boolean) => {
    down = to
    for (const fn of waiting) fn()
  }
  addEventListener('pointerdown', () => set(true), on)
  // the click comes right after it
  for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, () => setTimeout(set, 0, false), on)
}

/** The menu may be gone before the press that closed it is over: then the rest of that hits nothing either. */
function swallowRest() {
  const over = new AbortController(), on = { capture: true, signal: over.signal }
  const swallow = (e: MouseEvent) => {
    // a key that presses a button makes a click without a number
    if (e.type === 'click' && !e.detail) return
    if (e.type === 'click') over.abort()
    if ((e.target as Element).closest?.('[data-curtain]')) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  for (const type of ['mousedown', 'click', 'contextmenu'] as const) addEventListener(type, swallow, on)
  addEventListener('pointerdown', () => over.abort(), on)
}

/** So many are open that the top layer lies over; it is switched off meanwhile (index.css). */
let open = 0
function cover(by: number) {
  open += by
  document.documentElement.toggleAttribute('data-covered', open > 0)
}

const stop = (e: SyntheticEvent) => e.stopPropagation()
/** What lies around the menu in React is not meant, either. Lifting is left alone: Base UI waits for it at the document. */
const own = { onMouseDown: stop, onClick: stop, onDoubleClick: stop, onTouchStart: stop, onWheel: stop }

/** `hole`: what of the page still belongs to the menu, as the field one types in. */
export function Curtain({ open, hole, style, ref, ...props }: ComponentProps<'div'> & { open: boolean; hole?: string }) {
  const el = useRef<HTMLDivElement>(null), onTop = !!useMenuHome()
  // the press that opened it is still going on
  const pressed = useSyncExternalStore(onUp, () => down), [ready, setReady] = useState(!pressed)
  if (!ready && !pressed) setReady(true)
  // while the menu only fades, the page is there again: as soon as the press that closed it is over, and for every later one
  const [gone, setGone] = useState(false)
  if (gone ? open : !open && !pressed) setGone(!gone)
  useLayoutEffect(() => {
    if (!open || onTop) return
    cover(1)
    return () => cover(-1)
  }, [open, onTop])
  // the field moves with the keyboard, and grows
  useLayoutEffect(() => {
    if (!hole) return
    let frame = 0, last = ''
    const cut = () => {
      const r = document.querySelector(hole)?.getBoundingClientRect()
      const path = r ? `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${r.left}px ${r.top}px, ${r.right}px ${r.top}px, ${r.right}px ${r.bottom}px, ${r.left}px ${r.bottom}px, ${r.left}px ${r.top}px)` : ''
      if (el.current && path !== last) el.current.style.clipPath = last = path
      frame = requestAnimationFrame(cut)
    }
    cut()
    return () => cancelAnimationFrame(frame)
  }, [hole])
  return (
    <div
      {...props}
      {...own}
      ref={(x) => {
        el.current = x
        if (typeof ref === 'function') ref(x)
        else if (ref) ref.current = x
      }}
      // base-ui-inert: else Base UI takes it for something that does not belong to the page
      data-base-ui-inert=""
      data-curtain
      className="fixed inset-0 z-50 touch-none"
      style={{ ...style, pointerEvents: ready && !gone ? 'auto' : 'none' }}
      onPointerDown={(e) => {
        e.stopPropagation()
        swallowRest()
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        // a small window closes only with a click
        e.currentTarget.click()
      }}
    />
  )
}
