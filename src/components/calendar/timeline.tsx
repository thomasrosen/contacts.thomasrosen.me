import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { cn } from '@/lib/utils'
import { useCalendar } from './calendar-context'
import { DAY, dayOf } from './lib/time'
import { itemOf, timelineItem, type TimelineItem } from './lib/timeline'
import type { CalendarEvent, CalendarSource } from './lib/types'
import { useInSight } from './lib/use-in-sight'
import { useSize } from './lib/use-size'
import { useTimeScale } from './lib/use-time-scale'
import { TimelineAxis, TimelineLines } from './timeline-axis'
import { barSpan, PARTS, TimelineBar } from './timeline-bar'
import { MAX_ROW, MIN_ROW, nameSteps, ROW, rowSize, type Face, type RowSize } from './timeline-names'
import { strokeSpan, TimelineStroke } from './timeline-stroke'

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
  /** How high a bar is at first, in px; an upright pinch changes it. */
  row?: number
  onRow?: (row: number) => void
  /** Draws the picture of someone (`names` of an entry); keep it the same function. */
  face?: Face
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
/** Between two entries in a row, and between the rows, in px. */
const GAP = 4, BETWEEN = 3
/** So many rows may the names of strokes take up at least; where there is less room, they become shorter. */
const STROKE_ROWS = 5
/** Shorter than this in px, a single event is a stroke with its name beside it. */
const STROKE = 14
/** Height of the axis, and room above the first row. */
const HEAD = 44, ABOVE = 14

/**
 * Everything on one line of time, from hours to centuries: long entries (homes, people) as the same chips as
 * in the calendar, in the colour of their group; moments (births) as strokes. The closer one looks, the more single
 * events join in. A pinch sideways zooms the time, an upright one the rows with their pictures.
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

function Chart({ width, items, groups, hidden = NONE, range, onRange, row: firstRow = ROW, onRow, face, lit, attributes, bottom = 0, ref }: TimelineProps & { width: number }) {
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
    return [from, to + (to - from) * (width < 600 ? 0.08 : 0.04)]
  }, [long, today, width])
  const [row, setRow] = useState(() => Math.min(MAX_ROW, Math.max(MIN_ROW, firstRow))), size = useMemo(() => rowSize(row), [row])
  /** What an upright pinch holds: which part of the height, and where on the screen. */
  const grip = useRef<{ part: number; y: number; let: ReturnType<typeof setTimeout> } | null>(null)
  const total = useRef(1)
  const stretch = (factor: number, { y }: { y: number }) => {
    const el = scroller.current
    if (!el) return
    // the rows follow the fingers at once
    el.dataset.stretching = ''
    clearTimeout(grip.current?.let)
    grip.current = {
      part: (el.scrollTop + (grip.current?.y ?? y) - HEAD - ABOVE) / total.current,
      y,
      let: setTimeout(() => {
        grip.current = null
        delete el.dataset.stretching
      }, 200),
    }
    setRow((r) => Math.min(MAX_ROW, Math.max(MIN_ROW, r * factor)))
  }
  const { scale, show, zoom, seen: span } = useTimeScale(scroller, width, range ?? everything, stretch)
  const { left, ppm } = scale
  const tell = useRef({ onRange, onRow })
  useEffect(() => void (tell.current = { onRange, onRow }))
  useEffect(() => tell.current.onRange?.(span(scale)), [scale, span])
  useEffect(() => tell.current.onRow?.(row), [row])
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

  // rows are worked out in steps of the zoom; in between everything keeps its row
  const step = 2 ** (Math.floor(Math.log2(ppm) * 3) / 3)
  const all = useMemo(() => [...long, ...near.map((i) => ((i.to - i.from) * step < STROKE ? { ...i, moment: true } : i))].filter((i) => !hidden.has(i.group)), [long, near, hidden, step])
  const rows = useMemo(() => {
    const lasting = new Set(long), isBar = (i: TimelineItem) => !i.moment && lasting.has(i)
    return arrange(all.filter(isBar), all.filter((i) => !isBar(i)), step, size)
  }, [all, long, step, size])
  // the rows below the last one that is on the screen or next to it can't be scrolled to
  const block = width / step, at = Math.floor(left / block)
  const height = useMemo(() => all.reduce((y, i) => (i.to > (at - 0.5) * block && i.from < (at + 2.5) * block ? Math.max(y, rows.bottom.get(i.key) ?? 0) : y), 0), [all, rows, at, block])
  useLayoutEffect(() => {
    total.current = Math.max(1, rows.height)
    if (grip.current && scroller.current) scroller.current.scrollTop = grip.current.part * total.current - grip.current.y + HEAD + ABOVE
  }, [rows])

  useInSight(scroller, selected, 48, bottom)
  // what is opened is also brought in from the sides, as much of it as a name needs; with room for it, together
  // with all that belongs to it
  useEffect(() => {
    const own = selected && long.find((e) => e.key === selected)
    if (!own || hidden.has(own.group)) return
    const need = (i: TimelineItem) => {
      const [a, b] = i.moment ? strokeSpan(i, ppm, nameSteps(i, size)[0].width) : barSpan(i, ppm)
      return Math.min(width - 32, i.moment ? b - a : Math.min(b - a, 160))
    }
    const off = (i: TimelineItem) => {
      const a = (i.from - left) * ppm, b = Math.max(a + need(i), (i.to - left) * ppm)
      return a > width - need(i) - 8 ? a - (width - need(i) - 24) : b < need(i) + 8 ? b - need(i) - 24 : 0
    }
    const group = width < 600 ? [own] : long.filter((i) => i === own || (lit?.has(i.key) && !hidden.has(i.group)))
    if (!group.some(off)) return
    if (group.length === 1) return show(span({ left: left + off(own) / ppm, ppm }))
    const from = Math.min(...group.map((i) => i.from)), to = Math.max(...group.map((i) => i.to))
    const next = Math.min(ppm, (width - 48 - Math.max(...group.map(need))) / Math.max(DAY, to - from))
    // no further than needed
    show(span({ left: Math.min(from - 24 / next, Math.max(left, to - (width - 24) / next)), ppm: next }))
    // only when something else is opened or the room changes, not with every move
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, width])

  const x = (m: number) => (m - left) * ppm
  const seen = all.filter((i) => x(i.to) > -260 && x(i.from) < width + 40)
  const nowX = x(now), dim = (key: string) => (lit && !lit.has(key) ? 'opacity-30' : undefined)
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div ref={scroller} tabIndex={0} className="group/chart cal-noscrollbar relative h-full cursor-grab touch-pan-y overflow-x-hidden overflow-y-auto overscroll-contain outline-none active:cursor-grabbing">
      <div className="sticky top-0 z-10 bg-background">
        <TimelineAxis scale={scale} width={width} />
        {nowX > -40 && nowX < width + 40 && <span aria-hidden className="cal-breathe absolute -bottom-1 left-0 size-2 rounded-full bg-red-500" style={{ transform: `translateX(${nowX - 4}px)` }} />}
      </div>
      <div className="relative min-h-[calc(100%-2.75rem)] overflow-hidden transition-[height] duration-300 ease-(--cal-ease) group-data-stretching/chart:transition-none" style={{ height: ABOVE + height + bottom + 10 }}>
        <TimelineLines scale={scale} width={width} />
        {nowX > 0 && nowX < width && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-red-500" style={{ transform: `translateX(${nowX - 1}px)` }} />}
        {seen.map((i) => (
          <div key={i.key} className="cal-pop absolute inset-x-0 h-0 transition-[top] duration-300 ease-(--cal-ease) group-data-stretching/chart:transition-none" style={{ top: ABOVE + (rows.top.get(i.key) ?? 0) }}>
            {i.moment ? (
              <TimelineStroke item={i} scale={scale} size={size} face={face} detail={selected === i.key || lit?.has(i.key) ? 0 : rows.detail.get(i.key)} selected={selected === i.key} className={dim(i.key)} onClick={() => open(i.occurrence)} {...attributes?.(i.key)} />
            ) : (
              <TimelineBar item={i} scale={scale} width={width} size={size} face={face} selected={selected === i.key} className={dim(i.key)} onClick={() => open(i.occurrence)} {...attributes?.(i.key)} />
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

type Rows = { top: Map<string, number>; bottom: Map<string, number>; /** Which of its `nameSteps` a stroke has room for. */ detail: Map<string, number>; height: number }

/**
 * Gives every entry its row, whatever part of time is on the screen: so nothing moves while one goes
 * through time, and everything stands as far up as it can. Bars come first, by their beginning, each in the
 * highest row that is free by then. The strokes and single events fill the room that is left, with as much
 * of their names as fits.
 */
function arrange(bars: TimelineItem[], fill: TimelineItem[], ppm: number, size: RowSize): Rows {
  const lanes: { spans: [number, number][]; tall: boolean }[] = []
  const lane = new Map<string, number>(), detail = new Map<string, number>()
  const free = ([a, b]: [number, number], most: number) => {
    for (let l = 0; l < Math.min(most, lanes.length); l++) if (lanes[l].spans.every(([from, to]) => to + GAP <= a || b + GAP <= from)) return l
    return lanes.length < most ? lanes.push({ spans: [], tall: false }) - 1 : -1
  }
  const put = (i: TimelineItem, l: number, span: [number, number]) => {
    lanes[l].spans.push(span)
    lanes[l].tall ||= i.phases.length > 0
    lane.set(i.key, l)
  }
  const inOrder = (list: TimelineItem[]) => [...list].sort((a, b) => a.from - b.from || b.to - a.to || (a.key < b.key ? -1 : 1))
  for (const i of inOrder(bars)) {
    const span = barSpan(i, ppm)
    put(i, free(span, Infinity), span)
  }
  // names may open a few more rows, but no more than that
  const most = Math.max(lanes.length, STROKE_ROWS)
  for (const i of inOrder(fill)) {
    if (!i.moment) {
      const span = barSpan(i, ppm)
      put(i, free(span, Infinity), span)
      continue
    }
    const steps = nameSteps(i, size)
    let l = -1, step = 0
    for (; step <= steps.length && l < 0; step++) l = free(strokeSpan(i, ppm, steps[step]?.width ?? 0), most)
    // no room even for the bare stroke: then below all others
    if (l < 0) l = free(strokeSpan(i, ppm, 0), Infinity)
    detail.set(i.key, step - 1)
    put(i, l, strokeSpan(i, ppm, steps[step - 1]?.width ?? 0))
  }
  let y = 0
  const tops = lanes.map(({ tall }) => {
    const at = y
    y += size.bar + (tall ? PARTS : 0) + BETWEEN
    return at
  })
  const top = new Map([...lane].map(([key, l]) => [key, tops[l]])), bottom = new Map([...lane].map(([key, l]) => [key, tops[l + 1] ?? y]))
  return { top, bottom, detail, height: y }
}
