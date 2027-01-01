import { GlassButton } from '@/components/glass/GlassButton'
import { weekdayText } from '@/i18n/when'
import { locale, tr } from '@/i18n'
import { Empty } from '@/components/Empty'
import { CalendarDays } from '@/components/icons'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { calendarFilter } from '@/model/calendarFilter'
import { eventOf, laterDays, newestFirst, ownEvents, searchEvents, sortedBy, startsAt, type Dated, type EventInfo } from '@/model/events'
import { FactCalendar, type FactDay } from '@/model/factCalendar'
import { sortFacts } from '@/model/factOrder'
import type { Fact } from '@/model/facts'
import { kindOf } from '@/model/ops'
import { MONTH_NAMES } from '@/model/period'
import { getRoots, KIND } from '@/model/schema'
import { firstYear, LIST_KINDS, specialDays, specialDaysOf, type ListKind, type SpecialDay } from '@/model/specialDays'
import { useUi } from '@/state/ui'
import { cn } from '@/lib/utils'
import { todayIso, turnCalendar } from './calendarPlace'
import { DateTile, EventRow, SpecialDayRow } from './EventRow'
import { FactRow } from './facts/parts'
import { Group } from './Grouped'
import { Button } from './ui/button'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { useAllPicks } from './picks'

/** One of the days on which an event still goes on. */
type LaterDay = Dated & { id: string; title: string; of: EventInfo }
type Entry = EventInfo | SpecialDay | FactDay | LaterDay
type Month = { m: number; facts: Fact[]; entries: Entry[] }
type Year = { y: number; facts: Fact[]; /** of which only the year is known */ entries: Entry[]; months: Month[] }

const oldestFirst = (a: Entry, b: Entry) => (startsAt(a) ?? 0) - (startsAt(b) ?? 0) || a.title.localeCompare(b.title, locale)
const pad = (n: number) => String(n).padStart(2, '0')

/** Where today is among the entries; those of today stand right below it. */
function TodayMark({ ref }: { ref: Ref<HTMLDivElement> }) {
  const [today] = useState(() => weekdayText(Date.now()))
  return (
    <div ref={ref} className="mx-3 mb-4 flex items-center gap-3" role="separator" aria-label={tr('events.today-is', { today })}>
      <span className="rounded-full bg-red-500 px-2.5 py-1 text-xs leading-none font-semibold text-white">{tr('common.today')}</span>
      <span className="text-xs font-medium text-red-600 dark:text-red-400">{today}</span>
      <span className="h-px flex-1 bg-red-500/50" />
    </div>
  )
}

/** How many facts stand under a month or a year until all are asked for. */
const FACTS = 5
/** What is about a whole month or year, right under its name. */
function FactsOfTime({ facts }: { facts: Fact[] }) {
  const { doc, user } = useApp()
  const [all, setAll] = useState(false)
  if (!facts.length) return null
  const shown = all || facts.length <= FACTS ? facts : sortFacts(doc, facts, { by: 'relevant', desc: true }, user).slice(0, FACTS)
  return (
    <Group>
      {shown.map((f) => <FactRow key={f.id} fact={f} />)}
      {shown.length < facts.length && (
        <button className="w-full px-3 py-2.5 text-left text-sm text-muted-foreground hover:bg-muted/50" onClick={() => setAll(true)}>
          {tr('common.show-all-n-short', { n: facts.length })}
        </button>
      )}
    </Group>
  )
}

function Entries({ list, parts }: { list: Entry[]; parts: boolean }) {
  if (!list.length) return null
  return (
    <Group>
      {list.map((e) =>
        'fact' in e ? (
          <div key={e.id} className="flex items-start">
            <span className="pt-2 pl-3">
              <DateTile event={e} />
            </span>
            <div className="min-w-0 flex-1">
              <FactRow fact={e.fact} />
            </div>
          </div>
        ) : 'of' in e ? (
          <EventRow key={e.id} event={e.of} day={e.start} />
        ) : 'what' in e ? (
          <SpecialDayRow key={e.id} day={e} />
        ) : (
          <EventRow key={e.id} event={e} people parts={parts} />
        ),
      )}
    </Group>
  )
}

/** So much more than is seen is there above and below, in px. */
const AHEAD = 1500
/** Room above the list that years from further back are put into: so nothing moves, also while it still rolls. */
const SPACE = 2_000_000
/** Birthdays come round for ever; the list goes on for so many years. */
const FUTURE = 100
/** What before today stays visible after jumping there. */
const PEEK = 96

/**
 * All events, special days and facts in one list, the past above and the future below, as in the other
 * views; it opens where today is and goes on in both directions. `views`: the switch to the other views
 * of the calendar.
 */
export function Events({ views }: { views: ReactNode }) {
  const { doc, selection, compact, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 300 })
  const { query } = filter
  const hidden = useUi((u) => u.eventsHidden), day = useUi((u) => u.calendar.day)
  const setHidden = (eventsHidden: ListKind[]) => useUi.getState().set({ eventsHidden })
  const thisYear = new Date().getFullYear(), thisMonth = new Date().getMonth() + 1
  // a search finds the parts of events too, each on its own
  const searching = !!query.trim() || !!filter.tokens.length

  const list = useMemo(() => {
    const keep = calendarFilter(doc, filter, hidden), events = keep.events(), facts = new FactCalendar(keep.facts())
    const byYear = new Map<number, Entry[]>(), undated: EventInfo[] = [], years = new Map<number, Year | null>()
    const put = (e: Entry, y = sortedBy(e).y) => void (y !== undefined && (byYear.get(y)?.push(e) ?? byYear.set(y, [e])))
    for (const e of searching ? events : ownEvents(doc, events)) if (sortedBy(e).y === undefined) undated.push(e)
      else {
        put(e)
        // a search finds it once, otherwise it stands on all its days
        if (!searching) for (const day of laterDays(e)) put({ id: `${e.id}|${day}`, title: e.title, start: day, end: '', startApprox: '', endApprox: '', of: e })
      }
    // while searching each day that comes round counts only once before and once after today
    if (searching) for (const d of keep.days(specialDays(doc))) put(d)
    const known = [...byYear.keys(), ...facts.years()], anyDays = LIST_KINDS.some((k) => k.id !== 'event' && k.id !== 'fact' && !hidden.includes(k.id))
    const first = Math.min(thisYear, ...known, anyDays ? firstYear(doc) : thisYear), last = Math.max(thisYear, ...known, anyDays ? thisYear + FUTURE : thisYear)
    const make = (y: number): Year | null => {
      const all = [...(byYear.get(y) ?? []), ...(searching ? [] : keep.days(specialDaysOf(doc, y))), ...(searching && !facts.years().includes(y) ? [] : facts.daysOf(y))].sort(oldestFirst)
      const months: Month[] = []
      for (let m = 1; m <= 12; m++) {
        const entries = all.filter((e) => sortedBy(e).m === m), about = facts.byMonth.get(`${y}-${pad(m)}`) ?? []
        if (entries.length || about.length || (y === thisYear && m === thisMonth)) months.push({ m, entries, facts: about })
      }
      const entries = all.filter((e) => !sortedBy(e).m), about = facts.byYear.get(y) ?? []
      return months.length || entries.length || about.length ? { y, facts: about, entries, months } : null
    }
    return {
      any: events.length > 0 || known.length > 0 || (!searching && keep.days(specialDays(doc)).length > 0),
      narrowed: keep.narrowed,
      undated: undated.sort(newestFirst),
      picks: () => [...events, ...keep.facts()].map((x) => x.id),
      known: [...new Set([...known, thisYear])].sort((a, b) => a - b),
      first,
      last,
      year: (y: number) => {
        if (!years.has(y)) years.set(y, make(y))
        return years.get(y)!
      },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, filter, hidden, searching, thisYear, thisMonth])
  const any = searching || list.narrowed || list.any
  const withEvents = !hidden.includes('event')
  const deleted = searchEvents(
    doc,
    [...getRoots(doc).things].filter(([, t]) => withEvents && kindOf(t) === KIND.event && t.get('deletedAt')).map(([id, t]) => eventOf(id, t)),
    query,
  ).sort(newestFirst)
  const editing = selection.kind !== 'none'

  // ---------------------------------------------------------------- how much of it is there
  const scroller = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), today = useRef<HTMLDivElement>(null), spacer = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null)
  useAllPicks(scroller, list.picks)
  const around = (y: number) => ({ from: y - 1, to: y + 1 })
  const [range, setRange] = useState(() => around(day ? Number(day.slice(0, 4)) : thisYear))
  const years = (searching ? list.known : Array.from({ length: range.to - range.from + 1 }, (_, i) => range.from + i)).flatMap((y) => list.year(y) ?? [])
  const space = useRef(0)
  const setSpace = (px: number) => {
    space.current = px
    if (spacer.current) spacer.current.style.height = `${px}px`
  }
  /** The first year before others were put above it, and where it was. */
  const pin = useRef<{ el: HTMLElement; top: number } | null>(null)
  /** Adds the next year that has something, where the end comes near. */
  const extend = useCallback(() => {
    const box = scroller.current
    if (!box || searching || pin.current) return
    let { from, to } = range
    if (box.scrollTop - space.current < AHEAD && from > list.first) {
      do from--
      while (from > list.first && !list.year(from))
    }
    if (box.scrollHeight - box.scrollTop - box.clientHeight < AHEAD && to < list.last) {
      do to++
      while (to < list.last && !list.year(to))
    }
    if (from === range.from && to === range.to) return
    const el = content.current?.querySelector<HTMLElement>('[data-year]')
    if (from < range.from && el) pin.current = { el, top: el.offsetTop }
    setRange({ from, to })
  }, [range, list, searching])

  const jump = useRef<{ to: string; smooth?: boolean } | null>({ to: day })
  const goTo = (mark: HTMLElement, smooth = false) => {
    const box = scroller.current!, by = mark.getBoundingClientRect().top - bar.current!.getBoundingClientRect().bottom - (mark === today.current ? PEEK : 8)
    box.scrollTo({ top: box.scrollTop + by, behavior: smooth && Math.abs(by) < box.clientHeight * 6 ? 'smooth' : 'instant' })
  }
  const show = (to: string, smooth = false) => {
    jump.current = { to, smooth }
    const y = to ? Number(to.slice(0, 4)) : thisYear
    if (searching || (y >= range.from && y <= range.to)) arrive()
    else setRange(around(y))
  }
  const arrive = () => {
    const goal = jump.current
    if (!goal || !content.current) return
    // the month of that day, or the next one that has something
    const month = goal.to.slice(0, 7), mark = goal.to ? [...content.current.querySelectorAll<HTMLElement>('[data-month]')].find((el) => el.dataset.month! >= month) : today.current
    jump.current = null
    if (mark) goTo(mark, goal.smooth)
  }
  useLayoutEffect(() => {
    const box = scroller.current, was = pin.current
    pin.current = null
    if (box && was?.el.isConnected) {
      const grown = was.el.offsetTop - was.top
      if (space.current < grown) {
        const more = SPACE
        setSpace(space.current + more)
        box.scrollTop += more
      }
      setSpace(space.current - grown)
    }
    arrive()
    extend()
  })
  // another day was asked for (a date in a fact), or a search began or ended
  const asked = useRef('')
  useLayoutEffect(() => {
    const key = [day, searching, query, any, hidden.join()].join('|')
    if (asked.current === key) return
    asked.current = key
    show(searching ? '' : day)
  })
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(rest.current), [])
  const onScroll = () => {
    const box = scroller.current!
    extend()
    const top = searching || range.from <= list.first
    if (top && box.scrollTop < space.current) box.scrollTop = space.current
    clearTimeout(rest.current)
    // nothing comes any more: the room above is not needed
    if (top && space.current)
      rest.current = setTimeout(() => {
        const px = space.current
        setSpace(0)
        box.scrollTop -= px
      }, 200)
  }

  const midnight = new Date().setHours(0, 0, 0, 0)
  const month = (y: number, { m, facts, entries }: Month) => {
    const now = y === thisYear && m === thisMonth, before = now ? entries.filter((e) => (startsAt(e) ?? 0) < midnight) : entries
    return (
      <section key={m} data-month={`${y}-${pad(m)}`}>
        <h3 className={cn('px-6 pt-4 pb-2.5 text-2xl leading-none font-bold tracking-tight', now && 'text-red-500')}>
          {MONTH_NAMES[m - 1]}
          {y !== thisYear && <span className="ml-2 font-normal text-muted-foreground">{y}</span>}
        </h3>
        <FactsOfTime facts={facts} />
        <Entries list={before} parts={!searching} />
        {now && <TodayMark ref={today} />}
        {now && <Entries list={entries.slice(before.length)} parts={!searching} />}
      </section>
    )
  }
  const rows = (events: EventInfo[]) => (
    <Group>
      {events.map((e) => (
        <EventRow key={e.id} event={e} people />
      ))}
    </Group>
  )
  const others = [
    { title: tr('common.no-date'), events: list.undated },
    { title: tr('events.deleted'), events: deleted },
  ].filter((x) => x.events.length)

  return (
    <div className="absolute inset-0 bg-(--ground) pl-(--pane-l)">
      <h1 className="sr-only">{tr('common.events')}</h1>
      <div ref={scroller} onScroll={onScroll} className="cal-noscrollbar relative h-full overflow-y-auto overscroll-contain [overflow-anchor:none]">
        <div ref={spacer} aria-hidden />
        <div
          ref={content}
          className={cn('mx-auto max-w-2xl pr-(--edge-r) pl-(--edge-l) transition-[padding] duration-200', editing && !compact && 'max-w-[calc(42rem+27.5rem)] pr-[27.5rem]')}
          style={{ paddingTop: 'calc(var(--toolbar-top) + 4.25rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}
        >
          {!any && !withEvents && (
            <Empty icon={CalendarDays} title={hidden.length === LIST_KINDS.length ? tr('events.all-hidden') : tr('common.no-entries')}>
              <Button variant="secondary" onClick={() => setHidden([])}>
                {tr('events.show-all')}
              </Button>
            </Empty>
          )}
          {!any && withEvents && (
            <Empty icon={CalendarDays} title={tr('events.empty')} text={tr('events.empty-hint')} />
          )}
          {any && searching && !list.any && <Empty icon={CalendarDays} title={tr('common.no-results')} />}
          {any &&
            (!searching || list.any) &&
            years.map((year) => (
              <section key={year.y} data-year={year.y}>
                <h2 className="px-6 pt-8 pb-2 text-4xl leading-none font-bold tracking-tight tabular-nums">{year.y}</h2>
                <FactsOfTime facts={year.facts} />
                <Entries list={year.entries} parts={!searching} />
                {year.months.map((m) => month(year.y, m))}
              </section>
            ))}
        </div>
      </div>
      <div
        ref={bar}
        className="pointer-events-none absolute right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--row-l,var(--edge-l)))] z-10 flex gap-2 transition-[right] duration-200 [&>*]:pointer-events-auto"
        style={{ top: 'var(--toolbar-top)' }}
      >
        {others.length > 0 && (
          <Popover>
            <PopoverTrigger render={<GlassButton />} className="h-(--ctl) min-w-0 shrink px-5 text-base font-medium">
              <span className="truncate">{others[0].title}</span>
            </PopoverTrigger>
            <PopoverContent align="start" className="max-h-[min(60dvh,var(--available-height))] w-88 max-w-[calc(100vw-1.5rem)] gap-0 overflow-y-auto p-0 pt-3">
              {others.map((x) => (
                <div key={x.title}>
                  <p className="px-6 pb-1 text-xs font-medium text-muted-foreground uppercase">{`${x.title} (${x.events.length})`}</p>
                  {rows(x.events)}
                </div>
              ))}
            </PopoverContent>
          </Popover>
        )}
        <span className="pointer-events-none! flex-1" />
        <GlassButton
          className="h-(--ctl) px-5 text-base font-medium disabled:text-muted-foreground"
          title={tr('events.jump-today')}
          disabled={!any}
          onClick={() => {
            // it was another day that was asked for: now it is today
            asked.current = ['', searching, query, any, hidden.join()].join('|')
            turnCalendar(todayIso())
            show('', true)
          }}
        >
          {tr('common.today')}
        </GlassButton>
        {views}
      </div>
    </div>
  )
}
