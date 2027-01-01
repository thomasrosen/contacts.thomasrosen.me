import { useMemo } from 'react'
import { useCalendar } from './calendar-context'
import { DayColumn, hourVar } from './day-column'
import { HourAxis } from './hour-axis'
import { EXCERPT_HOUR, hoursAround } from './lib/layout'
import { dayOf } from './lib/time'
import type { Occurrence } from './lib/types'

/** The hours around an event, to see what else is on. A tap on a neighbour opens it. */
export function DayExcerpt({ o, hourHeight = EXCERPT_HOUR }: { o: Occurrence; hourHeight?: number }) {
  const { index, now, open } = useCalendar()
  const day = dayOf(o.start)
  const list = useMemo(() => index.days(day), [index, day])
  const { from, to } = hoursAround(o)
  return (
    <div data-slot="day-excerpt" className="flex overflow-hidden py-1.5 pr-2" style={hourVar(hourHeight)}>
      <HourAxis hourHeight={hourHeight} from={from} to={to} className="w-13 shrink-0" />
      <DayColumn day={day} list={list} hourHeight={hourHeight} from={from} to={to} now={now} selected={o.key} onOpen={open} className="flex-1 bg-transparent" />
    </div>
  )
}
