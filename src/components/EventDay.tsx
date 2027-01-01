import { tr } from '@/i18n'
import { useMemo, useState } from 'react'
import { useApp } from '@/context'
import { allSubEvents, eventPlace, eventsOnDay, splitWhen, type EventInfo } from '@/model/events'
import { CalendarContext, type CalendarState } from './calendar/calendar-context'
import { DayExcerpt } from './calendar/day-excerpt'
import { I18nContext } from './calendar/lib/i18n'
import { hasNeighbours } from './calendar/lib/layout'
import { nowMinutes } from './calendar/lib/time'
import { CALENDAR_TEXTS } from './calendarTexts'
import { occurrenceOf } from './eventOccurrence'
import { Group } from './Grouped'

/** The hours around an event with what else takes place then; nothing without anything else. A tap on another one opens it. */
export function EventDay({ event }: { event: EventInfo }) {
  const { doc, select } = useApp()
  const [now] = useState(nowMinutes)
  const { date, time } = splitWhen(event.start)
  // its parts have their own program
  const parts = new Set(allSubEvents(doc, event.id).map((e) => e.id))
  const others = time ? eventsOnDay(doc, date).filter((e) => !parts.has(e.id)) : []
  // drawn again only if one of them has changed
  const known = JSON.stringify(others.map((e) => [e.id, e.title, e.start, e.end, e.startApprox, e.endApprox, eventPlace(e.t)]))
  const state = useMemo((): CalendarState => {
    const list = others.flatMap((e) => occurrenceOf(e) ?? [])
    return { index: { days: () => list }, sources: [], now, selected: event.id, open: (o) => o.key !== event.id && select({ kind: 'event', id: o.key }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known, now, event.id, select])
  const list = state.index.days(0), o = list.find((x) => x.key === event.id)
  if (!o || !hasNeighbours(o, list)) return null
  return (
    <Group title={tr('eventDay.title')}>
      <I18nContext value={CALENDAR_TEXTS}>
        <CalendarContext value={state}>
          <DayExcerpt o={o} />
        </CalendarContext>
      </I18nContext>
    </Group>
  )
}
