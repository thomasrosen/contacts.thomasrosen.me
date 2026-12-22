import { useMemo } from 'react'
import { useCalendar } from './calendar-context'
import { DayColumn, hourVar } from './day-column'
import { HourAxis } from './hour-axis'
import { DAY, dayOf, HOUR } from './lib/time'
import type { Occurrence } from './lib/types'

/** The hours around an event, to see what else is on. A tap on a neighbour opens it. */
export function DayExcerpt({ o, hourHeight = 44 }: { o: Occurrence; hourHeight?: number }) {
  const { index, now, open } = useCalendar()
  const day = dayOf(o.start)
  const list = useMemo(() => index.days(day), [index, day])
  // an hour before and after, never more than eight hours in all
  const from = Math.max(0, Math.floor((o.start - o.fuzzyStart.before - day * DAY) / HOUR) - 1)
  const to = Math.min(24, Math.max(from + 4, Math.min(from + 8, Math.ceil((o.end + o.fuzzyEnd.after - day * DAY) / HOUR) + 1)))
  return (
    <div data-slot="day-excerpt" className="flex overflow-hidden py-1.5 pr-2" style={hourVar(hourHeight)}>
      <HourAxis hourHeight={hourHeight} from={from} to={to} className="w-13 shrink-0" />
      <DayColumn day={day} list={list} hourHeight={hourHeight} from={from} to={to} now={now} selected={o.key} onOpen={open} className="flex-1 bg-transparent" />
    </div>
  )
}
