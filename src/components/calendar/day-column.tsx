import { memo, useMemo } from 'react'
import { cn } from '@/lib/utils'
import { EventBlock } from './event-block'
import { layoutDay } from './lib/layout'
import { DAY, dayOf, HOUR, isWeekend, minuteOfDay } from './lib/time'
import type { Occurrence } from './lib/types'
import { NowLine } from './now-line'

export type DayColumnProps = {
  day: number
  list: Occurrence[]
  hourHeight: number
  /** Only the hours from … to; the whole day without them. */
  from?: number
  to?: number
  now: number
  selected?: string
  /** Key of the event that is being carried; only its shadow stays. */
  carried?: string
  onOpen?: (o: Occurrence) => void
  /** Makes blocks movable: spread onto each one. */
  grip?: (o: Occurrence, mode: 'move' | 'resize') => object
  className?: string
}

/** The events of one day among its hours; what overlaps stands side by side. */
export const DayColumn = memo(function DayColumn({ day, list, hourHeight, from = 0, to = 24, now, selected, carried, onOpen, grip, className }: DayColumnProps) {
  const placed = useMemo(() => layoutDay(list, day), [list, day])
  const px = hourHeight / HOUR, offset = from * HOUR
  const isToday = dayOf(now) === day
  return (
    <div
      data-slot="day-column"
      data-day={day}
      className={cn('relative overflow-hidden', isWeekend(day) && 'bg-muted/40 dark:bg-white/[0.025]', className)}
      style={{
        height: (to - from) * hourHeight,
        // the lines of the hours are drawn by the background: nothing to lay out
        backgroundImage: `linear-gradient(to bottom, color-mix(in oklab, var(--foreground) 9%, transparent) 1px, transparent 1px)`,
        backgroundSize: `100% ${hourHeight}px`,
      }}
    >
      {placed.map(({ o, column, columns, span, top, bottom }) => {
        const y = (top - offset) * px, height = (bottom - top) * px - 1
        if (y + height < 0 || y > (to - from) * hourHeight) return null
        const fade = (f: { before: number; after: number }) => Math.min(((f.before + f.after) * px), height * 0.55)
        const startsHere = dayOf(o.start - o.fuzzyStart.before) === day, endsHere = o.end + o.fuzzyEnd.after <= (day + 1) * DAY
        const open = selected === o.key
        return (
          <div
            key={o.key}
            className={cn('cal-pop absolute transition-[left,width,opacity] duration-300 ease-(--cal-ease)', open && 'z-[1]', carried === o.key && 'opacity-35')}
            style={{ top: y, height, left: `calc(${(column / columns) * 100}% + 1px)`, width: `calc(${(span / columns) * 100}% - 3px)` }}
          >
            <EventBlock
              o={o}
              height={height}
              selected={open}
              past={o.end < now}
              fadeTop={startsHere ? fade(o.fuzzyStart) : 0}
              fadeBottom={endsHere ? fade(o.fuzzyEnd) : 0}
              className={cn(!startsHere && 'rounded-t-none', !endsHere && 'rounded-b-none', grip && 'touch-manipulation select-none')}
              onClick={() => onOpen?.(o)}
              {...(grip?.(o, 'move') ?? {})}
            />
            {grip && endsHere && !o.fuzzyEnd.after && (
              <span className={cn('absolute inset-x-2 -bottom-1 z-[2] flex h-2.5 cursor-ns-resize items-center justify-center opacity-0 transition-opacity duration-200 hover:opacity-100', open && 'opacity-100')} {...grip(o, 'resize')}>
                <span className="h-1 w-6 rounded-full bg-foreground/50 ring-2 ring-background" />
              </span>
            )}
          </div>
        )
      })}
      {isToday && minuteOfDay(now) >= offset && minuteOfDay(now) <= to * HOUR && <NowLine now={now} dot className="absolute inset-x-0 z-[3]" style={{ top: (minuteOfDay(now) - offset) * px }} />}
    </div>
  )
})
