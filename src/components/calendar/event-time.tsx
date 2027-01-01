import { cn } from '@/lib/utils'
import { clock, DAY, dayOf } from './lib/time'
import { useI18n } from './lib/i18n'
import type { Fuzzy, Occurrence } from './lib/types'

/** Hours as "±1", "+2" or "−1/+2" behind a time; longer spans are left to the detail view. */
function off({ before, after }: Fuzzy, number: (x: number) => string) {
  const h = (min: number) => number(min / 60)
  if (!before && !after) return ''
  if (before === after) return `±${h(after)}`
  return [before && `−${h(before)}`, after && `+${h(after)}`].filter(Boolean).join('/')
}

/** When an event takes place, as short as it can be said (an end only if it is known): "19:00–23:00", "21:00±1–03:00", "all-day"; without its `start`, on a later day, "–03:00". */
export function EventTime({ o, start = true, end = true, className }: { o: Occurrence; start?: boolean; end?: boolean; className?: string }) {
  const { t, number } = useI18n()
  if (o.allDay) return <span data-slot="event-time" className={className}>{t.allDay}</span>
  const a = off(o.fuzzyStart, number), b = off(o.fuzzyEnd, number)
  const night = dayOf(o.end) > dayOf(o.start) && o.end - o.start < DAY
  return (
    <time data-slot="event-time" className={cn('whitespace-nowrap tabular-nums', className)}>
      {start && clock(o.start)}
      {start && a && <small className="ml-0.5 opacity-70">{a}</small>}
      {end && o.event.end && (
        <>
          –{clock(o.end)}
          {b && <small className="ml-0.5 opacity-70">{b}</small>}
          {start && night && <small className="ml-0.5 align-super text-[0.7em] opacity-70">+1</small>}
        </>
      )}
    </time>
  )
}
