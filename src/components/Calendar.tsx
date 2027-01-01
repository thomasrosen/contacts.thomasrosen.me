import { GlassButton } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { createEvent, eventOf, isEmptyEvent, shiftEvent } from '@/model/events'
import { whenText } from '@/model/factWhen'
import { getThing, softDeleteThing } from '@/model/ops'
import { setEventType, setYearly, type AnyHoliday } from '@/model/ownHolidays'
import { useUi, type CalendarMode } from '@/state/ui'
import { CalendarContext, type CalendarState } from './calendar/calendar-context'
import { DateNav, DateTitle } from './calendar/date-nav'
import { DaysView } from './calendar/days-view'
import { I18nContext } from './calendar/lib/i18n'
import { morph } from './calendar/lib/motion'
import { addMonths, dayFrom, dayOf, isoDay, isoMinutes, monthStart, nowMinutes, weekStart } from './calendar/lib/time'
import type { Occurrence } from './calendar/lib/types'
import { useSize } from './calendar/lib/use-size'
import { MonthView } from './calendar/month-view'
import { ViewSwitch, type CalendarView } from './calendar/view-switch'
import { CalendarFilter } from './CalendarFilter'
import { CALENDAR_TEXTS } from './calendarTexts'
import { CalendarItems } from './calendarItems'
import { dayIn, goCalendar, periodOf, periodTitle, turnCalendar } from './calendarPlace'
import { Events } from './Events'
import { FactSheet } from './facts/FactSheet'
import { HolidaySheet } from './HolidaySheet'
import { Past } from './Past'
import { useAllPicks } from './picks'
import { TimePicker } from './TimePicker'

/** Moves on once a minute. */
function useNow() {
  const [now, setNow] = useState(nowMinutes)
  useEffect(() => {
    const t = setInterval(() => setNow(nowMinutes()), 10_000)
    return () => clearInterval(t)
  }, [])
  return now
}

/** The calendar: a month, a week or a day, all events as a list, or a look back at any time. */
export function Calendar() {
  const { doc, user, select, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 300 })
  const place = useUi((u) => u.calendar), hidden = useUi((u) => u.eventsHidden), holidays = useUi((u) => u.holidays), page = useUi((u) => u.page), panel = useUi((u) => u.history)
  const now = useNow(), today = dayOf(now), day = dayFrom(dayIn(place)), { mode } = place

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const items = useMemo(() => new CalendarItems(doc, filter, hidden, holidays), [doc, version, filter, hidden, holidays])

  // ---------------------------------------------------------------- moving through time
  const frame = useRef<HTMLDivElement>(null)
  const { width: room } = useSize(frame)
  const narrow = room < 700
  const days = mode === 'day' ? 1 : narrow ? Math.max(2, Math.floor(room / 160)) : 7
  // the months go on without an end: all of them; else what is on these days
  const box = useRef<HTMLDivElement>(null)
  useAllPicks(box, () => (mode === 'month' ? items.picks() : [...new Set(items.days(days === 7 ? weekStart(day) : day, (days === 7 ? weekStart(day) : day) + days - 1).flatMap((o) => o.event.pick ?? []))]))
  const grid = useRef<{ goTo: (day: number, smooth?: boolean) => void; zoom: (factor: number) => void }>(null)
  /** How far the views were zoomed; they come back like that. */
  const zoomed = useRef<{ hour?: number; row?: number }>({})
  /** The day the grid itself came to rest at; another one was asked for from outside, and it goes there. */
  const rested = useRef(day)
  const settle = useCallback((d: number) => {
    rested.current = d
    turnCalendar(isoDay(d))
  }, [])
  const onMonth = useCallback((m: number) => {
    if (monthStart(rested.current) !== m) settle(m)
  }, [settle])
  useEffect(() => {
    if (rested.current === day) return
    rested.current = day
    grid.current?.goTo(day)
  }, [day])
  const goTo = (d: number) => {
    settle(d)
    grid.current?.goTo(d)
  }
  const step = (by: -1 | 1) => goTo(mode === 'month' ? addMonths(monthStart(day), by) : days === 7 ? weekStart(day) + by * 7 : day + by * days)
  const shown = mode === 'month' ? [monthStart(day), addMonths(monthStart(day), 1)] : days === 7 ? [weekStart(day), weekStart(day) + 7] : [day, day + days]
  const seesToday = shown[0] <= today && today < shown[1]
  const show = (to: CalendarMode, d?: number) => {
    // clicked: the arrow keys are for the days again, not for the switch
    const el = document.activeElement
    if (el instanceof HTMLElement && !el.matches(':focus-visible')) el.blur()
    morph(() => {
      // a view that holds today leads on to today, not to the first of its days
      const next = d ?? (seesToday && mode !== 'past' ? today : day)
      rested.current = next
      goCalendar({ mode: to, day: isoDay(next), ...(to === 'past' && mode !== 'past' && mode !== 'list' ? { span: mode } : {}) })
    })
  }
  const showRef = useRef(show)
  useEffect(() => void (showRef.current = show))

  // ---------------------------------------------------------------- opening, moving and adding
  const [facts, setFacts] = useState<{ title: string; ids: string[] }>()
  const [holiday, setHoliday] = useState<AnyHoliday>()
  const open = useCallback(
    (o: Occurrence) => {
      const item = items.item(o)
      if (item?.kind === 'event') select({ kind: 'event', id: item.id })
      else if (item?.kind === 'day') {
        const [a, b] = item.day.who
        select(b ? { kind: 'pair', a, b } : { kind: 'things', ids: [a] })
      } else if (item?.kind === 'fact') setFacts({ title: whenText({ start: item.fact.start || item.fact.end, end: item.fact.end || item.fact.start }), ids: [item.fact.id] })
      else if (item) setHoliday(item.holiday)
    },
    [items, select],
  )
  /** An event that was begun here; without anything in it, it is given up once it is closed. */
  const [begun, setBegun] = useState('')
  useEffect(() => {
    if (!begun || [page, ...panel].some((s) => s?.kind === 'event' && s.id === begun)) return
    if (isEmptyEvent(getThing(doc, begun))) softDeleteThing(doc, user, begun)
    setBegun('')
  }, [begun, page, panel, doc, user])
  const begin = useCallback(
    (start: string, end: string) => {
      const id = createEvent(doc, user, undefined, { start, end })
      select({ kind: 'event', id })
      setBegun(id)
    },
    [doc, user, select],
  )
  const create = useCallback((start: number, end: number) => begin(isoMinutes(start), isoMinutes(end)), [begin])
  const createDay = useCallback((d: number) => begin(isoDay(d), ''), [begin])
  const addHoliday = () => {
    const id = createEvent(doc, user, undefined, { start: isoDay(day), end: '' }), t = getThing(doc, id)!
    setEventType(doc, user, t, 'holiday')
    setYearly(doc, user, t, true)
    select({ kind: 'event', id })
    setBegun(id)
  }
  const state = useMemo<CalendarState>(
    () => ({
      index: items,
      sources: [],
      now,
      open,
      movable: (o) => {
        const item = items.item(o)
        return item?.kind === 'event' && item.movable
      },
      move: (o, by, longer) => {
        const t = getThing(doc, o.event.id)
        if (t) shiftEvent(doc, user, eventOf(o.event.id, t), by, longer)
      },
      // in a month a tap leads to the day, and there one draws where it is to be
      create: mode === 'month' ? undefined : create,
      createDay,
      notes: items.notes(),
      openNotes: (m) => setFacts({ title: periodTitle(periodOf('month', isoDay(m))), ids: (items.notes().get(m) ?? []).map((n) => n.key) }),
      openDay: (d) => showRef.current('day', d),
    }),
    [items, now, open, create, createDay, doc, user, mode],
  )

  const isGrid = mode === 'month' || mode === 'week' || mode === 'day'
  useEffect(() => {
    if (!isGrid || page) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || useUi.getState().openPhoto || el.closest('input,textarea,[contenteditable],[role=menu],[role=dialog],[role=spinbutton],[role=grid],[role=radiogroup]')) return
      if (e.key === 't') goTo(today)
      else if (e.key === '+' || e.key === '=' || e.key === '-') grid.current?.zoom(e.key === '-' ? 1 / 1.3 : 1.3)
      else if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'ArrowRight') step(1)
      else return
      e.preventDefault()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  // ---------------------------------------------------------------- the page
  const week: CalendarView = narrow ? 'days' : 'week'
  const views = (
    <>
      <CalendarFilter onAdd={addHoliday} />
      <ViewSwitch
        views={['month', week, 'day', 'list', 'past']}
        view={mode === 'week' ? week : mode}
        onView={(v) => show(v === 'days' ? 'week' : (v as CalendarMode))}
        menu={room < 980}
        iconOnly={narrow}
        className={cn(room < 980 && 'h-(--ctl)', narrow && 'size-(--ctl)')}
      />
    </>
  )
  // the search stands there
  const bottom = 88
  return (
    <I18nContext value={CALENDAR_TEXTS}>
      <CalendarContext value={state}>
        {holiday && <HolidaySheet key={holiday.id} holiday={holiday} onClose={() => setHoliday(undefined)} />}
        {facts && <FactSheet {...facts} onClose={() => setFacts(undefined)} />}
        {mode === 'list' ? (
          <Events views={views} />
        ) : mode === 'past' ? (
          <Past views={views} onHoliday={setHoliday} />
        ) : (
          <div ref={box} className="absolute inset-0 bg-(--ground) pr-(--pane-r) pl-(--pane-l)">
            <h1 className="sr-only">{tr('common.calendar')}</h1>
            <div className="h-full pr-(--safe-r) pl-(--safe-l)" style={{ paddingTop: 'calc(var(--toolbar-top) + var(--ctl) + 0.5rem)' } as CSSProperties}>
              {/* keyed by kind: views of the same kind change in place */}
              {mode === 'month' ? (
                <MonthView key="month" ref={grid} day={day} onMonth={onMonth} row={zoomed.current.row} onRow={(px) => (zoomed.current.row = px)} bottom={bottom} />
              ) : (
                room > 0 && <DaysView key={days} ref={grid} days={days} day={day} onDay={settle} strip={mode === 'day'} hourHeight={zoomed.current.hour} onHourHeight={(px) => (zoomed.current.hour = px)} bottom={bottom} />
              )}
            </div>
            <div className="pointer-events-none absolute top-(--toolbar-top) right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--row-l,var(--edge-l)))] z-10 flex items-center gap-2 [&>*]:pointer-events-auto">
              <DateTitle day={day} onDay={goTo} className="h-(--ctl)" picker={(pick) => <TimePicker span={mode} day={isoDay(day)} onPick={(iso) => pick(dayFrom(iso))} />} />
              {!narrow && <DateNav here={seesToday} onStep={step} onToday={() => goTo(today)} />}
              <span className="pointer-events-none! flex-1" />
              {narrow && (
                <GlassButton className={cn('h-(--ctl) px-4 text-base font-medium', !seesToday && 'text-red-500')} onClick={() => goTo(today)}>
                  {tr('common.today')}
                </GlassButton>
              )}
              {views}
            </div>
          </div>
        )}
        {/* measures the room between the panes for all of them */}
        <div aria-hidden className="pointer-events-none invisible absolute inset-0 pr-(--pane-r) pl-(--pane-l)">
          <div ref={frame} className="h-full" />
        </div>
      </CalendarContext>
    </I18nContext>
  )
}
