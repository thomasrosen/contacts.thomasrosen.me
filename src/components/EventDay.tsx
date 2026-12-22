import { useMemo, useState } from 'react'
import { useApp } from '@/context'
import { eventPlace, eventsOnDay, parseHours, splitWhen, type EventInfo } from '@/model/events'
import { CalendarContext, type CalendarState } from './calendar/calendar-context'
import { DayExcerpt } from './calendar/day-excerpt'
import { createI18n, en, I18nContext } from './calendar/lib/i18n'
import { HOUR, minutesFrom, nowMinutes } from './calendar/lib/time'
import type { Occurrence } from './calendar/lib/types'
import { Group } from './Grouped'

/** One colour for all as long as there are no calendars. */
const COLOR = '#2962FF'
const GERMAN = createI18n('de-DE', { ...en, now: 'Jetzt', allDay: 'ganztägig', repeats: 'Wiederholt sich' })

/** Beside a time only hours count; days or years may still be noted from before it was given. */
const hoursOff = (approx: string) => {
  const { earlier, later } = parseHours(approx)
  return { before: earlier * HOUR, after: later * HOUR }
}

/** An event as the calendar components know it; only for those with a time of day. */
function occurrenceOf(e: EventInfo): Occurrence {
  const start = minutesFrom(e.start), end = splitWhen(e.end).time ? Math.max(start + 5, minutesFrom(e.end)) : undefined
  return {
    key: e.id,
    event: { id: e.id, calendar: '', title: e.title, start: e.start, end: end ? e.end : undefined, place: eventPlace(e.t) ? { name: eventPlace(e.t) } : undefined },
    color: COLOR,
    allDay: false,
    recurring: false,
    start,
    end: end ?? start + HOUR,
    fuzzyStart: hoursOff(e.startApprox),
    // without an end the block runs out
    fuzzyEnd: end ? hoursOff(e.endApprox) : { before: HOUR / 2, after: HOUR / 2 },
  }
}

/** The hours around an event with what else takes place then. A tap on another one opens it. */
export function EventDay({ event }: { event: EventInfo }) {
  const { doc, select } = useApp()
  const [now] = useState(nowMinutes)
  const { date, time } = splitWhen(event.start)
  const others = time ? eventsOnDay(doc, date) : []
  // drawn again only if one of them has changed
  const known = JSON.stringify(others.map((e) => [e.id, e.title, e.start, e.end, e.startApprox, e.endApprox, eventPlace(e.t)]))
  const state = useMemo((): CalendarState => {
    const list = others.map(occurrenceOf)
    return { index: { days: () => list }, sources: [], now, selected: event.id, open: (o) => o.key !== event.id && select({ kind: 'event', id: o.key }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known, now, event.id, select])
  const o = time && state.index.days(0).find((x) => x.key === event.id)
  if (!o) return null
  return (
    <Group title="An dem Tag">
      <I18nContext value={GERMAN}>
        <CalendarContext value={state}>
          <DayExcerpt o={o} />
        </CalendarContext>
      </I18nContext>
    </Group>
  )
}
