import { Glass } from '@/components/glass/Glass'
import { animate, useMotionValue } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'

export type SegmentedOption<T extends string> = { value: T; label: ReactNode; title?: string; /** looks of the field and of the words on it */ thumb?: string; on?: string }

type Box = { left: number; top: number; width: number; height: number }

/** Settles a little past its goal and comes back. */
const elastic = { type: 'spring', stiffness: 420, damping: 29, mass: 0.9 } as const
const still = { duration: 0 } as const
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** So far a finger may slip and it still is a tap, in px. */
const SLIP = 3
/** So much smaller is the field while it is held. */
const HELD = 0.94

const middle = (b: Box) => b.left + b.width / 2
const nearest = (boxes: Box[], x: number, top: number) =>
  boxes.reduce((best, b, i) => (b.top === top && (boxes[best].top !== top || Math.abs(middle(b) - x) < Math.abs(middle(boxes[best]) - x)) ? i : best), 0)

/** Where the field is with its middle pulled to x: between two it has a width in between, past the ends it is squeezed like rubber. */
function fieldAt(boxes: Box[], x: number, top: number) {
  const inRow = boxes.filter((b) => b.top === top), row = inRow.length ? inRow : boxes.slice(0, 1)
  const first = row[0], last = row[row.length - 1]
  const at = Math.min(middle(last), Math.max(middle(first), x)), over = x - at
  const next = Math.max(1, row.findIndex((b) => middle(b) >= at))
  const a = row[next - 1], b = row[next] ?? a
  const t = a === b ? 0 : (at - middle(a)) / (middle(b) - middle(a))
  const width = a.width + (b.width - a.width) * t
  const most = width * 0.35
  const squeezed = most * (1 - 1 / ((Math.abs(over) * 0.55) / most + 1))
  return { left: at - width / 2 + (over > 0 ? squeezed : 0), width: width - squeezed, flat: 1 - (squeezed / width) * 0.35 }
}

/**
 * One of a few, side by side, as on iOS: tap one, or take hold of the field and pull it to another.
 * Only letting go chooses. The field shrinks while it is held and gives like rubber at the ends.
 * `fit`: as wide as its words; `wrap`: more rows when there is no room; `clearable`: tapping the
 * chosen one takes it back (`onChange('')`).
 */
export function Segmented<T extends string>({ value, options, onChange, label, className, itemClass, glass, thumb = glass ? 'bg-white/20' : 'bg-background shadow-xs dark:bg-white/15', fit, wrap, clearable }: { value: T; options: SegmentedOption<T>[]; onChange: (value: T) => void; label: string; className?: string; itemClass?: string; /** it floats above a view */ glass?: boolean; thumb?: string; fit?: boolean; wrap?: boolean; clearable?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLSpanElement>(null)
  const boxes = useRef<Box[]>([])
  const top = useRef(0)
  const shown = useRef(-1)
  const held = useRef<AbortController | null>(null)
  const pulled = useRef(false)
  const x = useMotionValue(0), y = useMotionValue(0), size = useMotionValue(1)
  /** the one the finger is over, before letting go; `pull`: the field is there too */
  const [over, setOver] = useState<{ i: number; pull: boolean } | null>(null)
  const index = options.findIndex((o) => o.value === value)
  const hot = over?.pull ? over.i : index
  const key = options.map((o) => o.value).join('\n')

  const go = (i: number, jump?: boolean) => {
    const b = boxes.current[i]
    if (!b) return
    top.current = b.top
    if (jump || calm()) {
      x.jump(middle(b))
      y.jump(b.top)
    } else {
      animate(x, middle(b), elastic)
      animate(y, b.top, elastic)
    }
  }

  // the field is drawn past React, on every frame
  useLayoutEffect(() => {
    const track = box.current!
    const draw = () => {
      const el = field.current, all = boxes.current
      if (!el || !all.length) return
      const f = fieldAt(all, x.get(), top.current), s = size.get()
      el.style.width = `${f.width}px`
      el.style.height = `${all[0].height}px`
      el.style.transform = `translate(${f.left}px, ${y.get()}px) scale(${s}, ${s * f.flat})`
    }
    const measure = () => {
      const now = [...track.querySelectorAll<HTMLElement>('[data-segment]')].map((el) => ({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight }))
      if (JSON.stringify(now) === JSON.stringify(boxes.current)) return
      boxes.current = now
      if (!pulled.current || held.current?.signal.aborted) go(shown.current < 0 ? index : shown.current, true)
      draw()
    }
    const offs = [x, y, size].map((v) => v.on('change', draw))
    const watch = new ResizeObserver(measure)
    watch.observe(track)
    for (const el of track.querySelectorAll('[data-segment]')) watch.observe(el)
    measure()
    return () => {
      watch.disconnect()
      offs.forEach((off) => off())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // to the chosen one; also back to it when letting go changed nothing
  useLayoutEffect(() => {
    if (over) return
    go(index, shown.current < 0)
    shown.current = index
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, over, key])

  useEffect(() => () => held.current?.abort(), [])

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return
    held.current?.abort()
    const press = (held.current = new AbortController())
    const el = e.currentTarget, id = e.pointerId, from = { x: e.clientX, y: e.clientY }
    pulled.current = false
    let moved = false
    /** the one under the finger; -1 beside all of them */
    const under = (p: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect(), px = p.clientX - r.left, py = p.clientY - r.top
      return boxes.current.findIndex((b) => px >= b.left && px <= b.left + b.width && py >= b.top - 24 && py <= b.top + b.height + 24)
    }
    const start = under(e), grabs = start >= 0 && start === index
    if (grabs) animate(size, HELD, calm() ? still : elastic)
    else if (start >= 0) setOver({ i: start, pull: false })
    let offset = 0

    const move = (p: PointerEvent) => {
      if (p.pointerId !== id) return
      if (!moved) {
        if (Math.hypot(p.clientX - from.x, p.clientY - from.y) <= SLIP) return
        moved = true
        // the click that may follow is none
        pulled.current = true
        el.setPointerCapture?.(id)
        x.stop()
        offset = x.get() - from.x
      }
      if (!grabs) return setOver((o) => (o?.i === under(p) ? o : { i: under(p), pull: false }))
      x.set(p.clientX + offset)
      const i = nearest(boxes.current, x.get(), top.current)
      setOver((o) => (o?.pull && o.i === i ? o : { i, pull: true }))
    }
    const end = (p: PointerEvent, choose: boolean) => {
      if (p.pointerId !== id) return
      press.abort()
      animate(size, 1, calm() ? still : elastic)
      setOver(null)
      setTimeout(() => held.current === press && (pulled.current = false), 50)
      if (!choose || !moved) return
      const i = grabs ? nearest(boxes.current, x.get(), top.current) : under(p)
      if (i >= 0 && i !== index) onChange(options[i].value)
    }
    // on their way down: what the switch stands in may keep them from getting further (ViewOptions)
    addEventListener('pointermove', move, { signal: press.signal, capture: true })
    addEventListener('pointerup', (p) => end(p, true), { signal: press.signal, capture: true })
    addEventListener('pointercancel', (p) => end(p, false), { signal: press.signal, capture: true })
  }

  return (
    <ToggleGroup
      ref={box}
      data-slot="segmented"
      // in a sheet or a page that is swiped, the finger moves the field only
      data-base-ui-swipe-ignore=""
      aria-label={label}
      spacing={0}
      value={index < 0 ? [] : [String(index)]}
      onValueChange={([i]) => {
        if (i !== undefined) onChange(options[Number(i)].value)
        else if (clearable) onChange('' as T)
      }}
      onPointerDown={down}
      onClickCapture={(e) => {
        // a click from the keyboard has no pointer and always counts
        if (!pulled.current || e.detail === 0) return
        pulled.current = false
        e.preventDefault()
        e.stopPropagation()
      }}
      onDragStart={(e) => e.preventDefault()}
      className={cn('relative h-9 max-w-full touch-pan-y rounded-full bg-muted p-0.5 text-sm select-none [-webkit-touch-callout:none]', fit ? 'w-fit' : 'w-full', wrap && 'h-auto flex-wrap justify-center rounded-[1.125rem]', glass && 'glass-float isolate', className)}
    >
      {glass && <Glass />}
      <span ref={field} aria-hidden className={cn('pointer-events-none absolute top-0 left-0 rounded-full transition-[background-color,opacity] duration-200', options[hot]?.thumb ?? thumb, hot < 0 && 'opacity-0')} />
      {options.map((o, i) => (
        <ToggleGroupItem
          key={o.value}
          value={String(i)}
          data-segment=""
          title={o.title}
          className={cn('relative min-w-0 rounded-full! text-[length:inherit] hover:bg-transparent aria-pressed:bg-transparent', wrap ? 'h-8' : 'h-full', fit ? 'shrink px-3!' : 'flex-1 px-1!', itemClass)}
        >
          <span className={cn('relative flex min-w-0 items-center gap-1.5 transition duration-200', i === hot ? o.on : 'text-muted-foreground', over && !over.pull && over.i === i && 'scale-95 opacity-50')}>
            {typeof o.label === 'string' ? <span className="truncate">{o.label}</span> : o.label}
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
