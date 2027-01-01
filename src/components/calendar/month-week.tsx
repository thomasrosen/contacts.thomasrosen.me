import { memo, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { CalendarDot } from './calendar-dot'
import { DayNumber } from './day-number'
import { EventChip } from './event-chip'
import { EventSpan } from './event-span'
import { useI18n } from './lib/i18n'
import { isBar, layoutBars } from './lib/layout'
import { HEAD, laneHeight, monthDetail } from './lib/month-rows'
import { dayOf, isWeekend, weekNumber } from './lib/time'
import type { Occurrence } from './lib/types'
import { HELD } from './lib/use-hold'
import { MoreCount } from './more-count'

/** What a line with the time adds to an entry, in px. */
const TIME = 13

export type MonthWeekProps = {
  /** Monday */
  start: number
  /** The days of this week that belong to the month; the others stay empty. */
  first?: number
  last?: number
  list: Occurrence[]
  /** Height in px that the contents are chosen for: numbers, dots, or as many events as fit. */
  height: number
  /** Width of one day in px. */
  width: number
  now: number
  selected?: string
  /** Day over which an event is being carried, and that event. */
  target?: number
  carried?: string
  onOpen?: (o: Occurrence) => void
  onDay?: (day: number) => void
  onCreate?: (day: number) => void
  /** Spread onto each day: what a long press on it does, and the day that is held just now. */
  press?: (day: number) => object
  held?: number
  grip?: (o: Occurrence) => object
}

/**
 * One week of a month. The higher it is, the more it tells: only the numbers, a dot for each event, or
 * the events themselves, all-day ones first and each with its time as soon as there is room for all.
 */
export const MonthWeek = memo(function MonthWeek({ start, first = start, last = start + 6, list, height, width, now, selected, target, carried, onOpen, onDay, onCreate, press, held, grip }: MonthWeekProps) {
  const { t, longDay } = useI18n()
  const roomy = width > 110, lane = laneHeight(width), detail = monthDetail(height, lane)
  const bars = useMemo(() => layoutBars(list, first, last), [list, first, last])
  const days = Array.from({ length: last - first + 1 }, (_, i) => first + i)
  const rows = typeof detail === 'number' ? detail : 0
  // rows with entries that have a time get a second line for it, if then still everything fits
  const timed = new Set(bars.filter((b) => !b.o.allDay && !isBar(b.o)).map((b) => b.lane))
  const count = Math.max(0, ...bars.map((b) => b.lane + 1))
  const withTime = timed.size > 0 && count * lane + timed.size * TIME <= height - HEAD - 2
  const top = (l: number) => HEAD + l * lane + (withTime ? [...timed].filter((x) => x < l).length * TIME : 0)
  const on = (d: number) => bars.filter((b) => b.first <= d && b.last >= d)
  const today = dayOf(now)
  const left = (d: number) => `${(((d - start) / 7) * 100).toFixed(3)}%`
  return (
    <div data-slot="month-week" className="relative" style={{ height: `var(--row, ${height}px)` }}>
      {days.map((d) => {
        const all = rows || !detail ? [] : on(d), hidden = rows ? on(d).filter((b) => b.lane >= rows).length : 0
        return (
          <div
            key={d}
            data-day={d}
            onClick={(e) => e.target === e.currentTarget && (onCreate && rows && roomy ? onCreate(d) : onDay?.(d))}
            {...press?.(d)}
            className={cn('absolute inset-y-0 border-t border-foreground/10 pt-0.5 transition-colors duration-300', isWeekend(d) && 'bg-muted/40 dark:bg-white/[0.025]', target === d && 'bg-foreground/8', held === d && HELD)}
            style={{ left: left(d), width: `${100 / 7}%` }}
          >
            <button type="button" aria-label={longDay(d)} onClick={() => onDay?.(d)} className="flex w-full flex-col items-center rounded-md text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
              <DayNumber day={d} today={d === today} />
              {detail === 'dots' && (
                <span className="cal-pop flex h-1.5 gap-0.5">
                  {all.slice(0, roomy ? 12 : 5).map((b) => (
                    <CalendarDot key={b.o.key} color={b.o.color} className="size-1.5 border-0" />
                  ))}
                </span>
              )}
            </button>
            {hidden > 0 && <MoreCount count={hidden} onClick={() => onDay?.(d)} className={cn('absolute right-0', roomy ? 'top-1.5' : 'top-0 px-0.5 text-3xs')} />}
          </div>
        )
      })}
      <div className="pointer-events-none absolute inset-0 overflow-hidden [&>*]:pointer-events-auto">
      {bars
        .filter((b) => b.lane < rows)
        .map((b) => {
          const held = grip && ((g) => (Object.keys(g).length ? g : undefined))(grip(b.o)), past = b.o.end < now, open = selected === b.o.key
          const props = { o: b.o, selected: open, past, onClick: () => onOpen?.(b.o), ...(held ? { ...held, 'data-no-pick': true } : {}) }
          const look = cn(roomy && 'text-xs', grip && 'touch-manipulation select-none [-webkit-touch-callout:none]')
          return (
            <div key={b.o.key} className={cn('cal-pop absolute px-px transition-[top,opacity] duration-300 ease-(--cal-ease)', carried === b.o.key && 'opacity-40')} style={{ top: top(b.lane), left: left(b.first), width: `${((b.last - b.first + 1) / 7) * 100}%` }}>
              {isBar(b.o) ? <EventSpan {...props} before={b.before} after={b.after} className={look} /> : <EventChip {...props} before={b.before} after={b.after} time={withTime} className={look} />}
            </div>
          )
        })}
      </div>
      {/* the week's number stands on the line, out of the way of what is in the day */}
      <span className="pointer-events-none absolute -top-px h-px" style={{ left: left(first) }}>
        <span className="absolute -translate-y-1/2 bg-background pr-1 text-3xs leading-none whitespace-nowrap text-muted-foreground/70 tabular-nums">{t.week(weekNumber(start))}</span>
      </span>
    </div>
  )
})
