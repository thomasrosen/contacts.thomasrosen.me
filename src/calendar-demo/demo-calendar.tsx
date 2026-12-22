import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { CalendarContext, type CalendarState } from '@/components/calendar/calendar-context'
import { OccurrenceIndex } from '@/components/calendar/lib/recurrence'
import { DAY, dayFrom, dayOf, isoDay, isoMinutes, nowMinutes } from '@/components/calendar/lib/time'
import type { CalendarEvent, CalendarSource, Occurrence } from '@/components/calendar/lib/types'

/** Moves on once a minute. */
export function useNow() {
  const [now, setNow] = useState(nowMinutes)
  useEffect(() => {
    const t = setInterval(() => setNow(nowMinutes()), 10_000)
    return () => clearInterval(t)
  }, [])
  return now
}

const shift = (iso: string, by: number) => (iso.length > 10 ? isoMinutes(dayFrom(iso) * DAY + Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16)) + by) : isoDay(dayFrom(iso) + Math.round(by / DAY)))

/** Events that live only as long as the page is open. */
export function useDemoEvents(initial: CalendarEvent[]) {
  const [events, setEvents] = useState(initial)
  const update = useCallback((id: string, change: Partial<CalendarEvent>) => setEvents((list) => list.map((e) => (e.id === id ? { ...e, ...change } : e))), [])
  const remove = useCallback((id: string) => setEvents((list) => list.filter((e) => e.id !== id)), [])
  const add = useCallback((e: CalendarEvent) => setEvents((list) => [...list, e]), [])
  /** One date of a series that is moved becomes an event of its own. Returns the key it then has. */
  const move = useCallback((o: Occurrence, by: number, longer: number) => {
    const e = o.event
    if (!e.rrule) {
      setEvents((list) => list.map((x) => (x.id === e.id ? { ...x, start: shift(x.start, by), end: shift(x.end ?? x.start, by + longer) } : x)))
      return o.key
    }
    const id = `${e.id}-${o.start}`
    const single: CalendarEvent = { ...e, id, rrule: undefined, exdates: undefined, start: o.allDay ? isoDay(dayOf(o.start + by)) : isoMinutes(o.start + by), end: o.allDay ? isoDay(dayOf(o.end + by + longer) - 1) : isoMinutes(o.end + by + longer) }
    setEvents((list) => [...list.map((x) => (x.id === e.id ? { ...x, exdates: [...(x.exdates ?? []), isoDay(dayOf(o.start))] } : x)), single])
    return id
  }, [])
  return { events, setEvents, update, remove, add, move }
}

/** A calendar around an example, in which events can be opened and moved. */
export function DemoCalendar({ events: initial, sources, children }: { events: CalendarEvent[]; sources: CalendarSource[]; children: ReactNode }) {
  const now = useNow()
  const { events, move } = useDemoEvents(initial)
  const [selected, setSelected] = useState<string>()
  const index = useMemo(() => new OccurrenceIndex(events, sources), [events, sources])
  const value = useMemo<CalendarState>(
    () => ({ index, sources, now, selected, open: (o) => setSelected((s) => (s === o.key ? undefined : o.key)), move: (o, by, longer) => setSelected(move(o, by, longer)) }),
    [index, sources, now, selected, move],
  )
  return <CalendarContext value={value}>{children}</CalendarContext>
}
