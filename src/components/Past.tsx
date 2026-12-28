import { dateText, dropYear, WEEKDAYS_SHORT } from '@/i18n/when'
import { tr } from '@/i18n'
import { ChevronDown, ChevronRight, House } from '@/components/icons'
import { useMemo, useState, type ReactNode } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { calendarFilter } from '@/model/calendarFilter'
import { mainEventOf, type EventInfo } from '@/model/events'
import { FactCalendar } from '@/model/factCalendar'
import { EMPTY_FILTER, filterActive } from '@/model/filter'
import { holidayWhere } from '@/model/holidays'
import { holidaysIn, type AnyHoliday } from '@/model/ownHolidays'
import { takenAt, type Media } from '@/model/media'
import { usePhotoCount, usePhotoYears } from '@/model/mediaMany'
import { library, useMediaVersion, want } from '@/model/mediaStore'
import { getThing, resolveWho } from '@/model/ops'
import { ageIn, datedPhotos, eventWorth, isIn, knownYears, lifeThen, lookBack, most, pickPhotos, type Moment, type Then } from '@/model/past'
import { MONTH_NAMES, parseDateParts } from '@/model/period'
import { useUi, type CalendarSpan } from '@/state/ui'
import { useCalendar } from './calendar/calendar-context'
import { CalendarDot } from './calendar/calendar-dot'
import { DateNav } from './calendar/date-nav'
import { useI18n } from './calendar/lib/i18n'
import { dayFrom, isoDay, weekdayOf } from './calendar/lib/time'
import { Segmented } from './calendar/segmented'
import { WeekStrip } from './calendar/week-strip'
import { dayIn, goCalendar, periodOf, periodTitle, todayIso, turnCalendar, turned, weekdayName, type Period } from './calendarPlace'
import { EventRow } from './EventRow'
import { FactRow } from './facts/parts'
import { addRowClass, Group } from './Grouped'
import { MediaCrop } from './photo/MediaView'
import { showPhoto } from './photo/open'
import { ThingAvatar } from './ThingAvatar'
import { TimePicker } from './TimePicker'

const SPANS: { value: CalendarSpan; label: string }[] = [
  { value: 'year', label: tr('past.year') },
  { value: 'month', label: tr('common.month') },
  { value: 'week', label: tr('common.week') },
  { value: 'day', label: tr('common.day') },
]
/** How many of a kind are shown until all are asked for. */
const FIRST = 5

const pad = (n: number) => String(n).padStart(2, '0')
/** From the beginning of the first day to the end of the last. */
const stretch = ({ from, to }: Pick<Period, 'from' | 'to'>): [number, number] => {
  const [y, m, d] = to.split('-').map(Number)
  return [new Date(`${from}T00:00`).getTime(), new Date(y, m - 1, d + 1).getTime() - 1]
}

/** How long ago it is, in years or days. */
function ago({ span, from, to }: Period) {
  const today = todayIso()
  if (from <= today && to >= today) return span === 'day' ? tr('common.today') : ''
  const years = Number(today.slice(0, 4)) - Number(from.slice(0, 4))
  if (Math.abs(years) > 1 || (span === 'year' && years)) return years > 0 ? tr('past.years-ago', { n: years }) : tr('past.in-years', { n: -years })
  if (span !== 'day') return ''
  const days = dayFrom(today) - dayFrom(from)
  return days === 1 ? tr('common.yesterday') : days === -1 ? tr('common.tomorrow') : days > 0 ? tr('past.days-ago', { days }) : tr('past.in-days', { x: -days })
}

/** What was in a year, a month, a week or on a day; from the year one goes on into its months and their days. */
export function Past({ views, onHoliday }: { views: ReactNode; onHoliday: (h: AnyHoliday) => void }) {
  const { doc, user, filter, select } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion()
  const place = useUi((u) => u.calendar), choice = useUi((u) => u.holidays), hidden = useUi((u) => u.eventsHidden), { span } = place
  const day = dayIn(place), period = useMemo(() => periodOf(span, day), [span, day])
  const me = resolveWho(doc, user)
  // older photos: those of this time, of each month a few, and those of this day in other years
  const taken = { ranges: [stretch(period)], dated: true }, counted = usePhotoCount(taken), photoYears = usePhotoYears()
  if (span === 'year') for (let m = 0; m < 12; m++) want({ ranges: [stretch({ from: `${period.from.slice(0, 4)}-${pad(m + 1)}-01`, to: `${period.from.slice(0, 4)}-${pad(m + 1)}-31` })], dated: true, limit: 200 }, `month${m}`)
  else want(taken, 'past')
  if (span === 'day' && photoYears) want({ ranges: photoYears.map((y) => stretch({ from: `${y}${day.slice(4)}`, to: `${y}${day.slice(4)}` })), dated: true }, 'years')
  /* eslint-disable react-hooks/exhaustive-deps */
  const photos = useMemo(() => datedPhotos(doc, filter, library().live), [doc, version, media, filter])
  const years = useMemo(() => new Set([...knownYears(doc, photos), ...(photoYears ?? [])]), [doc, version, photos, photoYears])
  const past = useMemo(() => lookBack(doc, me, filter, photos, period), [doc, version, me, filter, photos, period])
  const then = useMemo(() => (period.to < todayIso() ? lifeThen(doc, me, period) : []), [doc, version, me, period])
  const holidays = useMemo(() => holidaysIn(doc, period.from, period.to, span === 'day' ? undefined : choice), [doc, version, span, period, choice])
  const facts = useMemo(() => new FactCalendar(calendarFilter(doc, filter, hidden).facts()).within(period.from, period.to, span === 'day' || span === 'week'), [doc, version, filter, hidden, period, span])
  /* eslint-enable react-hooks/exhaustive-deps */
  const [picking, setPicking] = useState(false)
  const open = (next: CalendarSpan, to: string) => goCalendar({ mode: 'past', span: next, day: to })

  const age = ageIn(doc, me, period)
  const line = [span === 'day' && weekdayName(day), ago(period), age && tr('past.years-old', { age })].filter(Boolean).join(' · ')
  const key = `${span}${period.from}`
  const nothing = !facts.length && !past.photos.length && !past.events.length && !past.connections.length && !past.moves.length && !past.lives.length
  return (
    <div className="absolute inset-0 bg-(--ground) pr-(--pane-r) pl-(--pane-l) transition-[padding] duration-200">
      <div className="@container/past h-full overflow-y-auto overscroll-contain" key={key}>
        <div className="mx-auto max-w-5xl animate-in pr-(--safe-r) pl-(--safe-l) duration-300 fade-in-0 @3xl/past:px-3" style={{ paddingTop: 'calc(var(--toolbar-top) + var(--ctl) + 1rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}>
          <header className="mx-3 mb-4 flex flex-wrap items-center gap-x-3 px-3">
            <div className="min-w-0 flex-1">
              <Popover open={picking} onOpenChange={setPicking}>
                <PopoverTrigger className="group flex items-center gap-1.5 text-left" title={tr('past.pick-time')}>
                  <h1 className={cn('font-bold tracking-tight tabular-nums', span === 'year' ? 'text-4xl' : 'text-2xl @3xl/past:text-3xl')}>{periodTitle(period)}</h1>
                  <ChevronDown className="size-5 shrink-0 text-muted-foreground" />
                </PopoverTrigger>
                <PopoverContent align="start" className="w-80 p-2">
                  <TimePicker
                    span={span}
                    day={day}
                    known={years}
                    onPick={(d) => {
                      setPicking(false)
                      open(span, d)
                    }}
                  />
                </PopoverContent>
              </Popover>
            </div>
            <DateNav flat here={isIn(todayIso(), period)} onStep={(by) => turnCalendar(turned(span, day, by))} onToday={() => turnCalendar(todayIso())} />
            {line && <p className="w-full text-sm text-muted-foreground">{line}</p>}
          </header>
          {span === 'year' && <Months year={day.slice(0, 4)} photos={past.photos} onOpen={(d) => open('month', d)} />}
          {(span === 'day' || span === 'week') && (
            <div className="mx-3 mb-4 max-w-xl @3xl/past:mx-6">
              <WeekStrip day={dayFrom(day)} onDay={(d) => (span === 'day' ? turnCalendar(isoDay(d)) : open('day', isoDay(d)))} />
            </div>
          )}
          <Photos photos={past.photos} count={filterActive(filter) ? undefined : counted?.total} period={period} me={me} />
          {/* on a wide page two columns, each group in one piece */}
          <div className="gap-0 @3xl/past:columns-2 [&>*]:break-inside-avoid">
            {span === 'month' && <Days period={period} photos={past.photos} onOpen={(d) => open('day', d)} />}
            {facts.length > 0 && (
              <Group title={tr('past.facts-n', { n: facts.length })}>
                {facts.map((f) => <FactRow key={f.id} fact={f} />)}
              </Group>
            )}
            {past.events.length > 0 && <EventsOf title={tr('common.events')} list={past.events} />}
            <Moments title={tr('past.special-days')} list={past.lives} />
            <Moments title={tr('common.connections')} list={past.connections} />
            <Moments title={tr('past.moves')} list={past.moves} />
            {then.length > 0 && <Life list={then} />}
            {span === 'day' && <OtherYears day={day} photos={photos} />}
            {nothing && <p className="px-6 py-6 text-center text-sm text-muted-foreground">{tr('common.no-entries')}</p>}
            {holidays.length > 0 && <Holidays list={holidays} period={period} onOpen={(h) => (h.event ? select({ kind: 'event', id: h.event }) : onHoliday(h))} />}
          </div>
        </div>
      </div>
      <div className="pointer-events-none absolute top-(--toolbar-top) right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--edge-l))] z-10 flex items-center justify-between gap-2 [&>*]:pointer-events-auto">
        <Segmented glass label={tr('past.period')} value={span} options={SPANS} onChange={(s) => open(s, day)} className="h-(--ctl) max-w-88 min-w-0 flex-1 p-1" />
        {views}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- the way into it

/** The months of a year, each with its best photo. */
function Months({ year, photos, onOpen }: { year: string; photos: Media[]; onOpen: (day: string) => void }) {
  const { doc, user } = useApp()
  const { index } = useCalendar()
  const thisMonth = todayIso().slice(0, 7)
  return (
    <div className="mx-3 mb-4 grid grid-cols-3 gap-2 @xl/past:grid-cols-4 @3xl/past:grid-cols-6">
      {MONTH_NAMES.map((name, i) => {
        const month = `${year}-${String(i + 1).padStart(2, '0')}`, period = periodOf('month', `${month}-01`)
        const mine = photos.filter((m) => isIn(takenAt(m), period)), [cover] = pickPhotos(doc, mine, user, 1)
        const colors = cover ? [] : [...new Set(index.days(dayFrom(period.from), dayFrom(period.to)).filter((o) => !o.rank).map((o) => o.color))].slice(0, 4)
        return (
          <button key={month} type="button" onClick={() => onOpen(period.from)} className={cn('relative aspect-[4/3] overflow-hidden rounded-2xl bg-background text-left shadow-xs ring-1 ring-black/5 transition hover:scale-[1.02] active:scale-[0.98] dark:ring-white/10', !cover && 'hover:bg-muted/50')}>
            {cover && (
              <>
                <MediaCrop m={cover} size={200} className="absolute inset-0 size-full" />
                <span aria-hidden className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/60 to-transparent" />
              </>
            )}
            <span className={cn('absolute bottom-2 left-3 text-sm font-semibold', cover ? 'text-white' : month === thisMonth ? 'text-red-500' : !colors.length && 'text-muted-foreground')}>{name}</span>
            {colors.length > 0 && (
              <span className="absolute top-3 left-3 flex gap-1">
                {colors.map((c) => (
                  <CalendarDot key={c} color={c} className="size-2 border-0" />
                ))}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** The days of a month; those with photos show one. */
function Days({ period, photos, onOpen }: { period: Period; photos: Media[]; onOpen: (day: string) => void }) {
  const { doc, user } = useApp()
  const { index } = useCalendar(), { weekdayName: short } = useI18n()
  const first = dayFrom(period.from), last = dayFrom(period.to), today = todayIso()
  return (
    <div className="mx-3 mb-4 grid grid-cols-7 gap-1">
      {Array.from({ length: 7 }, (_, i) => (
        <span key={i} className="pb-0.5 text-center text-xs text-muted-foreground">
          {short(i, 'short')}
        </span>
      ))}
      {Array.from({ length: last - first + 1 }, (_, i) => {
        const iso = isoDay(first + i), [cover] = pickPhotos(doc, photos.filter((m) => takenAt(m).slice(0, 10) === iso), user, 1)
        const colors = [...new Set(index.days(first + i).filter((o) => !o.rank).map((o) => o.color))].slice(0, 3)
        return (
          <button key={iso} type="button" style={i ? undefined : { gridColumnStart: weekdayOf(first) + 1 }} onClick={() => onOpen(iso)} className={cn('relative flex aspect-square items-center justify-center overflow-hidden rounded-xl text-sm tabular-nums transition hover:scale-105 active:scale-95', cover ? 'font-semibold text-white' : 'hover:bg-foreground/5', !cover && !colors.length && 'text-muted-foreground')}>
            {cover && (
              <>
                <MediaCrop m={cover} size={72} className="absolute inset-0 size-full" />
                <span aria-hidden className="absolute inset-0 bg-black/25" />
              </>
            )}
            <span className={cn('relative', iso === today && 'flex size-7 items-center justify-center rounded-full bg-red-500 font-semibold text-white')}>{i + 1}</span>
            {colors.length > 0 && (
              <span className="absolute bottom-1 flex gap-0.5">
                {colors.map((c) => (
                  <CalendarDot key={c} color={cover ? 'white' : c} className="size-1.5 border-0" />
                ))}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- what there was

const More = ({ count, onClick }: { count: number; onClick: () => void }) => (
  <button className={cn(addRowClass, 'text-primary')} onClick={onClick}>
    {tr('past.show-all', { count })}
  </button>
)

/** The best photos over the whole width; one that is opened is followed by all others of that time. */
function Photos({ photos, count, period, me }: { photos: Media[]; /** how many there are, where not all are in memory */ count?: number; period: Period; me: string }) {
  const { doc } = useApp()
  const [all, setAll] = useState(false)
  if (!photos.length) return null
  const shown = all ? photos : pickPhotos(doc, photos, me)
  // the photos view finds a month or a year by its name
  const showAll = () => (period.span === 'year' || period.span === 'month' ? useUi.getState().go({ view: 'photos', photoPage: 'all', filter: { ...EMPTY_FILTER, tokens: [{ k: 'text', id: periodTitle(period) }] } }) : setAll(true))
  return (
    <section className="mx-3 mb-4">
      <div className="mb-1 flex items-center justify-between gap-3 px-3">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{tr('past.photos-n', { n: count ?? photos.length })}</h3>
        {shown.length < photos.length && (
          <button className="text-sm text-primary" onClick={showAll}>
            {tr('common.all')}
          </button>
        )}
      </div>
      <div className="grid grid-cols-4 gap-1.5 @3xl/past:grid-cols-8">
        {shown.map((m) => (
          <button key={m.id} data-media={m.id} className="aspect-square overflow-hidden rounded-xl shadow-xs transition hover:scale-[1.03] active:scale-95" title={m.props.title || tr('common.photo-open')} onClick={(e) => showPhoto(m.id, { from: e.currentTarget, list: photos.map((x) => x.id) })}>
            <MediaCrop m={m} size={140} className="size-full" />
          </button>
        ))}
      </div>
    </section>
  )
}

function EventsOf({ title, list }: { title: string; list: EventInfo[] }) {
  const { doc, user } = useApp()
  const [all, setAll] = useState(false)
  // a part stands under its event if that is listed too
  const ids = new Set(list.map((e) => e.id)), own = list.filter((e) => !ids.has(mainEventOf(doc, e)?.id ?? ''))
  const shown = all ? own : most(own, FIRST, (e) => eventWorth(doc, e, user))
  return (
    <Group title={`${title} (${own.length})`}>
      {shown.map((e) => (
        <EventRow key={e.id} event={e} people />
      ))}
      {shown.length < own.length && <More count={own.length} onClick={() => setAll(true)} />}
    </Group>
  )
}

function Moments({ title, list }: { title: string; list: Moment[] }) {
  const { doc, select } = useApp()
  const [all, setAll] = useState(false)
  if (!list.length) return null
  const shown = all ? list : most(list, FIRST, (m) => m.best)
  return (
    <Group title={`${title} (${list.length})`}>
      {shown.map((m) => (
        <Row key={m.id} who={m.who} title={m.title} text={m.text} onClick={() => select(m.open === 'pair' && m.who.length > 1 ? { kind: 'pair', a: m.who[0], b: m.who[1] } : { kind: 'things', ids: [m.who[0]] })} thing={(id) => getThing(doc, id)} />
      ))}
      {shown.length < list.length && <More count={list.length} onClick={() => setAll(true)} />}
    </Group>
  )
}

function Row({ who, title, text, thing, onClick }: { who: string[]; title: string; text: string; thing: (id: string) => ReturnType<typeof getThing>; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className={cn('flex w-full items-center gap-3 px-3 py-2 text-left', onClick && 'hover:bg-muted/50')} onClick={onClick}>
      <span className="flex shrink-0 -space-x-2.5">
        {who.length ? who.slice(0, 3).map((id) => <ThingAvatar key={id} thing={thing(id)} size={36} className="ring-2 ring-background" />) : (
          <span className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <House className="size-4.5" />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium wrap-anywhere">{title}</span>
        {text && <span className="block text-xs text-muted-foreground">{text}</span>}
      </span>
    </Tag>
  )
}

/** How it was for whoever looks: where they lived, with whom and what they did. */
function Life({ list }: { list: Then[] }) {
  const { doc, select } = useApp()
  const [all, setAll] = useState(false)
  const shown = all ? list : list.slice(0, FIRST)
  return (
    <Group title={tr('past.your-life')}>
      {shown.map((l) => (
        <Row key={l.id} who={l.who ? [l.who] : []} title={l.title} text={l.text} thing={(id) => getThing(doc, id)} onClick={l.who ? () => select({ kind: 'things', ids: [l.who] }) : undefined} />
      ))}
      {shown.length < list.length && <More count={list.length} onClick={() => setAll(true)} />}
    </Group>
  )
}

/** The same day in other years. */
function OtherYears({ day, photos }: { day: string; photos: Media[] }) {
  const { doc, user } = useApp()
  const same = photos.filter((m) => takenAt(m).slice(4, 10) === day.slice(4) && takenAt(m).slice(0, 4) !== day.slice(0, 4))
  const shown = pickPhotos(doc, same, user, 8)
  if (!shown.length) return null
  return (
    <section className="mx-3 mb-4">
      <h3 className="mb-1 px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{tr('past.other-years')}</h3>
      <div className="grid grid-cols-4 gap-1.5">
        {shown.map((m) => (
          <button key={m.id} data-media={m.id} className="relative aspect-square overflow-hidden rounded-xl shadow-xs transition hover:scale-[1.03] active:scale-95" onClick={(e) => showPhoto(m.id, { from: e.currentTarget, list: same.map((x) => x.id) })}>
            <MediaCrop m={m} size={140} className="size-full" />
            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-2 pt-4 pb-1 text-left text-xs font-semibold text-white tabular-nums">{takenAt(m).slice(0, 4)}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

/** Holidays: a whole year of them only when asked for. */
function Holidays({ list, period, onOpen }: { list: AnyHoliday[]; period: Period; onOpen: (h: AnyHoliday) => void }) {
  const [all, setAll] = useState(period.span !== 'year')
  if (!all)
    return (
      <Group>
        <button className={addRowClass} onClick={() => setAll(true)}>
          <span className="flex-1">{tr('common.holidays')}</span>
          <span className="text-muted-foreground tabular-nums">{list.length}</span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </button>
      </Group>
    )
  const day = period.span === 'day'
  return (
    <Group title={day ? tr('common.holidays') : tr('past.holidays-n', { n: list.length })}>
      {list.map((h) => (
        <button key={h.id} className="flex w-full items-baseline gap-3 px-3 py-2 text-left hover:bg-muted/50" onClick={() => onOpen(h)}>
          {!day && <span className="w-20 shrink-0 text-xs text-muted-foreground tabular-nums">{`${WEEKDAYS_SHORT[new Date(`${h.date}T12:00`).getDay()]} ${dropYear(dateText(parseDateParts(h.date)))}`}</span>}
          <span className="min-w-0 flex-1">
            <span className="block text-sm">{h.name}</span>
            {holidayWhere(h) && <span className="block text-xs text-muted-foreground">{holidayWhere(h, day)}</span>}
          </span>
        </button>
      ))}
    </Group>
  )
}
