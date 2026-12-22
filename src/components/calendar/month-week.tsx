import { memo, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { DayNumber } from './day-number'
import { EventChip } from './event-chip'
import { EventSpan } from './event-span'
import { useI18n } from './lib/i18n'
import { isBar, layoutBars } from './lib/layout'
import { dateFrom, dayOf, isWeekend, weekNumber } from './lib/time'
import type { Occurrence } from './lib/types'
import { MoreCount } from './more-count'

const HEAD = 30

export type MonthWeekProps = {
  /** Monday */
  start: number
  list: Occurrence[]
  height: number
  /** Width of one day in px: decides what fits into an entry. */
  width: number
  now: number
  /** The month in focus (its first day); the days of others step back. */
  month?: number
  selected?: string
  /** Day over which an event is being carried, and that event. */
  target?: number
  carried?: string
  onOpen?: (o: Occurrence) => void
  onDay?: (day: number) => void
  onCreate?: (day: number) => void
  grip?: (o: Occurrence) => object
}

/**
 * One week of a month: numbers on top, bars and entries below, "+3" for what doesn't fit. A stronger
 * line steps around the first of a month, so months can follow each other without a gap.
 */
export const MonthWeek = memo(function MonthWeek({ start, list, height, width, now, month, selected, target, carried, onOpen, onDay, onCreate, grip }: MonthWeekProps) {
  const { t, longDay, month: monthName } = useI18n()
  const roomy = width > 110
  const lane = roomy ? 23 : 20
  const bars = useMemo(() => layoutBars(list, start, start + 6), [list, start])
  const rows = Math.max(1, Math.floor((height - HEAD - 2) / lane))
  const days = Array.from({ length: 7 }, (_, i) => start + i)
  // per day: how many rows are needed; where it is too many, the last row says how many more
  const need = days.map((d) => Math.max(0, ...bars.filter((b) => b.first <= d && b.last >= d).map((b) => b.lane + 1)))
  const full = (d: number) => need[d - start] > rows
  const visible = (b: (typeof bars)[number]) => {
    for (let d = b.first; d <= b.last; d++) if (b.lane >= (full(d) ? rows - 1 : rows)) return false
    return true
  }
  const hidden = days.map((d) => bars.filter((b) => b.first <= d && b.last >= d && !visible(b)).map((b) => b.o.color))
  const today = dayOf(now)
  const inMonth = (d: number) => month === undefined || (dateFrom(d).month === dateFrom(month).month && dateFrom(d).year === dateFrom(month).year)
  return (
    <div data-slot="month-week" className="relative grid grid-cols-7" style={{ height }}>
      {days.map((d, i) => {
        const { day } = dateFrom(d)
        return (
          <div
            key={d}
            data-day={d}
            onClick={(e) => e.target === e.currentTarget && (onCreate && roomy ? onCreate(d) : onDay?.(d))}
            className={cn(
              'relative min-w-0 border-t pt-0.5 transition-colors duration-300',
              day <= 7 ? 'border-foreground/25' : 'border-foreground/8',
              day === 1 && i > 0 && 'before:absolute before:inset-y-0 before:-left-px before:w-px before:bg-foreground/25',
              isWeekend(d) && 'bg-muted/40 dark:bg-white/[0.025]',
              target === d && 'bg-foreground/8',
            )}
          >
            <button type="button" aria-label={longDay(d)} onClick={() => onDay?.(d)} className={cn('flex w-full items-center gap-0.5 rounded-md text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset', roomy ? 'justify-end pr-1' : 'justify-center')}>
              {day === 1 && <span className={cn('-mr-1 text-xs font-semibold transition-colors duration-300', today === d && 'text-red-500')}>{monthName(d, 'short')}</span>}
              <DayNumber day={d} today={d === today} faded={!inMonth(d)} />
            </button>
            {i === 0 && <span className={cn('pointer-events-none absolute top-1 left-1 text-[10px] leading-none text-muted-foreground/70 tabular-nums', !roomy && 'top-0 -translate-y-1/2 bg-background pr-0.5')}>{t.week(weekNumber(d))}</span>}
            {hidden[i].length > 0 && <MoreCount colors={hidden[i]} onClick={() => onDay?.(d)} className={cn('absolute left-0.5 h-[1.5em]', !roomy && 'px-0.5')} style={{ top: HEAD + (rows - 1) * lane }} />}
          </div>
        )
      })}
      {bars.filter(visible).map((b) => {
        const past = b.o.end < now, open = selected === b.o.key
        const props = { o: b.o, selected: open, past, onClick: () => onOpen?.(b.o), ...(grip?.(b.o) ?? {}) }
        return (
          <div key={b.o.key} className={cn('cal-pop absolute px-px transition-[top,opacity] duration-300 ease-(--cal-ease)', roomy && 'px-0.5', carried === b.o.key && 'opacity-35', !inMonth(b.last) && !inMonth(b.first) && 'opacity-60')} style={{ top: HEAD + b.lane * lane, left: `${((b.first - start) / 7) * 100}%`, width: `${((b.last - b.first + 1) / 7) * 100}%` }}>
            {isBar(b.o) ? <EventSpan {...props} before={b.before} after={b.after} className={roomy ? 'text-xs' : undefined} /> : <EventChip {...props} time={roomy} className={roomy ? 'text-xs' : 'pr-0'} />}
          </div>
        )
      })}
    </div>
  )
})
