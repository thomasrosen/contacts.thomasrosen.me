import { GlassGroup } from '@/components/glass/GlassButton'
import type { EditorView } from '@codemirror/view'
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'

/*
 * What can be done right now with the text one writes in: a row at the bottom, as in Apple's
 * Notes. With a screen keyboard it stands right above that.
 *
 * iOS neither resizes the page for its keyboard nor moves fixed boxes: only `visualViewport` says
 * what is left of the screen, and it may have been pushed down (`offsetTop`). So the bar is put
 * there by hand, from the top, because the height of the window is wrong at times after the
 * keyboard was open (iOS 26). While the keyboard slides, it says so late: hence some looks more.
 */

/** Less than this is not a keyboard, but the bar of Safari or the row over a real keyboard. */
const KEYBOARD = 150
const GAP = 8

/** The part of the screen that is to be seen; `keys`: a screen keyboard covers the rest. */
export function seen() {
  const vv = window.visualViewport, all = document.documentElement.clientHeight
  return vv ? { top: vv.offsetTop, bottom: vv.offsetTop + vv.height, keys: all - vv.height > KEYBOARD } : { top: 0, bottom: all, keys: false }
}

/** iOS pushes the page up for its keyboard: moves what stands at the top back into view. */
export function useSeenTop(on: boolean) {
  const [top, setTop] = useState(0)
  useLayoutEffect(() => {
    const vv = window.visualViewport
    if (!on || !vv) return
    const moved = () => setTop(vv.offsetTop)
    moved()
    vv.addEventListener('resize', moved)
    vv.addEventListener('scroll', moved)
    return () => {
      vv.removeEventListener('resize', moved)
      vv.removeEventListener('scroll', moved)
    }
  }, [on])
  return on && top ? { transform: `translateY(${top}px)` } : undefined
}

export function EditorBar({ view, over, children }: { view: RefObject<EditorView | null>; /** as wide as this at most, and in its middle */ over: RefObject<HTMLElement | null>; children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null), room = useRef<HTMLDivElement>(null)
  const [keys, setKeys] = useState(false)
  const place = useCallback(() => {
    const el = bar.current, box = over.current?.getBoundingClientRect()
    if (!el || !box) return
    const s = seen(), edge = parseFloat(getComputedStyle(el).scrollMarginBottom) || 12
    el.style.maxWidth = `${box.width}px`
    el.style.transform = `translate(${box.left + (box.width - el.offsetWidth) / 2}px, ${s.bottom - el.offsetHeight - (s.keys ? GAP : edge)}px)`
    setKeys(s.keys)
  }, [over])
  /** What is written stays above the bar. */
  const follow = useCallback(() => {
    const v = view.current, el = bar.current, s = seen()
    if (!v || !el || !s.keys) return
    const at = v.coordsAtPos(v.state.selection.main.head), under = at && at.bottom + 12 - (s.bottom - el.offsetHeight - GAP)
    if (!under || under <= 0) return
    for (let p = v.dom.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return void p.scrollBy({ top: under })
  }, [view])
  useLayoutEffect(() => {
    place()
    requestAnimationFrame(follow)
  })
  useLayoutEffect(() => {
    const vv = window.visualViewport
    const moved = () => (place(), follow())
    const timers = [50, 150, 300, 500, 800].map((ms) => setTimeout(moved, ms))
    const ro = new ResizeObserver(place)
    if (over.current) ro.observe(over.current)
    vv?.addEventListener('resize', moved)
    vv?.addEventListener('scroll', place)
    window.addEventListener('resize', place)
    return () => {
      timers.forEach(clearTimeout)
      ro.disconnect()
      vv?.removeEventListener('resize', moved)
      vv?.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
    }
  }, [place, follow, over])
  return (
    <>
      {/* so that the last line can be scrolled up over keyboard and bar */}
      {keys && <div ref={room} aria-hidden className="h-[60vh]" />}
      {createPortal(
        <GlassGroup
          still
          ref={bar}
          role="toolbar"
          aria-label={tr('textEditor.format')}
          // the text keeps its cursor and the keyboard stays
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          className="fixed top-0 left-0 z-60 h-13 scroll-mb-(--edge-b) items-stretch px-1.5"
        >
          {children}
        </GlassGroup>,
        document.body,
      )}
    </>
  )
}

/** One of them: as wide as there is room, so that all can always be seen. */
export const BarButton = ({ label, on, className, onClick, children }: { label: string; on?: boolean; className?: string; onClick: () => void; children: ReactNode }) => (
  <button title={label} aria-label={label} aria-pressed={on} className={cn('group/bar flex w-12 min-w-0 shrink items-center justify-center [&_svg]:size-6.5', className)} onClick={onClick}>
    <span className={cn('flex h-10 w-full max-w-11 items-center justify-center rounded-full transition-colors group-hover/bar:bg-foreground/8', on && 'bg-foreground/14 group-hover/bar:bg-foreground/14')}>{children}</span>
  </button>
)
