import { memo, useMemo, type CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import { EventBlock } from './event-block'
import { calColor } from './lib/color'
import { layoutDay, LOWEST } from './lib/layout'
import { DAY, dayOf, HOUR, isWeekend, minuteOfDay } from './lib/time'
import type { Occurrence } from './lib/types'
import { NowLine } from './now-line'

/** Moving an event, or one of its ends. */
export type GripMode = 'move' | 'start' | 'end'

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
  /** Key of the event that was just put down: it is there already, so it doesn't appear once more. */
  landed?: string
  onOpen?: (o: Occurrence) => void
  /** Makes blocks movable: spread onto each one, and onto the two dots of the open one. */
  grip?: (o: Occurrence, mode: GripMode) => object
  className?: string
}

/** Height of an hour as a CSS variable, so that zooming only changes this one. */
// eslint-disable-next-line react/only-export-components
export const hourVar = (px: number) => ({ '--hour': `${px}px` }) as CSSProperties
/** Minutes as a length. */
// eslint-disable-next-line react/only-export-components
export const hours = (min: number) => `calc(var(--hour) * ${+(min / HOUR).toFixed(4)})`

/** How far events that lie on others are set in, in px per step. */
const INSET = 9

/** The events of one day among its hours. One that begins later may lie on an earlier one; every title stays readable. */
export const DayColumn = memo(function DayColumn({ day, list, hourHeight, from = 0, to = 24, now, selected, carried, landed, onOpen, grip, className }: DayColumnProps) {
  const placed = useMemo(() => layoutDay(list, day, hourHeight), [list, day, hourHeight])
  const px = hourHeight / HOUR, offset = from * HOUR
  const isToday = dayOf(now) === day
  return (
    <div
      data-slot="day-column"
      data-day={day}
      className={cn('relative overflow-hidden', isWeekend(day) && 'bg-muted/40 dark:bg-white/[0.025]', className)}
      style={{
        height: hours((to - from) * HOUR),
        // the lines of the hours are drawn by the background: nothing to lay out
        backgroundImage: `linear-gradient(to bottom, color-mix(in oklab, var(--foreground) 9%, transparent) 1px, transparent 1px)`,
        backgroundSize: `100% var(--hour)`,
      }}
    >
      {placed.map(({ o, left, inset, right, top, bottom, clear }) => {
        if (bottom <= offset || top >= to * HOUR) return null
        const length = bottom - top
        const fade = (f: { before: number; after: number }) => Math.min((f.before + f.after) / length, 0.55)
        const startsHere = dayOf(o.start - o.fuzzyStart.before) === day, endsHere = o.end + o.fuzzyEnd.after <= (day + 1) * DAY
        const open = selected === o.key
        const at = `${+(left * 100).toFixed(3)}% + ${1 + inset * INSET}px`
        return (
          <div
            key={o.key}
            className={cn('absolute transition-[left,width,opacity] duration-300 ease-(--cal-ease)', landed !== o.key && 'cal-pop', open && 'z-[1]', carried === o.key && 'opacity-40')}
            style={{ top: hours(top - offset), height: `max(${LOWEST}px, calc(var(--hour) * ${+(length / HOUR).toFixed(4)} - 1px))`, left: `calc(${at})`, width: `calc(${+(right * 100).toFixed(3)}% - (${at}) - 2px)` }}
          >
            <EventBlock
              o={o}
              room={(Math.min(bottom, clear) - top) * px - 1}
              selected={open}
              past={o.end < now}
              fadeTop={startsHere ? fade(o.fuzzyStart) : 0}
              fadeBottom={endsHere ? fade(o.fuzzyEnd) : 0}
              indent={startsHere ? Math.min(o.fuzzyStart.before * 0.5 * px, length * px * 0.3) : 0}
              className={cn(!startsHere && 'rounded-t-none', !endsHere && 'rounded-b-none', grip && 'touch-manipulation select-none [-webkit-touch-callout:none]')}
              onClick={() => onOpen?.(o)}
              {...(grip?.(o, 'move') ?? {})}
            >
              {/* an open event is picked up at once; at its upper and lower edge the page still scrolls */}
              {open && grip && <span aria-hidden data-grab className="absolute inset-x-0 inset-y-2 touch-none" />}
            </EventBlock>
            {open && grip && !carried && (
              <>
                {startsHere && <Dot color={o.color} className="-top-3 -right-0.5" {...grip(o, 'start')} />}
                {endsHere && <Dot color={o.color} className="-bottom-3 -left-0.5" {...grip(o, 'end')} />}
              </>
            )}
          </div>
        )
      })}
      {isToday && minuteOfDay(now) >= offset && minuteOfDay(now) <= to * HOUR && <NowLine now={now} dot className="absolute inset-x-0 z-[3]" style={{ top: hours(minuteOfDay(now) - offset) }} />}
    </div>
  )
})

/** The dot at a corner of an open event: pulled, it changes when the event begins or ends. */
export function Dot({ color, className, ...props }: { color: string; className?: string }) {
  return (
    <span aria-hidden data-grab data-slot="event-grip" style={calColor(color)} className={cn('absolute z-[2] flex size-6 cursor-ns-resize touch-none items-center justify-center', className)} {...props}>
      <span className="cal-pop size-2.5 rounded-full bg-white shadow-sm ring-2 ring-(--cal)" />
    </span>
  )
}
