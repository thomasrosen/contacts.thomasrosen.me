import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual'
import { ChevronDown } from '@/components/icons'
import { animate } from 'motion/react'
import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { cn } from '@/lib/utils'
import { AllDayLane, LANE, useBars } from './all-day-lane'
import { useCalendar } from './calendar-context'
import { DayColumn, hours, hourVar, type GripMode } from './day-column'
import { DayHeading } from './day-heading'
import { EventBlock } from './event-block'
import { HourAxis } from './hour-axis'
import { useI18n } from './lib/i18n'
import { DAY, dayOf, HOUR, minuteOfDay, weekdayOf, weekStart } from './lib/time'
import type { Occurrence } from './lib/types'
import { useGlideTo } from './lib/use-glide-to'
import { useDrag, useStill } from './lib/use-drag'
import { HELD, useHold } from './lib/use-hold'
import { useEdgeScroll } from './lib/use-edge-scroll'
import { useInSight } from './lib/use-in-sight'
import { usePinch } from './lib/use-pinch'
import { turns } from './lib/use-swipe'
import { useSize } from './lib/use-size'
import { calColor } from './lib/color'
import { NowLine } from './now-line'

/** Days that can be reached to both sides. */
const REACH = 3660
const AXIS = 52
/** Minutes in which events are moved, and in which new ones are drawn. */
const SNAP = 5, DRAW = 15
const FOLDED = 3
/** Height of an hour while nothing was zoomed, and the most it can become. */
const HOUR_HEIGHT = 52, LARGEST = 320

export type TimeGridHandle = { goTo: (day: number, smooth?: boolean) => void; zoom: (factor: number) => void }

/** An event that is being carried and the time it would get. */
type Carry = { o: Occurrence; mode: GripMode; start: number; end: number; /** The day under the pointer at first, and the rows of all-day events above it. */ from: number; rows: number }
/**
 * Where the pointer and the event were when it was picked up, with the height of an hour, the upper end of
 * the day (`top`) and how far it was scrolled (`left`), and where the pointer is now.
 */
type Hold = { x: number; y: number; toX: number; toY: number; hour: number; top: number; left: number; box: DOMRect }

/**
 * Days side by side with their hours. Scrolls through the days without an end and settles on whole
 * days (with seven: on whole weeks). `day` is where it starts; later `ref.goTo` moves it.
 * Events are carried to another time or day; the open one is made longer or shorter at its two dots.
 * Zooming makes the hours taller, so more can be read, or shows the whole day at once. All of this also
 * works while an event is carried: at the sides, or with the swipe of a second finger, other days come.
 */
export function TimeGrid({ className, ...props }: TimeGridProps & { className?: string }) {
  const frame = useRef<HTMLDivElement>(null)
  const { width } = useSize(frame)
  // the days are placed by their width, so they come once it is known (still before the first paint)
  return (
    <div ref={frame} data-slot="time-grid" className={cn('h-full min-w-0', className)}>
      {width > 0 && <Grid width={Math.max(40, (width - AXIS) / props.days)} {...props} />}
    </div>
  )
}

export type TimeGridProps = { days: number; day: number; onDay?: (day: number) => void; headings?: boolean; /** Where zooming starts; `onHourHeight` tells what it became. */ hourHeight?: number; onHourHeight?: (px: number) => void; bottom?: number; ref?: Ref<TimeGridHandle> }

function Grid({ width, days, day, onDay, headings = true, hourHeight: initial = HOUR_HEIGHT, onHourHeight, bottom = 0, ref }: TimeGridProps & { width: number }) {
  const { index, now, selected, open, move, movable, create, createDay, openDay } = useCalendar()
  const { t } = useI18n()
  const scroller = useRef<HTMLDivElement>(null), header = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null)
  useStill(scroller)
  const week = days === 7
  const [base] = useState(() => weekStart(dayOf(now) - REACH))
  /** The day at the left edge. */
  const [first, setFirst] = useState(day)
  const settled = useRef(day)

  const reported = useRef(day)
  const report = () => {
    if (reported.current === settled.current) return
    reported.current = settled.current
    onDay?.(settled.current)
  }
  const { to: glideTo, gliding } = useGlideTo(scroller, report)

  const [carry, setCarry] = useState<Carry | null>(null)
  // a carried event stays where it came from in the document: with its element the finger would get lost
  const origin = carry ? carry.from - base : undefined
  // eslint-disable-next-line react-hooks/incompatible-library
  const columns = useVirtualizer({
    horizontal: true,
    count: REACH * 2,
    getScrollElement: () => scroller.current,
    estimateSize: () => width,
    overscan: week ? 7 : 2,
    initialOffset: () => (day - base) * width,
    rangeExtractor: (range) => {
      const shown = defaultRangeExtractor(range)
      return origin === undefined || shown.includes(origin) ? shown : [...shown, origin].sort((a, b) => a - b)
    },
  })
  // another width or number of days: the same day stays at the edge
  useLayoutEffect(() => {
    columns.measure()
    glideTo({ left: (settled.current - base) * width }, false)
  }, [width, columns, base, glideTo])
  const goTo = useCallback(
    (d: number, smooth = true) => {
      const el = scroller.current
      if (!el) return
      const left = ((week ? weekStart(d) : d) - base) * width
      const far = Math.abs(left - el.scrollLeft) > el.clientWidth * 3
      glideTo({ left }, smooth && !far)
    },
    [width, base, week, glideTo],
  )

  // ---------------------------------------------------------------- zooming
  /** The height of an hour that the contents were chosen for; between two of them only a CSS variable changes. */
  const [hourHeight, setHourHeight] = useState(initial)
  const hour = useRef(initial)
  const zoomTo = useCallback((to: number, y: number) => {
    const el = scroller.current, top = header.current?.offsetHeight ?? 0
    if (!el) return
    const next = Math.min(LARGEST, Math.max((el.clientHeight - top) / 24, to))
    // the time under the fingers stays under them
    const at = (el.scrollTop + Math.max(0, y - top)) / hour.current
    hour.current = next
    el.style.setProperty('--hour', `${next}px`)
    el.scrollTop = at * next - Math.max(0, y - top)
    setHourHeight((h) => (Math.abs(Math.log(next / h)) > 0.12 ? next : h))
  }, [])
  const settleZoom = () => {
    setHourHeight(hour.current)
    onHourHeight?.(hour.current)
  }
  const zoom = (factor: number) => {
    const from = hour.current, middle = (scroller.current?.clientHeight ?? 0) / 2
    animate(0, 1, { duration: 0.35, ease: [0.22, 1, 0.36, 1], onUpdate: (t) => zoomTo(from * factor ** t, middle), onComplete: settleZoom })
  }
  useImperativeHandle(ref, () => ({ goTo, zoom }))
  // opened: a little before now, or the morning
  useLayoutEffect(() => {
    // never so low that a day ends above the lower edge
    zoomTo(hour.current, 0)
    const at = dayOf(now) >= day && dayOf(now) < day + days ? minuteOfDay(now) - 150 : 7.5 * HOUR
    scroller.current?.scrollTo({ top: (Math.max(0, at) / HOUR) * hour.current, behavior: 'instant' })
    // only once, when it appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useInSight(scroller, selected, () => header.current?.offsetHeight ?? 0, bottom)

  const items = columns.getVirtualItems()
  const onScroll = () => {
    const el = scroller.current
    if (!el || !width) return
    const d = Math.round(el.scrollLeft / width) + base
    settled.current = d
    setFirst(d)
    follow()
    if (!gliding()) report()
  }

  // ---------------------------------------------------------------- all-day
  const from = weekStart(first) - 7, to = from + 27
  const around = useMemo(() => index.days(from, to), [index, from, to])
  const bars = useBars(around, from, to)
  const [unfolded, setUnfolded] = useState(false)
  const needed = Math.max(0, ...bars.filter((b) => b.first < first + days && b.last >= first).map((b) => b.lane + 1))
  // while an event is carried through the days, the hours stay where they are under the finger
  const rows = carry?.rows ?? needed
  const max = unfolded ? Infinity : FOLDED
  const laneHeight = Math.min(rows, max) * LANE

  // ---------------------------------------------------------------- carrying events
  const [landed, setLanded] = useState<string>()
  const hold = useRef<Hold | null>(null), target = useRef<Carry | null>(null), ghost = useRef<HTMLDivElement>(null)
  const dayAt = (x: number, scrolled: number) => Math.floor((x - scroller.current!.getBoundingClientRect().left - AXIS + scrolled) / width)
  /** Puts the event exactly where the pointer took it, and works out which time that means. */
  const follow = () => {
    const el = scroller.current, h = hold.current, c = target.current
    if (!el || !h || !c) return
    const { o, mode } = c, top = body.current!.getBoundingClientRect().top, larger = hour.current / h.hour
    // how far the pointer went among the hours, whatever was scrolled or zoomed since
    const went = h.toY - top - (h.y - h.top) * larger, by = (went / hour.current) * HOUR
    const near = (min: number) => Math.round(min / SNAP) * SNAP
    let { start, end } = o
    if (mode === 'move') {
      const m = Math.max(0, Math.min(DAY - SNAP, near(minuteOfDay(o.start) + by)))
      start = (dayOf(o.start) + dayAt(h.toX, el.scrollLeft) - dayAt(h.x, h.left)) * DAY + m
      end = start + o.end - o.start
    } else if (mode === 'end') end = Math.max(o.start + SNAP, near(o.end + by))
    else start = Math.min(o.end - SNAP, near(o.start + by))
    const g = ghost.current
    if (g) {
      const least = 14, { box } = h, height = (box.height + 1) * larger - 1
      const pull = mode === 'end' ? Math.max(least - height, went) : mode === 'start' ? Math.min(height - least, went) : 0
      const x = box.left + (mode === 'move' ? h.toX - h.x : h.left - el.scrollLeft), y = mode === 'move' ? h.toY - (h.y - box.top) * larger : top + (box.top - h.top) * larger + (mode === 'start' ? pull : 0)
      g.style.transform = `translate(${x}px, ${y}px)`
      g.style.width = `${box.width}px`
      g.style.height = `${height + (mode === 'end' ? pull : mode === 'start' ? -pull : 0)}px`
    }
    if (start !== c.start || end !== c.end) {
      target.current = { ...c, start, end }
      setCarry(target.current)
    }
  }
  /** Other days while something is carried; the days above know at once. */
  const turnTo = (d: number) => {
    goTo(d)
    reported.current = d
    onDay?.(d)
  }
  /** Where a second finger began to take the days along. */
  const pulled = useRef<{ left: number; day: number } | null>(null)
  usePinch(scroller, {
    // what is carried keeps its time: it grows around the finger that holds it
    zoom: (factor, { y }) => {
      zoomTo(hour.current * factor, hold.current ? hold.current.toY - scroller.current!.getBoundingClientRect().top : y)
      follow()
    },
    end: settleZoom,
    swipe: {
      move: (by) => {
        const el = scroller.current!
        pulled.current ??= { left: el.scrollLeft, day: settled.current }
        el.style.scrollSnapType = 'none'
        el.scrollLeft = pulled.current.left - by
      },
      end: (by, speed) => {
        const from = pulled.current, step = week ? 7 : 1
        pulled.current = null
        if (from) turnTo(from.day + (Math.round(-by / width / step) || turns(by, speed)) * step)
        // it was there already
        if (!gliding()) scroller.current!.style.scrollSnapType = ''
      },
    },
  })
  const turn = (way: number) => {
    const h = hold.current
    if (!h || target.current?.mode !== 'move' || pulled.current) return
    // above the hours are the days of the week: there it turns to the next week
    const above = !headings && h.toY < scroller.current!.getBoundingClientRect().top
    turnTo(settled.current + way * (week || above ? 7 : 1))
  }
  const edge = useEdgeScroll(scroller, { onScroll: follow, onSide: turn, top: () => header.current?.offsetHeight ?? 0, left: AXIS, bottom })
  const box = (start: number, end: number) => {
    const d = dayOf(start)
    return { left: (d - base) * width + 1, width: width - 3, top: hours(minuteOfDay(start)), height: `max(18px, calc(${hours(Math.min(end, (d + 1) * DAY) - start)} - 1px))` }
  }
  const drag = useDrag<{ o: Occurrence; mode: GripMode }>({
    start: ({ o, mode }, e) => {
      const el = scroller.current!, block = (e.target as HTMLElement).closest('[data-slot=event-block]') ?? (e.target as HTMLElement).closest('[data-slot=event-grip]')?.parentElement
      if (!block) return
      hold.current = { x: e.clientX, y: e.clientY, toX: e.clientX, toY: e.clientY, hour: hour.current, top: body.current!.getBoundingClientRect().top, left: el.scrollLeft, box: block.getBoundingClientRect() }
      target.current = { o, mode, start: o.start, end: o.end, from: dayAt(e.clientX, el.scrollLeft) + base, rows }
      setLanded(undefined)
      setCarry(target.current)
    },
    move: (_, __, e) => {
      if (!hold.current) return
      hold.current.toX = e.clientX
      hold.current.toY = e.clientY
      edge.at(e.clientX, e.clientY)
      follow()
    },
    end: ({ o, mode }, e) => {
      edge.stop()
      const c = target.current, g = ghost.current, at = slot.current?.getBoundingClientRect()
      hold.current = null
      const done = () => {
        if (e && c && (c.start !== o.start || c.end !== o.end)) setLanded(move?.(o, c.start - o.start, c.end - c.start - (o.end - o.start)) || o.key)
        target.current = null
        setCarry(null)
      }
      // it settles where it belongs; given up, it goes back
      if (!g || !at || !e || matchMedia('(prefers-reduced-motion: reduce)').matches) return done()
      const from = g.getBoundingClientRect(), width = mode === 'move' ? at.width : from.width, x = mode === 'move' ? at.left : from.left
      g.animate([{ transform: g.style.transform, width: `${from.width}px`, height: `${from.height}px` }, { transform: `translate(${x}px, ${at.top}px)`, width: `${width}px`, height: `${at.height}px` }], { duration: 170, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }).finished.then(done, done)
    },
  })
  const slot = useRef<HTMLDivElement>(null)
  // it is there with the first frame, exactly over the event that was picked up
  useLayoutEffect(follow)
  const grip = useMemo(() => (move ? (o: Occurrence, mode: GripMode) => (movable?.(o) ?? true ? drag({ o, mode }) : {}) : undefined), [move, movable]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- drawing a new event
  const [draft, setDraft] = useState<{ start: number; end: number } | null>(null)
  const timeAt = (e: { clientX: number; clientY: number }) => {
    const d = dayAt(e.clientX, scroller.current!.scrollLeft) + base, y = e.clientY - body.current!.getBoundingClientRect().top
    return d * DAY + Math.max(0, Math.min(DAY - DRAW, Math.floor(((y / hour.current) * HOUR) / DRAW) * DRAW))
  }
  const draw = useDrag<null>({
    start: (_, e) => {
      const s = timeAt(e)
      setDraft({ start: s, end: s + HOUR })
    },
    move: (_, __, e) => setDraft((d) => d && { start: d.start, end: Math.max(d.start + DRAW, Math.min((dayOf(d.start) + 1) * DAY, dayOf(d.start) * DAY + minuteOfDay(timeAt(e)) + DRAW)) }),
    end: (_, e) => {
      if (e && draft) create?.(draft.start, draft.end)
      setDraft(null)
    },
  })

  const { held, press } = useHold(createDay)

  const total = REACH * 2 * width
  const nowTop = hours(minuteOfDay(now))
  const mark = carry ? minuteOfDay(carry.mode === 'end' ? carry.end : carry.start) : draft ? minuteOfDay(draft.start) : undefined

  return (
    <div
      ref={scroller}
      onScroll={onScroll}
      className="cal-noscrollbar relative h-full snap-x snap-mandatory overflow-auto overscroll-contain"
      style={{ ...hourVar(hourHeight), scrollPaddingLeft: AXIS, touchAction: 'pan-x pan-y' }}
    >
      <div className={cn(!selected && 'transition-[padding] duration-300 ease-(--cal-ease)')} style={{ width: total + AXIS, paddingBottom: bottom }}>
        <div ref={header} data-fixed className={cn('sticky top-0 z-20 flex bg-background', (headings || rows > 0) && 'border-b')}>
          <div className="sticky left-0 z-10 flex shrink-0 flex-col justify-end bg-background" style={{ width: AXIS }}>
            {rows > 0 && (
              <button
                type="button"
                disabled={rows <= FOLDED}
                aria-expanded={rows > FOLDED ? unfolded : undefined}
                onClick={() => setUnfolded(!unfolded)}
                className="flex h-[21px] items-center justify-end gap-0.5 self-end pr-1.5 text-3xs tracking-tight whitespace-nowrap text-muted-foreground transition-colors enabled:hover:text-foreground"
                style={{ marginBottom: laneHeight - LANE + 5 }}
              >
                {rows > FOLDED ? <ChevronDown aria-label={t.allDay} className={cn('size-3.5 transition-transform duration-300 ease-(--cal-ease)', unfolded && 'rotate-180')} /> : t.allDay}
              </button>
            )}
          </div>
          <div className="relative overflow-y-clip transition-[height] duration-300 ease-(--cal-ease)" style={{ width: total, height: (headings ? 40 : 0) + (rows ? laneHeight + 5 : 0) }}>
            {/* with the room of the all-day events below the name */}
            {items.map((v) => (
              <div key={v.key} data-slot="day-top" data-day={base + v.index} className={cn('absolute inset-y-0', held === base + v.index && HELD)} style={{ left: v.start, width }} {...press?.(base + v.index)}>
                {headings && (
                  <div className="flex h-10 items-center">
                    <DayHeading day={base + v.index} today={base + v.index === dayOf(now)} onClick={() => openDay?.(base + v.index)} />
                  </div>
                )}
              </div>
            ))}
            <AllDayLane bars={bars} first={base} width={width} max={max} selected={selected} now={now} sticky={AXIS + 2} onOpen={open} onMore={() => setUnfolded(true)} className={headings ? 'top-10' : undefined} />
          </div>
        </div>
        <div className="flex">
          <div className="sticky left-0 z-10 shrink-0 bg-background" style={{ width: AXIS }}>
            <HourAxis hourHeight={hourHeight} now={now} mark={mark} />
            <span className="absolute right-1 z-10 -translate-y-1/2" style={{ top: nowTop }}>
              <NowLine now={now} label />
            </span>
          </div>
          <div ref={body} className="relative" style={{ width: total }}>
            {items.map((v) => {
              const d = base + v.index
              return (
                <div key={v.key} className={cn('absolute top-0 border-l border-foreground/8', (!week || weekdayOf(d) === 0) && 'snap-start', (week || days === 1) && 'snap-always')} style={{ left: v.start, width }} {...(create ? draw(null) : {})} onDoubleClick={(e) => (e.target as HTMLElement).dataset.slot === 'day-column' && create?.(timeAt(e), timeAt(e) + HOUR)}>
                  <Column day={d} hourHeight={hourHeight} carried={carry?.o.key} landed={landed} grip={grip} />
                </div>
              )
            })}
            <NowLine now={now} className="absolute left-0 w-full" style={{ top: nowTop }} />
            {/* where it will be once it is let go */}
            {carry && <div ref={slot} className="pointer-events-none absolute z-[5] rounded-[4px] bg-(--cal)/12 ring-1 ring-(--cal)/60 ring-inset" style={{ ...calColor(carry.o.color), ...box(carry.start, carry.end) }} />}
            {draft && <div className="cal-pop pointer-events-none absolute z-10 rounded-[4px] border border-dashed border-foreground/50 bg-foreground/5" style={box(draft.start, draft.end)} />}
          </div>
        </div>
      </div>
      {carry && (
        <div ref={ghost} className="pointer-events-none fixed top-0 left-0 z-50">
          <EventBlock o={{ ...carry.o, start: carry.start, end: carry.end }} room={((carry.end - carry.start) / HOUR) * hourHeight} selected lifted={carry.mode === 'move'} data-morph={undefined} />
        </div>
      )}
    </div>
  )
}

/** One day with what the index knows of it. */
function Column({ day, hourHeight, carried, landed, grip }: { day: number; hourHeight: number; carried?: string; landed?: string; grip?: (o: Occurrence, mode: GripMode) => object }) {
  const { index, now, selected, open } = useCalendar()
  const list = useMemo(() => index.days(day), [index, day])
  // only the open event of this day, so the other columns don't draw again
  const mine = (key?: string) => (key && list.some((o) => o.key === key) ? key : undefined)
  return <DayColumn day={day} list={list} hourHeight={hourHeight} now={now} selected={mine(selected)} carried={mine(carried)} landed={mine(landed)} onOpen={open} grip={grip} />
}
