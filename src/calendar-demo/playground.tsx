import { Blocks, CalendarCheck, PanelLeft, Pencil, Plus } from '@/components/icons'
import { AnimatePresence, motion } from 'motion/react'
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import '../components/calendar/calendar.css'
import { AgendaView, type AgendaViewHandle } from '@/components/calendar/agenda-view'
import { CalendarContext, type CalendarState } from '@/components/calendar/calendar-context'
import { CalendarPicker } from '@/components/calendar/calendar-picker'
import { DateNav, DateTitle } from '@/components/calendar/date-nav'
import { DaysView } from '@/components/calendar/days-view'
import { EventDetail } from '@/components/calendar/event-detail'
import { EventForm } from '@/components/calendar/event-form'
import { useI18n } from '@/components/calendar/lib/i18n'
import { morph, spring } from '@/components/calendar/lib/motion'
import { expand, OccurrenceIndex } from '@/components/calendar/lib/recurrence'
import { addMonths, DAY, dayOf, HOUR, isoDay, isoMinutes, monthStart, weekStart } from '@/components/calendar/lib/time'
import { timelineItem } from '@/components/calendar/lib/timeline'
import type { CalendarEvent, Occurrence } from '@/components/calendar/lib/types'
import { useFixedPage } from '@/components/calendar/lib/use-pinch'
import { useSize } from '@/components/calendar/lib/use-size'
import { MiniMonth } from '@/components/calendar/mini-month'
import { MonthView } from '@/components/calendar/month-view'
import { RepeatEditor } from '@/components/calendar/repeat-editor'
import { SearchField } from '@/components/calendar/search-field'
import { Segmented } from '@/components/calendar/segmented'
import { SHEET, SidePanel } from '@/components/calendar/side-panel'
import { Timeline, type TimelineHandle } from '@/components/calendar/timeline'
import { TimelineLegend } from '@/components/calendar/timeline-legend'
import { TimelineZoom } from '@/components/calendar/timeline-zoom'
import { ViewSwitch, type CalendarView } from '@/components/calendar/view-switch'
import { Group } from '@/components/Grouped'
import { Button } from '@/components/ui/button'
import { useCompact } from '@/hooks/useCompact'
import { cn } from '@/lib/utils'
import { AMOUNTS, eventsFor, lifeFor, type Amount } from './amounts'
import { PEOPLE, SOURCES } from './data'
import { useDemoEvents, useNow } from './demo-calendar'
import { DemoMap } from './demo-map'
import { GROUPS } from './life'

type Page = 'detail' | 'edit' | 'repeat' | 'calendars'
/** What the panel shows. `start` tells the dates of a series apart. */
type Open = { page: Page; id?: string; start?: number; fresh?: boolean }

const float = 'bg-sidebar text-sidebar-foreground shadow-lg'
const TOP = 'calc(var(--edge-t) + 3.75rem)'

function Playground() {
  const { t } = useI18n()
  // zooming is for the calendar itself, never for the page around it
  useFixedPage()
  const now = useNow(), today = dayOf(now)
  const compact = useCompact()
  const [amount, setAmount] = useState<Amount>('normal')
  const { events, setEvents, update, remove, add, move } = useDemoEvents(eventsFor('normal'))
  const life = useMemo(() => lifeFor(amount), [amount])
  const groups = useMemo(() => GROUPS.filter((g) => life.some((e) => e.calendar === g.id)), [life])
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  const [view, setView] = useState<CalendarView>(() => (compact ? 'month' : 'week'))
  const [day, setDay] = useState(today)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<Open | null>(null)
  const [sidebar, setSidebar] = useState(() => innerWidth >= 1280)

  const index = useMemo(
    () => new OccurrenceIndex(events.filter((e) => !hidden.has(e.calendar)).map((e) => (e.title.trim() ? e : { ...e, title: t.newEvent })), SOURCES),
    [events, hidden, t],
  )

  // ---------------------------------------------------------------- the open event
  const event = useMemo(() => (open?.id ? (events.find((e) => e.id === open.id) ?? life.find((e) => e.id === open.id)) : undefined), [events, life, open?.id])
  const occurrence = useMemo((): Occurrence | undefined => {
    if (!event) return undefined
    if (life.includes(event)) return timelineItem(event, GROUPS.find((g) => g.id === event.calendar), (today + 1) * DAY).occurrence
    // without a day it has its place only on the timeline
    if (event.start.length < 10) return timelineItem(event, SOURCES.find((s) => s.id === event.calendar), (today + 1) * DAY).occurrence
    const from = event.rrule && open?.start !== undefined ? open.start : -200 * 366 * DAY
    return expand([event], SOURCES, from, event.rrule ? Math.max(from, now) + 800 * DAY : 200 * 366 * DAY)[0]
  }, [event, life, open?.start, today, now])
  const selected = occurrence?.key

  // ---------------------------------------------------------------- moving through time
  const width = useRef<HTMLDivElement>(null)
  const { width: room } = useSize(width)
  const days = view === 'week' ? 7 : view === 'day' || view === 'list' ? 1 : Math.min(5, Math.max(2, Math.floor(room / 230)))
  type Grid = { goTo: (day: number, smooth?: boolean) => void; zoom: (factor: number) => void }
  const grid = useRef<Grid>(null)
  /** How far the views were zoomed; they come back like that. */
  const zoomed = useRef<{ hour?: number; row?: number }>({})
  const chart = useRef<TimelineHandle>(null)
  const goTo = useCallback((d: number) => {
    setDay(d)
    grid.current?.goTo(d)
    chart.current?.show([(d - 3) * DAY, (d + 4) * DAY])
  }, [])
  const step = (by: -1 | 1) => goTo(view === 'month' ? addMonths(monthStart(day), by) : view === 'week' ? weekStart(day) + by * 7 : view === 'list' ? day + by * 7 : day + by * days)
  const onMonth = useCallback((m: number) => setDay((d) => (monthStart(d) === m ? d : m)), [])
  const shown = view === 'month' ? [monthStart(day), addMonths(monthStart(day), 1)] : view === 'week' ? [weekStart(day), weekStart(day) + 7] : [day, day + days]
  const seesToday = shown[0] <= today && today < shown[1]
  const show = useCallback(
    (v: CalendarView, d?: number) => {
      // clicked: the arrow keys are for the days again, not for the switch
      const el = document.activeElement
      if (el instanceof HTMLElement && !el.matches(':focus-visible')) el.blur()
      morph(() => {
        setView(v)
        // a view that holds today leads on to today, not to the first of its days
        setDay((now) => d ?? (seesToday ? today : now))
      })
    },
    [seesToday, today],
  )

  // ---------------------------------------------------------------- opening and changing events
  const isOpen = useRef(false)
  const change = useCallback(
    (next: Open | null) => {
      // beside the panel the calendar gets narrower: everything glides to its new place
      if (!compact && isOpen.current !== !!next) morph(() => setOpen(next))
      else setOpen(next)
      isOpen.current = !!next
    },
    [compact],
  )
  const close = useCallback(() => {
    // a new event that was never named is given up
    if (open?.fresh && !events.find((e) => e.id === open.id)?.title.trim()) remove(open.id!)
    change(null)
  }, [change, events, open, remove])
  const openEvent = useCallback((o: Occurrence) => change({ page: 'detail', id: o.event.id, start: o.start }), [change])
  const create = useCallback(
    (start: number, end: number, allDay?: boolean) => {
      const e: CalendarEvent = { id: `new-${Date.now()}`, calendar: SOURCES.find((s) => !hidden.has(s.id))?.id ?? SOURCES[0].id, title: '', start: allDay ? isoDay(dayOf(start)) : isoMinutes(start), end: allDay ? isoDay(dayOf(end)) : isoMinutes(end), people: [] }
      add(e)
      change({ page: 'edit', id: e.id, fresh: true })
    },
    [add, change, hidden],
  )
  const createNow = () => {
    const d = view === 'timeline' ? today : day, hour = d === today ? Math.ceil((now + 1) / HOUR) * HOUR : d * DAY + 18 * HOUR
    create(hour, hour + HOUR)
  }
  const state = useMemo<CalendarState>(
    () => ({
      index,
      sources: SOURCES,
      now,
      selected,
      open: openEvent,
      move: (o, by, longer) => {
        const id = move(o, by, longer)
        // the open event stays open, also as one of its own
        setOpen((x) => (x?.id === o.event.id ? { ...x, id, start: o.start + by } : x))
        return id
      },
      create,
      openDay: (d) => show('day', d),
    }),
    [index, now, selected, openEvent, move, create, show],
  )
  const toggle = useCallback((id: string) => setHidden((h) => (h.has(id) ? new Set([...h].filter((x) => x !== id)) : new Set([...h, id]))), [])
  const fill = (a: Amount) =>
    morph(() => {
      setAmount(a)
      setEvents(eventsFor(a))
      setOpen((o) => (o?.id ? null : o))
      isOpen.current = false
    })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      if (e.key === 'Escape' && open && !el.closest('[role=menu],[data-slot=popover-content]')) close()
      else if (el.closest('input,textarea,[role=menu],[role=dialog],[role=spinbutton]')) return
      else if (e.key === 't') goTo(today)
      else if (view !== 'timeline' && view !== 'list' && (e.key === '+' || e.key === '=' || e.key === '-')) grid.current?.zoom(e.key === '-' ? 1 / 1.3 : 1.3)
      else if (e.key === 'ArrowLeft' && view !== 'timeline') step(-1)
      else if (e.key === 'ArrowRight' && view !== 'timeline') step(1)
      else return
      e.preventDefault()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  // ---------------------------------------------------------------- parts of the page
  const views: CalendarView[] = room && room < 700 ? ['month', 'days', 'day', 'list', 'timeline'] : ['month', 'week', 'days', 'day', 'list', 'timeline']
  /** What is left beside the panel. */
  const free = room - (open && !compact ? 428 : 0)
  const wide = free > 1000, narrow = room < 700
  const bottom = compact ? (open ? innerHeight * SHEET : 88) : 84
  const calendars = (
    <>
      <CalendarPicker sources={SOURCES} hidden={hidden} onToggle={toggle} onAll={(all) => setHidden(all ? new Set() : new Set(SOURCES.map((s) => s.id)))} />
      <div className="mx-3 mt-6 grid gap-2">
        <Segmented label="Amount" value={amount} options={AMOUNTS.map((a) => ({ value: a, label: a[0].toUpperCase() + a.slice(1) }))} onChange={fill} className="bg-foreground/6" />
      </div>
      <div className="mt-4">
        <Group>
          <a href="/kalender/komponenten/" className="flex items-center gap-3 px-3 py-2.5 text-sm transition-colors hover:bg-muted/50">
            <Blocks className="size-5 text-muted-foreground" /> Components
          </a>
        </Group>
      </div>
    </>
  )
  const inLife = !!event && life.includes(event)
  const page = open?.page ?? 'detail'
  const content =
    page === 'calendars' ? (
      calendars
    ) : event && occurrence ? (
      page === 'edit' ? (
        <EventForm event={event} sources={SOURCES} everyone={PEOPLE} onChange={(c) => update(event.id, c)} onCustomRepeat={() => setOpen({ ...open!, page: 'repeat' })} onDelete={() => (remove(event.id), change(null))} />
      ) : page === 'repeat' ? (
        <RepeatEditor event={event} onChange={(rrule) => update(event.id, { rrule })} />
      ) : (
        <EventDetail o={occurrence} source={(inLife ? GROUPS : SOURCES).find((s) => s.id === event.calendar)} map={event.place && <DemoMap name={event.place.name} />} onNote={inLife ? undefined : (note) => update(event.id, { note: note || undefined })} />
      )
    ) : null
  const key = view === 'timeline' || view === 'list' || view === 'month' ? view : 'days'

  return (
    <CalendarContext value={state}>
      <div className="app-frame flex overflow-hidden bg-background">
        <AnimatePresence initial={false}>
          {sidebar && !compact && (
            <motion.aside key="sidebar" initial={{ width: 0, opacity: 0 }} animate={{ width: 316, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={spring} className="relative shrink-0 overflow-hidden">
              <div className="absolute inset-y-3 right-0 w-[19rem] overflow-y-auto rounded-2xl bg-muted pb-3 dark:bg-sidebar">
                <div className="p-2 pt-3">
                  <MiniMonth day={view === 'week' ? weekStart(day) : day} range={view === 'week' ? 7 : view === 'days' ? days : 1} onDay={goTo} />
                </div>
                {calendars}
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
        <main ref={width} className="relative min-w-0 flex-1" style={{ '--pane-r': !compact && open ? '26.75rem' : '0px' } as React.CSSProperties}>
          <div className="absolute inset-0 pr-(--pane-r)">
            {/* keyed by kind: views of the same kind change in place */}
            <div key={key} className="h-full" style={view === 'list' ? undefined : { paddingTop: TOP }}>
              {view === 'month' && <MonthView ref={grid} day={day} onMonth={onMonth} row={zoomed.current.row} onRow={(px) => (zoomed.current.row = px)} bottom={bottom} />}
              {key === 'days' && <DaysView key={days} ref={grid} days={days} day={day} onDay={setDay} strip={view === 'day'} hourHeight={zoomed.current.hour} onHourHeight={(px) => (zoomed.current.hour = px)} bottom={bottom} />}
              {view === 'list' && <AgendaView ref={grid as React.Ref<AgendaViewHandle>} day={day} onDay={setDay} query={query} top={68} bottom={bottom} />}
              {view === 'timeline' && (
                <div className="flex h-full flex-col">
                  <TimelineLegend groups={groups} hidden={hidden} onToggle={toggle} className="shrink-0 px-2 pb-1" />
                  <Timeline ref={chart} items={life} groups={groups} hidden={hidden} bottom={bottom} className="min-h-0 flex-1" />
                </div>
              )}
            </div>
          </div>

          {view === 'list' && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-linear-to-b from-[#fafafa] via-[#fafafa]/85 to-transparent dark:from-background dark:via-background/85" />}
          <div className="pointer-events-none absolute top-(--edge-t) right-[calc(var(--pane-r)+var(--edge-r))] left-(--edge-l) z-10 flex items-center gap-2 [&>*]:pointer-events-auto">
            <button type="button" aria-label={t.calendars} aria-expanded={compact ? open?.page === 'calendars' : sidebar} onClick={() => (compact ? change(open?.page === 'calendars' ? null : { page: 'calendars' }) : setSidebar(!sidebar))} className={cn('flex size-12 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-sidebar-accent', float)}>
              {compact ? <CalendarCheck className="size-5" /> : <PanelLeft className="size-5" />}
            </button>
            {view === 'list' ? <SearchField value={query} onChange={setQuery} className="min-w-0 flex-1 sm:max-w-80" /> : view !== 'timeline' && <DateTitle day={day} range={view === 'week' ? 7 : 1} onDay={goTo} className={cn(narrow && 'mx-auto')} />}
            {!narrow && free >= (view === 'list' ? 640 : 480) && view !== 'timeline' && <DateNav here={seesToday} onStep={step} onToday={() => goTo(today)} />}
            {(!narrow || view === 'timeline') && <span className="pointer-events-none! flex-1" />}
            <ViewSwitch views={views} view={view} onView={(v) => show(v)} menu={!wide} iconOnly={free < 540} className={cn(free < 540 && 'size-12')} />
          </div>

          <div className={cn('pointer-events-none absolute right-[calc(var(--pane-r)+var(--edge-r))] bottom-(--edge-b) left-(--edge-l) z-10 flex items-end justify-between gap-2 transition-[translate,opacity] duration-300 ease-(--cal-ease) [&>*]:pointer-events-auto', compact && open && 'translate-y-24 opacity-0')}>
            {view === 'timeline' ? (
              <TimelineZoom onZoom={(f) => chart.current?.zoom(f)} onAll={() => chart.current?.showAll()} />
            ) : narrow ? (
              <Button variant="ghost" onClick={() => goTo(today)} className={cn('h-12 rounded-full px-5 text-base font-medium hover:bg-sidebar-accent', float, !seesToday && 'text-red-500 hover:text-red-500')}>
                {t.today}
              </Button>
            ) : (
              <span />
            )}
            <span className="flex gap-2">
              {view === 'timeline' && (
                <Button variant="ghost" onClick={() => goTo(today)} className={cn('h-12 rounded-full px-5 text-base font-medium hover:bg-sidebar-accent', float)}>
                  {t.today}
                </Button>
              )}
              <Button onClick={createNow} aria-label={t.newEvent} className="h-12 rounded-full px-5 text-base shadow-lg max-sm:w-12 max-sm:px-0 [&_svg]:size-5!">
                <Plus /> <span className="max-sm:hidden">{t.newEvent}</span>
              </Button>
            </span>
          </div>

          <SidePanel
            open={!!open && !!content}
            onClose={close}
            sheet={compact}
            title={page === 'calendars' ? t.calendars : page === 'edit' ? (open?.fresh ? t.newEvent : t.edit) : page === 'repeat' ? t.event.repeat : ''}
            page={`${page}-${page === 'calendars' ? '' : open?.id}`}
            depth={{ calendars: 0, detail: 0, edit: open?.fresh ? 0 : 1, repeat: 2 }[page]}
            onBack={page === 'repeat' ? () => setOpen({ ...open!, page: 'edit' }) : page === 'edit' && !open?.fresh ? () => setOpen({ ...open!, page: 'detail' }) : undefined}
            action={
              page === 'detail' && !inLife ? (
                <button type="button" aria-label={t.edit} onClick={() => setOpen({ ...open!, page: 'edit' })} className="flex size-11 items-center justify-center rounded-full bg-black/5 transition-colors hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15">
                  <Pencil className="size-4.5" />
                </button>
              ) : undefined
            }
          >
            {content}
          </SidePanel>
        </main>
      </div>
    </CalendarContext>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Playground />
  </StrictMode>,
)
