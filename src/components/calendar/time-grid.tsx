import { useVirtualizer } from '@tanstack/react-virtual'
import { ChevronDown } from 'lucide-react'
import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { cn } from '@/lib/utils'
import { AllDayLane, LANE, useBars } from './all-day-lane'
import { useCalendar } from './calendar-context'
import { DayColumn } from './day-column'
import { DayHeading } from './day-heading'
import { EventBlock } from './event-block'
import { HourAxis } from './hour-axis'
import { useI18n } from './lib/i18n'
import { DAY, dayOf, HOUR, minuteOfDay, weekdayOf, weekStart } from './lib/time'
import type { Occurrence } from './lib/types'
import { useGlideTo } from './lib/use-glide-to'
import { useDrag } from './lib/use-drag'
import { useSize } from './lib/use-size'
import { NowLine } from './now-line'

/** Days that can be reached to both sides. */
const REACH = 3660
const AXIS = 52
const SNAP = 15
const FOLDED = 3

export type TimeGridHandle = { goTo: (day: number, smooth?: boolean) => void }

type Carry = { o: Occurrence; mode: 'move' | 'resize'; by: number }

/**
 * Days side by side with their hours. Scrolls through the days without an end and settles on whole
 * days (with seven: on whole weeks). `day` is where it starts; later `ref.goTo` moves it.
 * Events are carried to another time or day, or pulled longer.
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

export type TimeGridProps = { days: number; day: number; onDay?: (day: number) => void; headings?: boolean; hourHeight?: number; bottom?: number; ref?: Ref<TimeGridHandle> }

function Grid({ width, days, day, onDay, headings = true, hourHeight = 52, bottom = 0, ref }: TimeGridProps & { width: number }) {
  const { index, now, selected, open, move, create, openDay } = useCalendar()
  const { t } = useI18n()
  const scroller = useRef<HTMLDivElement>(null)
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

  // eslint-disable-next-line react-hooks/incompatible-library
  const columns = useVirtualizer({
    horizontal: true,
    count: REACH * 2,
    getScrollElement: () => scroller.current,
    estimateSize: () => width,
    overscan: week ? 7 : 2,
    initialOffset: () => (day - base) * width,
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
  useImperativeHandle(ref, () => ({ goTo }), [goTo])
  // opened: a little before now, or the morning
  useLayoutEffect(() => {
    const at = dayOf(now) >= day && dayOf(now) < day + days ? minuteOfDay(now) - 150 : 7.5 * HOUR
    scroller.current?.scrollTo({ top: (Math.max(0, at) / HOUR) * hourHeight, behavior: 'instant' })
    // only once, when it appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const items = columns.getVirtualItems()
  const onScroll = () => {
    const el = scroller.current
    if (!el || !width) return
    const d = Math.round(el.scrollLeft / width) + base
    settled.current = d
    setFirst(d)
    if (!gliding()) report()
  }

  // ---------------------------------------------------------------- all-day
  const from = weekStart(first) - 7, to = from + 27
  const around = useMemo(() => index.days(from, to), [index, from, to])
  const bars = useBars(around, from, to)
  const [unfolded, setUnfolded] = useState(false)
  const rows = Math.max(0, ...bars.filter((b) => b.first < first + days && b.last >= first).map((b) => b.lane + 1))
  const max = unfolded ? Infinity : FOLDED
  const laneHeight = Math.min(rows, max) * LANE

  // ---------------------------------------------------------------- carrying events
  const [carry, setCarry] = useState<Carry | null>(null)
  const snap = (min: number) => Math.round(min / SNAP) * SNAP
  const drag = useDrag<{ o: Occurrence; mode: Carry['mode'] }>({
    start: ({ o, mode }) => setCarry({ o, mode, by: 0 }),
    move: ({ o, mode }, { x, y }) => {
      const by = snap((y / hourHeight) * HOUR) + (mode === 'move' ? Math.round(x / width) * DAY : 0)
      setCarry((c) => (c?.by === by ? c : { o, mode, by: mode === 'resize' ? Math.max(by, SNAP - (o.end - o.start)) : by }))
    },
    end: ({ o, mode }, e) => {
      if (e && carry?.by) move?.(o, mode === 'move' ? carry.by : 0, mode === 'resize' ? carry.by : 0)
      setCarry(null)
    },
  })
  const grip = useMemo(() => (move ? (o: Occurrence, mode: 'move' | 'resize') => drag({ o, mode }) : undefined), [move]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- drawing a new event
  const [draft, setDraft] = useState<{ start: number; end: number } | null>(null)
  const timeAt = (e: { clientX: number; clientY: number }) => {
    const el = scroller.current!, r = el.getBoundingClientRect()
    const d = Math.floor((e.clientX - r.left - AXIS + el.scrollLeft) / width) + base
    const y = e.clientY - body.current!.getBoundingClientRect().top
    return d * DAY + Math.max(0, Math.min(DAY - SNAP, Math.floor(((y / hourHeight) * HOUR) / SNAP) * SNAP))
  }
  const body = useRef<HTMLDivElement>(null)
  const draw = useDrag<null>({
    start: (_, e) => {
      const s = timeAt(e)
      setDraft({ start: s, end: s + HOUR })
    },
    move: (_, __, e) => setDraft((d) => d && { start: d.start, end: Math.max(d.start + SNAP, Math.min((dayOf(d.start) + 1) * DAY, dayOf(d.start) * DAY + minuteOfDay(timeAt(e)) + SNAP)) }),
    end: (_, e) => {
      if (e && draft) create?.(draft.start, draft.end)
      setDraft(null)
    },
  })

  const ghost = carry && { start: carry.o.start + (carry.mode === 'move' ? carry.by : 0), end: carry.o.end + carry.by }
  const box = (start: number, end: number) => {
    const d = dayOf(start)
    return { left: (d - base) * width + 1, width: width - 3, top: (minuteOfDay(start) / HOUR) * hourHeight, height: Math.max(18, ((Math.min(end, (d + 1) * DAY) - start) / HOUR) * hourHeight - 1) }
  }
  const total = REACH * 2 * width
  const nowTop = (minuteOfDay(now) / HOUR) * hourHeight

  return (
    <div
      ref={scroller}
      onScroll={onScroll}
      className="cal-noscrollbar relative h-full snap-x snap-mandatory overflow-auto overscroll-contain"
      style={{ scrollPaddingLeft: AXIS }}
    >
      <div style={{ width: total + AXIS, paddingBottom: bottom }}>
        <div className="sticky top-0 z-20 flex border-b bg-background">
          <div className="sticky left-0 z-10 flex shrink-0 flex-col justify-end bg-background" style={{ width: AXIS }}>
            {rows > 0 && (
              <button
                type="button"
                disabled={rows <= FOLDED}
                aria-expanded={rows > FOLDED ? unfolded : undefined}
                onClick={() => setUnfolded(!unfolded)}
                className="flex h-[21px] items-center justify-end gap-0.5 self-end pr-2 text-[11px] text-muted-foreground transition-colors enabled:hover:text-foreground"
                style={{ marginBottom: laneHeight - LANE + 5 }}
              >
                {rows > FOLDED ? <ChevronDown aria-label={t.allDay} className={cn('size-3.5 transition-transform duration-300 ease-(--cal-ease)', unfolded && 'rotate-180')} /> : t.allDay}
              </button>
            )}
          </div>
          <div className="relative overflow-y-clip transition-[height] duration-300 ease-(--cal-ease)" style={{ width: total, height: (headings ? 40 : 0) + (rows ? laneHeight + 5 : 0) }}>
            {headings &&
              items.map((v) => (
                <div key={v.key} className="absolute top-0 flex h-10 items-center" style={{ left: v.start, width }}>
                  <DayHeading day={base + v.index} today={base + v.index === dayOf(now)} onClick={() => openDay?.(base + v.index)} />
                </div>
              ))}
            <AllDayLane bars={bars} first={base} width={width} max={max} selected={selected} now={now} sticky={AXIS + 2} onOpen={open} onMore={() => setUnfolded(true)} className={headings ? 'top-10' : undefined} />
          </div>
        </div>
        <div className="flex">
          <div className="sticky left-0 z-10 shrink-0 bg-background" style={{ width: AXIS }}>
            <HourAxis hourHeight={hourHeight} now={now} />
            <span className="absolute right-1 z-10 -translate-y-1/2" style={{ top: nowTop }}>
              <NowLine now={now} label />
            </span>
          </div>
          <div ref={body} className="relative" style={{ width: total }}>
            {items.map((v) => {
              const d = base + v.index
              return (
                <div key={v.key} className={cn('absolute top-0 border-l border-foreground/8', (!week || weekdayOf(d) === 0) && 'snap-start', (week || days === 1) && 'snap-always')} style={{ left: v.start, width }} {...(create ? draw(null) : {})} onClick={(e) => (e.nativeEvent as PointerEvent).pointerType !== 'touch' && (e.target as HTMLElement).dataset.slot === 'day-column' && create?.(timeAt(e), timeAt(e) + HOUR)}>
                  <Column day={d} hourHeight={hourHeight} carried={carry?.o.key} grip={grip} />
                </div>
              )
            })}
            <NowLine now={now} className="absolute left-0 w-full" style={{ top: nowTop }} />
            {ghost && (
              <div className="pointer-events-none absolute z-10 transition-[left,top,height] duration-150 ease-out" style={box(ghost.start, ghost.end)}>
                <EventBlock o={{ ...carry.o, ...ghost, fuzzyStart: { before: 0, after: 0 }, fuzzyEnd: { before: 0, after: 0 } }} height={box(ghost.start, ghost.end).height} selected dragging data-morph={undefined} />
              </div>
            )}
            {draft && <div className="cal-pop pointer-events-none absolute z-10 rounded-lg border-2 border-dashed border-foreground/40 bg-foreground/5" style={box(draft.start, draft.end)} />}
          </div>
        </div>
      </div>
    </div>
  )
}

/** One day with what the index knows of it. */
function Column({ day, hourHeight, carried, grip }: { day: number; hourHeight: number; carried?: string; grip?: (o: Occurrence, mode: 'move' | 'resize') => object }) {
  const { index, now, selected, open } = useCalendar()
  const list = useMemo(() => index.days(day), [index, day])
  // only the open event of this day, so the other columns don't draw again
  const mine = (key?: string) => (key && list.some((o) => o.key === key) ? key : undefined)
  return <DayColumn day={day} list={list} hourHeight={hourHeight} now={now} selected={mine(selected)} carried={mine(carried)} onOpen={open} grip={grip} />
}
