import { tr } from '@/i18n'
import { animate } from 'motion/react'
import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from 'react'
import { cn } from '@/lib/utils'
import { useCalendar } from './calendar-context'
import { EventChip } from './event-chip'
import { useI18n } from './lib/i18n'
import { HEAD, laneHeight, monthDetail, monthRows, NOTE, NOTES, restingRow, SMALLEST_ROW, TITLE } from './lib/month-rows'
import { DAY, dateFrom, dayOf, isWeekend } from './lib/time'
import type { Occurrence } from './lib/types'
import { useDrag, useStill } from './lib/use-drag'
import { useEdgeScroll } from './lib/use-edge-scroll'
import { useHold } from './lib/use-hold'
import { useGlideTo } from './lib/use-glide-to'
import { useInSight } from './lib/use-in-sight'
import { usePinch } from './lib/use-pinch'
import { useSize } from './lib/use-size'
import { MonthWeek } from './month-week'

export type MonthViewHandle = { goTo: (day: number, smooth?: boolean) => void; zoom: (factor: number) => void }
export type MonthViewProps = {
  /** Where it starts; later `ref.goTo` moves it. */
  day: number
  /** The first day of the month that is mostly seen. */
  onMonth?: (day: number) => void
  /** Height of a week, where zooming starts; `onRow` tells what it became. */
  row?: number
  onRow?: (px: number) => void
  /** Room under the last week, for buttons that float there. */
  bottom?: number
  ref?: Ref<MonthViewHandle>
}

/** Drawn above and below what is seen, in px. */
const AHEAD = 320

/**
 * Month after month without an end, each with its name and in rows of its own. Zooming goes from bare
 * numbers over dots to one more event with each step, until a week nearly fills the view. An event can be
 * carried to another day.
 */
export function MonthView({ className, ...props }: MonthViewProps & { className?: string }) {
  const { weekdayName } = useI18n()
  const frame = useRef<HTMLDivElement>(null)
  const { width, height } = useSize(frame)
  return (
    <div data-slot="month-view" className={cn('flex h-full min-w-0 flex-col', className)}>
      <div aria-hidden className="grid grid-cols-7 border-b pb-1 text-center text-xs text-muted-foreground">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className={cn(isWeekend(4 + i) && 'opacity-70')}>
            {weekdayName(i, width > 560 ? 'short' : 'narrow')}
          </span>
        ))}
      </div>
      <div ref={frame} className="min-h-0 flex-1">
        {width > 0 && <Months width={width} height={height} {...props} />}
      </div>
    </div>
  )
}

function Months({ width, height, day, onMonth, row: initial, onRow, bottom = 0, ref }: MonthViewProps & { width: number; height: number }) {
  const { index, now, selected, open, openDay, create, createDay, move, movable, notes, openNotes } = useCalendar()
  const { month: monthName } = useI18n()
  const scroller = useRef<HTMLDivElement>(null)
  useStill(scroller)
  const [middleDay] = useState(() => dayOf(now))
  const lines = notes ? [...notes].map(([m, list]) => `${m}:${list.length}`).join() : ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => monthRows(middleDay, (first) => notes?.get(first)?.length ?? 0), [middleDay, lines])
  const lane = laneHeight(width / 7), largest = Math.max(180, Math.round(height * 0.86))
  /** The height of a week that the contents were chosen for; while zooming only a CSS variable changes. */
  const [row, setRow] = useState(() => Math.min(largest, initial ?? HEAD + 4 + lane * Math.max(2, Math.round((height / 5.4 - HEAD) / lane))))
  const live = useRef(row)

  // ---------------------------------------------------------------- what is seen
  const seen = () => {
    const top = scroller.current?.scrollTop ?? rows.titleTop(rows.monthOfDay(day), live.current)
    return [rows.at(top - AHEAD, live.current).w, rows.at(top + height + AHEAD, live.current).w] as const
  }
  const [range, setRange] = useState(seen)
  const look = () => {
    const next = seen()
    setRange((r) => (r[0] === next[0] && r[1] === next[1] ? r : next))
  }
  const monthNow = () => rows.first[rows.monthOfRow(rows.at((scroller.current?.scrollTop ?? 0) + height * 0.3, live.current).w)]
  const reported = useRef<number>(undefined)
  const report = () => {
    const m = monthNow()
    if (reported.current !== m) onMonth?.((reported.current = m))
  }
  const { to: glideTo, gliding } = useGlideTo(scroller, report)
  const goTo = useCallback(
    (d: number, smooth = true) => {
      const el = scroller.current
      if (!el) return
      const px = live.current, w = rows.rowOf(d)
      // the whole month from its name on; if it is higher than the view, at least the week of the day
      let to = rows.titleTop(rows.monthOfDay(d), px)
      if (rows.top(w, px) + Math.min(px, 200) > to + el.clientHeight - bottom) to = rows.top(w, px) - 12
      glideTo({ top: to }, smooth && Math.abs(to - el.scrollTop) < el.clientHeight * 4)
    },
    [rows, glideTo, bottom],
  )
  useLayoutEffect(() => {
    goTo(day, false)
    look()
    // only once, when it appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // lines came or went under a month above: what is seen stays where it is
  const drawn = useRef(rows)
  useLayoutEffect(() => {
    const before = drawn.current, el = scroller.current
    drawn.current = rows
    if (!el || before === rows) return
    const i = before.monthOfRow(before.at(el.scrollTop, live.current).w)
    el.scrollTop += rows.titleTop(i, live.current) - before.titleTop(i, live.current)
    look()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])

  // ---------------------------------------------------------------- zooming
  const settling = useRef<{ stop: () => void }>(null)
  const zoomTo = (to: number, y: number) => {
    const el = scroller.current
    if (!el) return
    const next = Math.min(largest, Math.max(SMALLEST_ROW, to)), at = rows.at(el.scrollTop + y, live.current)
    const inTitle = at.part < 0 ? at.part * live.current : 0
    live.current = next
    el.style.setProperty('--row', `${next}px`)
    // the day under the fingers stays under them
    el.scrollTop = rows.top(at.w, next) + (inTitle || at.part * next) - y
    setRow((r) => (monthDetail(r, lane) === monthDetail(next, lane) ? r : next))
    look()
  }
  const middle = useRef(0)
  const rest = (to = restingRow(live.current, lane, largest)) => {
    const from = live.current
    settling.current?.stop()
    const done = () => {
      setRow(live.current)
      onRow?.(live.current)
      report()
    }
    if (Math.abs(to - from) < 0.5) return done()
    settling.current = animate(from, to, { duration: 0.3, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => zoomTo(v, middle.current), onComplete: done })
  }
  usePinch(scroller, {
    start: () => settling.current?.stop(),
    zoom: (factor, { y }) => {
      middle.current = y
      zoomTo(live.current * factor, y)
      follow()
    },
    end: () => rest(),
  })
  useImperativeHandle(ref, () => ({
    goTo,
    zoom: (factor) => {
      middle.current = height / 3
      let to = restingRow(live.current * factor, lane, largest)
      // at least one step
      if (to === live.current) to = restingRow(live.current + Math.sign(factor - 1) * lane, lane, largest)
      rest(to)
    },
  }))

  // ---------------------------------------------------------------- carrying events
  const [carry, setCarry] = useState<{ o: Occurrence; from: number; to?: number } | null>(null)
  const pointer = useRef({ x: 0, y: 0 }), chip = useRef<HTMLDivElement>(null)
  const dayAt = ({ x, y }: { x: number; y: number }) => {
    const el = scroller.current!, r = el.getBoundingClientRect()
    if (y < r.top - 40 || y > r.bottom) return undefined
    const { w } = rows.at(Math.max(0, y - r.top) + el.scrollTop, live.current)
    return rows.week(w).start + Math.max(0, Math.min(6, Math.floor(((x - r.left) / r.width) * 7)))
  }
  const follow = () => {
    const { x, y } = pointer.current
    if (chip.current) chip.current.style.transform = `translate(${x - 28}px, ${y - 14}px)`
    setCarry((c) => {
      if (!c) return c
      const to = dayAt(pointer.current)
      return c.to === to ? c : { ...c, to }
    })
  }
  const edge = useEdgeScroll(scroller, { onScroll: follow, bottom })
  const drag = useDrag<Occurrence>({
    start: (o, e) => {
      pointer.current = { x: e.clientX, y: e.clientY }
      setCarry({ o, from: dayAt(pointer.current) ?? dayOf(o.start) })
    },
    move: (_, __, e) => {
      pointer.current = { x: e.clientX, y: e.clientY }
      edge.at(e.clientX, e.clientY)
      follow()
    },
    end: (o, e) => {
      edge.stop()
      if (e && carry?.to !== undefined && carry.to !== carry.from) move?.(o, (carry.to - carry.from) * DAY, 0)
      setCarry(null)
    },
  })
  // under the finger with the first frame
  useLayoutEffect(() => {
    if (carry && chip.current) chip.current.style.transform = `translate(${pointer.current.x - 28}px, ${pointer.current.y - 14}px)`
  }, [carry])
  const grip = useMemo(() => (move ? (o: Occurrence) => (movable?.(o) ?? true ? drag(o) : {}) : undefined), [move, movable]) // eslint-disable-line react-hooks/exhaustive-deps
  const onCreate = useMemo(() => create && ((d: number) => create(d * DAY + 12 * 60, d * DAY + 13 * 60)), [create])

  const { held, press } = useHold(createDay)

  useInSight(scroller, selected, 0, bottom)

  const [from, to] = range, today = dayOf(now), year = dateFrom(today).year
  const months = Array.from({ length: rows.monthOfRow(to) - rows.monthOfRow(from) + 1 }, (_, i) => rows.monthOfRow(from) + i)
  const weeks = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  // a carried event stays where it came from in the document: with its element the finger would get lost
  const origin = carry ? rows.rowOf(carry.from) : from
  if (origin < from || origin > to) weeks.push(origin)
  const place = (w: number, px: number) => `calc(var(--row) * ${w} + ${px}px)`
  return (
    <div
      ref={scroller}
      onScroll={() => {
        look()
        if (!gliding()) report()
      }}
      className="cal-noscrollbar relative h-full overflow-y-auto overscroll-contain"
      style={{ '--row': `${row}px`, touchAction: 'pan-y' } as CSSProperties}
    >
      <div className="relative overflow-hidden" style={{ height: `calc(var(--row) * ${rows.count} + ${rows.heads[rows.first.length - 1] + bottom}px)` }}>
        {months.map((i) => {
          const first = rows.first[i], here = today >= first && today < rows.first[i + 1], y = dateFrom(first).year
          return (
            <h2 key={i} className={cn('absolute inset-x-0 flex h-15 items-end px-3 pb-2.5 text-3xl leading-none font-bold tracking-tight', here && 'text-red-500')} style={{ top: place(rows.before[i], rows.heads[i]) }}>
              {monthName(first, 'long')}
              {y !== year && <span className="ml-2 font-normal text-muted-foreground">{y}</span>}
            </h2>
          )
        })}
        {months.map((i) => {
          const list = notes?.get(rows.first[i])
          if (!list) return null
          // the last line says how many more there are
          const shown = list.length > NOTES ? list.slice(0, NOTES - 1) : list
          return (
            <div key={i} className="absolute inset-x-0 flex flex-col items-start px-3" style={{ top: place(rows.before[i], rows.heads[i] + TITLE) }}>
              {shown.map((n) => (
                <button key={n.key} type="button" className="flex max-w-full items-center gap-2 text-left text-sm hover:underline" style={{ height: NOTE }} onClick={() => openNotes?.(rows.first[i])}>
                  <span aria-hidden className="size-2 shrink-0 rounded-full bg-[#7C4DFF]" />
                  <span className="truncate">{n.title}</span>
                </button>
              ))}
              {shown.length < list.length && (
                <button type="button" className="pl-4 text-sm text-muted-foreground hover:underline" style={{ height: NOTE }} onClick={() => openNotes?.(rows.first[i])}>
                  {tr('month.n-more', { x: list.length - shown.length })}
                </button>
              )}
            </div>
          )
        })}
        {weeks.map((w) => {
          const week = rows.week(w)
          return (
            <div key={w} className="absolute inset-x-0" style={{ top: place(w, rows.heads[rows.monthOfRow(w) + 1]) }}>
              <Week {...week} height={row} width={width / 7} selected={selected} target={carry?.to !== undefined && carry.to >= week.first && carry.to <= week.last ? carry.to : undefined} carried={carry?.o.key} onOpen={open} onDay={openDay} onCreate={onCreate} press={press} held={held !== undefined && held >= week.first && held <= week.last ? held : undefined} grip={grip} now={now} index={index} />
            </div>
          )
        })}
      </div>
      {carry && (
        <div ref={chip} className="pointer-events-none fixed top-0 left-0 z-50 w-32">
          <EventChip o={carry.o} selected data-morph={undefined} className="cal-pop h-6 text-xs shadow-xl" />
        </div>
      )}
    </div>
  )
}

/** One week with what the index knows of it; draws again only if something in it changed. */
function Week({ index, selected, carried, now, start, first = start, last = start + 6, ...props }: Omit<React.ComponentProps<typeof MonthWeek>, 'list'> & { index: ReturnType<typeof useCalendar>['index'] }) {
  const list = useMemo(() => index.days(first, last), [index, first, last])
  const mine = (key?: string) => (key && list.some((o) => o.key === key) ? key : undefined)
  return <MonthWeek {...props} start={start} first={first} last={last} list={list} now={now} selected={mine(selected)} carried={mine(carried)} />
}
