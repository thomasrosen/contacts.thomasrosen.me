import { useVirtualizer } from '@tanstack/react-virtual'
import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { cn } from '@/lib/utils'
import { useCalendar } from './calendar-context'
import { EventChip } from './event-chip'
import { useI18n } from './lib/i18n'
import { DAY, dayOf, isWeekend, monthStart, weekStart } from './lib/time'
import type { Occurrence } from './lib/types'
import { useGlideTo } from './lib/use-glide-to'
import { useDrag } from './lib/use-drag'
import { useSize } from './lib/use-size'
import { MonthWeek } from './month-week'

export type MonthViewHandle = { goTo: (day: number, smooth?: boolean) => void }
export type MonthViewProps = {
  /** Where it starts; later `ref.goTo` moves it. */
  day: number
  /** The first day of the month that is mostly seen. */
  onMonth?: (day: number) => void
  /** Room under the last week, for buttons that float there. */
  bottom?: number
  ref?: Ref<MonthViewHandle>
}

/** Weeks that can be reached to both sides. */
const REACH = 1040

/** Month after month without an end; an event can be carried to another day. */
export function MonthView({ className, ...props }: MonthViewProps & { className?: string }) {
  const { weekdayName } = useI18n()
  const frame = useRef<HTMLDivElement>(null)
  const { width, height } = useSize(frame)
  return (
    <div data-slot="month-view" className={cn('flex h-full min-w-0 flex-col', className)}>
      <div aria-hidden className="grid grid-cols-7 border-b pb-1 text-xs text-muted-foreground">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className={cn(width > 770 ? 'pr-3 text-right' : 'text-center', isWeekend(4 + i) && 'opacity-70')}>
            {weekdayName(i, width > 560 ? 'short' : 'narrow')}
          </span>
        ))}
      </div>
      <div ref={frame} className="min-h-0 flex-1">
        {width > 0 && <Weeks width={width} height={height} {...props} />}
      </div>
    </div>
  )
}

function Weeks({ width, height, day, onMonth, bottom = 0, ref }: MonthViewProps & { width: number; height: number }) {
  const { index, now, selected, open, openDay, create, move } = useCalendar()
  const scroller = useRef<HTMLDivElement>(null)
  // five to six weeks fit, but never so low that nothing can be read
  const row = Math.max(width > 770 ? 112 : 98, Math.floor(height / (height > 760 ? 6 : 5)))
  const [base] = useState(() => weekStart(dayOf(now)) - REACH * 7)
  const at = useCallback((d: number) => ((weekStart(d) - base) / 7) * row, [base, row])
  const top = useRef(day)
  const [month, setMonth] = useState(() => monthStart(day))
  /** The month of the first week that is mostly seen; the week with its first day belongs to it. */
  const monthNow = () => monthStart(base + Math.floor(((scroller.current?.scrollTop ?? 0) + row * 0.4) / row) * 7 + 6)
  const reported = useRef(month)
  const report = () => {
    const m = monthNow()
    if (reported.current !== m) onMonth?.((reported.current = m))
  }
  const { to: glideTo, gliding } = useGlideTo(scroller, report)

  const weeks = useVirtualizer({
    count: REACH * 2,
    getScrollElement: () => scroller.current,
    estimateSize: () => row,
    overscan: 3,
    initialOffset: () => at(day),
  })
  // another height: the same week stays on top
  useLayoutEffect(() => {
    weeks.measure()
    glideTo({ top: at(top.current) }, false)
  }, [weeks, at, glideTo])
  const goTo = useCallback(
    (d: number, smooth = true) => {
      const el = scroller.current
      if (!el) return
      const to = at(d), far = Math.abs(to - el.scrollTop) > el.clientHeight * 4
      glideTo({ top: to }, smooth && !far)
    },
    [at, glideTo],
  )
  useImperativeHandle(ref, () => ({ goTo }), [goTo])
  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    top.current = base + Math.round(el.scrollTop / row) * 7
    setMonth(monthNow())
    if (!gliding()) report()
  }

  const [carry, setCarry] = useState<{ o: Occurrence; x: number; y: number; from: number; to?: number } | null>(null)
  const dayAt = (e: { clientX: number; clientY: number }) => {
    const el = scroller.current!, r = el.getBoundingClientRect()
    if (e.clientY < r.top || e.clientY > r.bottom) return undefined
    return base + Math.floor((e.clientY - r.top + el.scrollTop) / row) * 7 + Math.max(0, Math.min(6, Math.floor(((e.clientX - r.left) / r.width) * 7)))
  }
  const drag = useDrag<Occurrence>({
    start: (o, e) => setCarry({ o, x: e.clientX, y: e.clientY, from: dayAt(e) ?? dayOf(o.start) }),
    move: (_, __, e) => setCarry((c) => c && { ...c, x: e.clientX, y: e.clientY, to: dayAt(e) }),
    end: (o, e) => {
      if (e && carry?.to !== undefined && carry.to !== carry.from) move?.(o, (carry.to - carry.from) * DAY, 0)
      setCarry(null)
    },
  })
  const grip = useMemo(() => (move ? (o: Occurrence) => drag(o) : undefined), [move]) // eslint-disable-line react-hooks/exhaustive-deps
  const onCreate = useMemo(() => create && ((d: number) => create(d * DAY + 12 * 60, d * DAY + 13 * 60)), [create])

  return (
    <div ref={scroller} onScroll={onScroll} className="cal-noscrollbar relative h-full overflow-y-auto overscroll-contain">
      <div className="relative" style={{ height: weeks.getTotalSize() + bottom }}>
        {weeks.getVirtualItems().map((v) => {
          const start = base + v.index * 7
          return (
            <div key={v.key} className="absolute inset-x-0" style={{ top: v.start }}>
              <Week start={start} height={row} width={width / 7} month={month} selected={selected} target={carry?.to !== undefined && carry.to >= start && carry.to < start + 7 ? carry.to : undefined} carried={carry?.o.key} onOpen={open} onDay={openDay} onCreate={onCreate} grip={grip} now={now} index={index} />
            </div>
          )
        })}
      </div>
      {carry && (
        <div className="pointer-events-none fixed top-0 left-0 z-50 w-32" style={{ transform: `translate(${carry.x - 24}px, ${carry.y - 14}px) rotate(-2deg)` }}>
          <EventChip o={carry.o} selected data-morph={undefined} className="h-6 text-xs shadow-xl" />
        </div>
      )}
    </div>
  )
}

/** One week with what the index knows of it; draws again only if something in it changed. */
function Week({ index, selected, carried, now, start, month, ...props }: Omit<React.ComponentProps<typeof MonthWeek>, 'list'> & { index: ReturnType<typeof useCalendar>['index'] }) {
  const list = useMemo(() => index.days(start, start + 6), [index, start])
  const mine = (key?: string) => (key && list.some((o) => o.key === key) ? key : undefined)
  return <MonthWeek {...props} start={start} list={list} month={month} now={now} selected={mine(selected)} carried={mine(carried)} />
}
