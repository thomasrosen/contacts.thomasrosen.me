import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { tr } from '@/i18n'
import { letterAt, marksIn } from '@/lib/letterIndex'
import { cn } from '@/lib/utils'

/** So long a finger rests on a letter until it counts, in ms. */
const HOLD = 90

/**
 * The letters of a long list at its right edge, like the section index of iOS: a tap jumps there, and
 * pulling along it goes through the list, also when the finger leaves it sideways. Fills the height it
 * is given and stands in its middle; where there is no room for all, dots stand for some of them.
 * `onPick` is called once for each new letter, `onHeld` when a finger or the pointer comes and goes.
 */
export function LetterIndex({ letters, active, onPick, onHeld, className }: { letters: string[]; /** the number of the letter one is at */ active: number; onPick: (i: number) => void; onHeld?: (held: boolean) => void; className?: string }) {
  const room = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const last = useRef(-1)
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    const el = room.current!
    const read = () => setHeight(el.clientHeight)
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const marks = marksIn(letters.length, height)

  const pick = (e: React.PointerEvent) => {
    const box = bar.current!.getBoundingClientRect()
    const i = letterAt((e.clientY - box.top) / box.height, marks.length, letters.length)
    if (i === last.current) return
    // a tick for each letter on the way, where the browser can
    if (last.current >= 0 && e.pointerType === 'touch') navigator.vibrate?.(5)
    last.current = i
    onPick(i)
  }
  /** A finger that comes in from the edge wants to go on (edgeSwipe.ts): a moment passes until it means a letter. */
  const soon = useRef<{ at: React.PointerEvent; timer: ReturnType<typeof setTimeout> } | null>(null)
  useEffect(() => () => clearTimeout(soon.current?.timer), [])
  const held = () => {
    const { at, timer } = soon.current ?? {}
    clearTimeout(timer)
    soon.current = null
    if (!at) return
    bar.current!.dataset.held = ''
    onHeld?.(true)
    pick(at)
  }
  const release = () => {
    clearTimeout(soon.current?.timer)
    soon.current = null
    delete bar.current?.dataset.held
    if (last.current < 0) return
    last.current = -1
    onHeld?.(false)
  }
  const step = (e: React.KeyboardEvent) => {
    const to = { ArrowUp: active - 1, ArrowLeft: active - 1, ArrowDown: active + 1, ArrowRight: active + 1, Home: 0, End: letters.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    onPick(Math.min(letters.length - 1, Math.max(0, to)))
  }

  return (
    <div ref={room} className={cn('pointer-events-none flex w-7 flex-col justify-center', className)}>
      {marks.length > 0 && (
        <div
          ref={bar}
          role="slider"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={tr('list.letters')}
          aria-valuemin={1}
          aria-valuemax={letters.length}
          aria-valuenow={Math.max(0, active) + 1}
          aria-valuetext={letters[Math.max(0, active)]}
          className="pointer-events-auto flex touch-none flex-col items-end rounded-full pr-1 text-3xs leading-none font-semibold text-muted-foreground outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring/50"
          onKeyDown={step}
          onPointerDown={(e) => {
            if (e.button) return
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            soon.current = { at: e, timer: setTimeout(held, e.pointerType === 'touch' ? HOLD : 0) }
            if (e.pointerType !== 'touch') held()
          }}
          onPointerMove={(e) => {
            held()
            if (last.current >= 0) pick(e)
          }}
          onPointerUp={() => {
            held()
            release()
          }}
          onPointerCancel={release}
          onLostPointerCapture={release}
        >
          {marks.map((m, i) => (
            <span key={i} aria-hidden className={cn('flex h-3.5 w-4 items-center justify-center', m === active && 'text-foreground')}>
              {m === undefined ? <span className="size-1 rounded-full bg-current opacity-60" /> : letters[m]}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
