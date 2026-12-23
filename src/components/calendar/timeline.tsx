import { useEffect, useImperativeHandle, useMemo, useRef, type Ref } from 'react'
import { cn } from '@/lib/utils'
import { useCalendar } from './calendar-context'
import { packLanes } from './lib/layout'
import { DAY, dayOf } from './lib/time'
import { itemOf, timelineItem, type TimelineItem } from './lib/timeline'
import type { CalendarEvent, CalendarSource } from './lib/types'
import { useInSight } from './lib/use-in-sight'
import { useSize } from './lib/use-size'
import { useTimeScale } from './lib/use-time-scale'
import { TimelineAxis, TimelineLines } from './timeline-axis'
import { chipWidth, GOES_ON, TimelineBar } from './timeline-bar'
import { strokeWidth, TimelineStroke } from './timeline-stroke'

export type TimelineHandle = { show: (range: [number, number]) => void; showAll: () => void; showItem: (key: string) => void; zoom: (factor: number) => void }

export type TimelineProps = {
  /** Long entries: homes, jobs, people, journeys. */
  items: CalendarEvent[]
  groups: CalendarSource[]
  hidden?: ReadonlySet<string>
  /** Show first, in minutes; everything without it. */
  range?: [number, number]
  /** What is seen now, in the form of `range`. */
  onRange?: (range: [number, number]) => void
  /** What it is about right now (keys): everything else steps back. */
  lit?: ReadonlySet<string>
  /** More for the button of an entry, e.g. for a menu. */
  attributes?: (key: string) => object | undefined
  /** Room below the last row, for buttons that float there. */
  bottom?: number
  ref?: Ref<TimelineHandle>
}

/** From how many px per day on the events of the calendar join in; series only when there is more room. */
const EVENTS_FROM = 10, SERIES_FROM = 44
const ROW = 26, ROW_WITH_PARTS = 42, GAP = 8
/** Strokes with their names take up so many rows at most; the others stand together below, without one. */
const STROKE_ROWS = 4

/**
 * Everything on one line of time, from hours to centuries: long entries (homes, people) as the same chips as
 * in the calendar, each group with its colour; moments (births) as strokes. The closer one looks, the more single events join in.
 */
export function Timeline({ className, ...props }: TimelineProps & { className?: string }) {
  const frame = useRef<HTMLDivElement>(null)
  const { width } = useSize(frame)
  return (
    <div ref={frame} data-slot="timeline" className={cn('h-full min-w-0 overflow-hidden', className)}>
      {width > 0 && <Chart width={width} {...props} />}
    </div>
  )
}

const NONE: ReadonlySet<string> = new Set()

function Chart({ width, items, groups, hidden = NONE, range, onRange, lit, attributes, bottom = 0, ref }: TimelineProps & { width: number }) {
  const { index, now, selected, open } = useCalendar()
  const scroller = useRef<HTMLDivElement>(null)
  const today = dayOf(now) * DAY
  const long = useMemo(() => {
    const byId = new Map(groups.map((g) => [g.id, g]))
    return items.map((e) => timelineItem(e, byId.get(e.calendar), today + DAY))
  }, [items, groups, today])
  const everything = useMemo((): [number, number] => {
    if (!long.length) return [today - 15 * DAY, today + 15 * DAY]
    const from = Math.min(...long.map((i) => i.from)), to = Math.max(...long.map((i) => i.to))
    // with room at the end for the names of the latest
    return [from, to + (to - from) * (width < 600 ? 0.16 : 0.05)]
  }, [long, today, width])
  const { scale, show, zoom, seen: span } = useTimeScale(scroller, width, range ?? everything)
  const { left, ppm } = scale
  const tell = useRef(onRange)
  useEffect(() => void (tell.current = onRange))
  useEffect(() => tell.current?.(span(scale)), [scale, span])
  useImperativeHandle(ref, () => ({
    show,
    zoom,
    showAll: () => show(everything),
    showItem: (key) => {
      const i = long.find((x) => x.key === key)
      if (i) show([i.from, i.to])
    },
  }), [show, zoom, everything, long])

  // the closer, the more: single events join in once a day is wide enough
  const perDay = ppm * DAY, close = perDay >= SERIES_FROM ? 2 : perDay >= EVENTS_FROM ? 1 : 0
  // whole weeks around what is seen, so this isn't worked out again with every px
  const chunk = 28 * DAY, first = Math.floor(left / chunk) - 1, last = Math.ceil((left + width / ppm) / chunk) + 1
  const near = useMemo(() => (close ? index.days((first * chunk) / DAY, (last * chunk) / DAY).filter((o) => close > 1 || !o.recurring).map(itemOf) : []), [close, index, first, last, chunk])
  const all = useMemo(() => [...long, ...near].filter((i) => !hidden.has(i.group)), [long, near, hidden])

  // rows are worked out in steps of the zoom; in between everything keeps its row
  const step = 2 ** (Math.floor(Math.log2(ppm) * 3) / 3)
  // only for what is on the screen or next to it, so nothing far away keeps a row empty
  const block = width / step, at = Math.floor(left / block)
  const around = useMemo(() => all.filter((i) => i.to > (at - 0.5) * block && i.from < (at + 2.5) * block), [all, at, block])
  const rows = useMemo(() => arrange(around, groups, step), [around, groups, step])

  useInSight(scroller, selected, 48, bottom)
  // what is opened is also brought in from the sides, as far as its name needs; with room for it, together
  // with all that belongs to it
  useEffect(() => {
    const own = selected && long.find((e) => e.key === selected)
    if (!own || hidden.has(own.group)) return
    const need = (i: TimelineItem) => Math.min(width - 32, i.moment ? strokeWidth(i, ppm) : chipWidth(i.title))
    const off = (i: TimelineItem) => {
      const a = (i.from - left) * ppm, b = Math.max(a + need(i), (i.to - left) * ppm)
      return a > width - need(i) - 8 ? a - (width - need(i) - 24) : b < need(i) + 8 ? b - need(i) - 24 : 0
    }
    const group = width < 600 ? [own] : long.filter((i) => i === own || (lit?.has(i.key) && !hidden.has(i.group)))
    if (!group.some(off)) return
    if (group.length === 1) return show(span({ left: left + off(own) / ppm, ppm }))
    const from = Math.min(...group.map((i) => i.from)), to = Math.max(...group.map((i) => i.to))
    const next = Math.min(ppm, (width - 48 - Math.max(...group.map(need))) / Math.max(DAY, to - from))
    show(span({ left: from - 24 / next, ppm: next }))
    // only when something else is opened or the room changes, not with every move
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, width])

  const x = (m: number) => (m - left) * ppm
  const seen = around.filter((i) => x(i.to) > -220 && x(i.from) < width + 220)
  const nowX = x(now), dim = (key: string) => (lit && !lit.has(key) ? 'opacity-30' : undefined)
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div ref={scroller} tabIndex={0} className="cal-noscrollbar relative h-full cursor-grab touch-pan-y overflow-x-hidden overflow-y-auto overscroll-contain outline-none active:cursor-grabbing">
      <div className="sticky top-0 z-10 bg-background">
        <TimelineAxis scale={scale} width={width} />
        {nowX > -40 && nowX < width + 40 && <span aria-hidden className="cal-breathe absolute -bottom-1 left-0 size-2 rounded-full bg-red-500" style={{ transform: `translateX(${nowX - 4}px)` }} />}
      </div>
      <div className="relative min-h-[calc(100%-2.75rem)] overflow-hidden transition-[height] duration-300 ease-(--cal-ease)" style={{ height: rows.height + bottom + 24 }}>
        <TimelineLines scale={scale} width={width} />
        {nowX > 0 && nowX < width && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-red-500" style={{ transform: `translateX(${nowX - 1}px)` }} />}
        {seen.map((i) => (
          <div key={i.key} className="cal-pop absolute inset-x-0 h-0 transition-[top] duration-300 ease-(--cal-ease)" style={{ top: 14 + (rows.top.get(i.key) ?? 0) }}>
            {i.moment ? (
              <TimelineStroke item={i} scale={scale} named={!rows.nameless.has(i.key) || selected === i.key || !!lit?.has(i.key)} selected={selected === i.key} className={dim(i.key)} onClick={() => open(i.occurrence)} {...attributes?.(i.key)} />
            ) : (
              <TimelineBar item={i} scale={scale} width={width} selected={selected === i.key} className={dim(i.key)} onClick={() => open(i.occurrence)} {...attributes?.(i.key)} />
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Gives every entry its height: group by group, each as low as its bars and names allow. */
function arrange(items: TimelineItem[], groups: CalendarSource[], ppm: number) {
  const top = new Map<string, number>(), nameless = new Set<string>()
  const byGroup = new Map<string, TimelineItem[]>(groups.map((g) => [g.id, []]))
  for (const i of items) {
    const list = byGroup.get(i.group)
    if (list) list.push(i)
    else byGroup.set(i.group, [i])
  }
  let y = 0
  for (const list of byGroup.values()) {
    if (!list.length) continue
    if (list.every((i) => i.moment)) {
      const lanes: [number, number][][] = []
      let more = 0
      for (const i of [...list].sort((a, b) => a.from - b.from)) {
        const a = i.from * ppm, b = a + strokeWidth(i, ppm)
        let lane = lanes.findIndex((l) => l.every(([from, to]) => to + GAP <= a || b + GAP <= from))
        if (lane < 0 && lanes.length < STROKE_ROWS) lane = lanes.push([]) - 1
        if (lane >= 0) lanes[lane].push([a, b])
        else nameless.add(i.key)
        top.set(i.key, y + (lane < 0 ? STROKE_ROWS : lane) * ROW)
        if (lane < 0) more = ROW
      }
      y += lanes.length * ROW + more + 10
      continue
    }
    const { lanes, count } = packLanes(
      list.map((i) => {
        const a = i.from * ppm - (i.openStart ? GOES_ON : 0)
        return { id: i.key, from: a, to: Math.max(i.to * ppm + (i.ongoing ? GOES_ON : 0), a + chipWidth(i.title)) }
      }),
      GAP,
    )
    const tall = new Set(list.filter((i) => i.phases.length).map((i) => lanes.get(i.key)))
    const tops = Array.from({ length: count }, (_, lane) => {
      const at = y
      y += tall.has(lane) ? ROW_WITH_PARTS : ROW
      return at
    })
    for (const i of list) top.set(i.key, tops[lanes.get(i.key)!])
    y += 10
  }
  return { top, height: y, nameless }
}
