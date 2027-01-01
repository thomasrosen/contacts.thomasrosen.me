import { ThingAreas } from './AreaPicker'
import { TypePicker } from '@/components/TypePicker'
import { clockText, weekdayText } from '@/i18n/when'
import { tr } from '@/i18n'
import { IconButton } from '@/components/IconButton'
import { Notice } from '@/components/Notice'
import { ListRow, MoreRow, RowLine, RowTag, RowText } from '@/components/ListRow'
import { FactsSection } from './facts/FactsGroup'
import { CalendarClock, MapPin, NotebookPen, Users } from '@/components/icons'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { useWide } from '@/hooks/useEditing'
import { useMediaSrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { MapMenu } from './MapLinks'
import { noCallout } from './PersonActions'
import { showPlaces } from './showPlaces'
import { addDays, daysBetween, eventOf, eventPeople, eventPlace, eventsAbove, firstAndLastDay, isUpcoming, momentOf, splitWhen, subEvents, whenText, type EventInfo } from '@/model/events'
import { firstOf } from '@/model/closest'
import { geoEntry, useGeoVersion } from '@/model/geoCache'
import { loadPlaceNow } from '@/model/geoFetch'
import { journeyOf, WAY_COLORS, type Chapter, type Stop } from '@/model/journey'
import { laidOn, sheetsOf, type JourneySheet as Sheet } from '@/model/journeySheets'
import { eventAddress, eventTime } from '@/model/eventArea'
import { entryQuery, type MapQuery } from '@/model/mapLinks'
import { placeOf } from '@/model/geoPeople'
import { aboutThing } from '@/model/listFind'
import type { Media } from '@/model/media'
import type { Shown } from '@/model/mediaMany'
import { library, useMediaVersion, want } from '@/model/mediaStore'
import { displayName, getThing, kindOf, personSubInfo, val, whoName } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { whereIs } from '@/model/places'
import { KIND, type YProp } from '@/model/schema'
import { addressMark } from '@/model/sign'
import { laid } from '@/model/sheetLaid'
import { Hero, titleClass, wideTitleClass } from './Columns'
import { PlacePanel } from './PlacePanel'
import { PlaceSpot } from './PlacePage'
import { DateTile, EventRow } from './EventRow'
import { Group } from './Grouped'
import { FindGroup } from './ListFind'
import { JourneySheet } from './JourneySheet'
import { NewNote, Notes, ThingNote } from './Notes'
import { addNote } from '@/model/notes'
import { programOf } from '@/model/program'
import { DocumentsGroup } from './doc/DocumentsGroup'
import { showPhoto } from './photo/open'
import { PhotoRows } from './photo/PhotoRows'
import { ThingAvatar } from './ThingAvatar'
import { AddSubEvent, BesideRows, DayProgram, PartsLine } from './SubEvents'
import { TasksGroup } from './tasks/TasksGroup'
import { UsageFooter } from './Usage'

const JourneyMap = lazy(() => import('./JourneyMap'))
// brings parts of the calendar along
const EventDay = lazy(() => import('./EventDay').then((m) => ({ default: m.EventDay })))

const card = 'overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10'
const NOTE = tr('common.what-happened')

type Who = ReturnType<typeof eventPeople>[number]

/** as people are called */
const firstName = (doc: ReturnType<typeof useApp>['doc'], id: string) => {
  const t = getThing(doc, id)
  return (kindOf(t) === KIND.person && val(t, 'givenName')) || displayName(t)
}

/** The one that stands for all: lying, with somebody of the guests on it if there is one. */
function coverOf(photos: Media[], guests: string[]) {
  // a map tells less than a photo
  const plain = photos.filter((m) => !m.props.sheet), of = plain.length ? plain : photos
  const lying = of.filter((m) => m.w && m.h && m.w > m.h * 1.2)
  return lying.find((m) => m.links.some((l) => guests.includes(l.thing))) ?? lying[0] ?? of[0]
}

/**
 * An event, to look at: what happened day by day with its photos, notes and parts, next to a
 * map with the way, which shows the day that is being read. A journey and a single evening are the same
 * thing here, there is only more or less of it (model/journey.ts). Edited in the panel (EventEditor).
 */
export function EventPage({ id }: { id: string }) {
  const { doc, user, compact, select } = useApp()
  /** the day a new note is written for */
  const [writing, setWriting] = useState('')
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), geo = useGeoVersion()
  const [by, setBy] = useState('')
  const [day, setDay] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const t = getThing(doc, id)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const journey = useMemo(() => (t ? journeyOf(doc, eventOf(id, t), by) : null), [doc, id, t, by, version, media, geo])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sheets = useMemo(() => journey && sheetsOf(journey, library().live.flatMap((m) => laid(m) ?? [])), [journey, media])
  const onMap = useMemo(() => (sheets ? laidOn(sheets, day) : []), [sheets, day])
  const target = journey?.target
  const time = t && eventTime(eventOf(id, t))
  want({ tags: [[`on:${id}`]] })
  if (time) want({ from: time.from, to: time.to, dated: true })
  useEffect(() => {
    if (target && !geoEntry(target.key) && navigator.onLine) loadPlaceNow(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.key])

  const first = t ? splitWhen(eventOf(id, t).start).date : ''
  /** it goes on for several days, also if there is something on only one of them so far; a night isn't one more */
  const many = !!t && !!journey && (journey.chapters.length > 1 || severalDays(eventOf(id, t)) || journey.chapters.some((c) => c.date !== first && partsOf(c).length > 0))
  // the day that is being read is the one on the map; on top it shows all of them
  useEffect(() => {
    const el = root.current?.closest<HTMLElement>('[data-page],[data-panel]')
    if (!el || !many) return setDay(null)
    let raf = 0
    const read = () => {
      raf = 0
      const box = el.getBoundingClientRect(), line = box.top + box.height * (compact ? 0.6 : 0.4)
      let now: string | null = null
      if (el.scrollTop > 40)
        for (const s of el.querySelectorAll<HTMLElement>('[data-day]')) {
          if (s.getBoundingClientRect().top > line) break
          now = s.dataset.day!
        }
      setDay(now)
    }
    const onScroll = () => (raf ||= requestAnimationFrame(read))
    read()
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('scroll', onScroll)
    }
  }, [many, compact, id])

  const photos = journey?.photos
  const openPhotos = useCallback((list: Shown[], el: HTMLElement) => showPhoto(list[0].id, { from: el, list: (photos ?? list).map((m) => m.id) }), [photos])
  const showStop = useCallback((key: string) => {
    const el = root.current?.querySelector<HTMLElement>(`[data-stop="${CSS.escape(key)}"]`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [])

  if (!t || !journey || !sheets) return <p className="p-4 text-sm text-muted-foreground">{tr('common.not-found')}</p>
  const event = eventOf(id, t)
  const hosts = eventPeople(doc, t, 'host'), own = eventPeople(doc, t, 'guest')
  const above = eventsAbove(doc, event), main = above[0]
  const guests = own.length ? own : (above.map((e) => eventPeople(doc, e.t, 'guest')).find((l) => l.length) ?? [])
  const place = [event, ...above].map((e) => eventPlace(e.t)).find(Boolean)
  const cover = coverOf(journey.photos, guests.map((p) => p.id))
  const parts = journey.chapters.flatMap(partsOf)
  const clocks = parts.some((e) => momentOf(e.start))
  /** the days stand right at the top as long as they only hold the parts; photos and the like would push everything else far down */
  const daysFirst = parts.length > 0 && !sheets.days.size && journey.chapters.every((c) => c.stops.length === partsOf(c).length)
  const showSheet = (s: Sheet) => <JourneySheet key={s.l.key} sheet={s} by={journey.by} onPhotos={openPhotos} onStop={showStop} />
  const dated = new Set(journey.chapters.flatMap((c) => c.items.map((x) => x.key)))
  const undated = subEvents(doc, id).filter((e) => !dated.has(e.id))
  const isNamed = (c: Chapter) => many || (!!first && c.date !== first && c.date !== addDays(first, 1))
  const days = journey.chapters.map((c) => (
    <Day key={c.date} event={event} chapter={c} number={many ? (daysBetween(first, c.date) ?? -1) + 1 : 0} named={isNamed(c)} clocks={clocks} photos={journey.photos} onNote={() => setWriting(c.date)}>
      {c.notes.map((n) => <ThingNote key={n.propId} thing={t} propId={n.propId} prop={n.prop} />)}
      {writing === c.date && <NewNote placeholder={NOTE} onDone={(text) => (text !== null && void addNote(doc, user, t, text, c.date), setWriting(''))} />}
      {sheets.days.get(c.date)?.map(showSheet)}
    </Day>
  ))
  const adr = eventAddress(doc, event)
  /** more to be seen on the map than where it was */
  const way = journey.legs.length > 0 || sheets.all.length + sheets.days.size > 0 || journey.chapters.some((c) => c.items.some((x) => x.spot)), hasMap = way || !!journey.area

  return (
    <div ref={root} className={cn('mx-auto', !hasMap && 'max-w-3xl')}>
      <Head event={event} cover={cover} place={place ?? ''} query={adr ? entryQuery(doc, event.t, id, adr) : null} onPhoto={(el) => cover && openPhotos([cover], el)} />
      {!!t.get('deletedAt') && <Notice tone="danger" className="mx-3 mb-4">{tr('common.deleted-by', { t: whoName(doc, t.get('deletedBy')) })}</Notice>}
      <div className={cn('grid grid-cols-1 items-start', hasMap && '@3xl/page:grid-rows-[auto_1fr] @3xl/page:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @5xl/page:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]')}>
        {/* what is still to be planned comes first, on the phone also before the map */}
        <div className="min-w-0">
          <TasksGroup event={event}>{!t.get('deletedAt') && <AddSubEvent event={event} className="pl-3.5" />}</TasksGroup>
          {daysFirst && days}
        </div>
        {!way && adr && hasMap && (
          <div className="min-w-0 @3xl/page:col-start-2 @3xl/page:row-span-2 @3xl/page:row-start-1">
            <PlaceOf prop={adr} onOpen={() => showPlaces(id)} />
          </div>
        )}
        {way && (
          <div className="mx-3 mb-4 @3xl/page:col-start-2 @3xl/page:row-span-2 @3xl/page:row-start-1 @3xl/page:ml-1">
            <div className={cn('relative h-[32dvh] @3xl/page:h-[calc(100dvh-var(--page-top)-1.5rem)]', card, 'bg-[#f3f1ec] shadow-md dark:bg-[#2b2c30]')}>
              <Suspense>
                <JourneyMap key={id} journey={journey} mark={adr && addressMark(doc, adr)} day={day} sheets={onMap} onOpen={() => showPlaces(id)} />
              </Suspense>
            </div>
          </div>
        )}
        <div className="min-w-0">
          {guests.length + hosts.length > 0 && <People event={event} hosts={hosts} guests={guests} />}
          {momentOf(event.start) && (
            <Suspense>
              <EventDay event={event} />
            </Suspense>
          )}
          {!t.get('deletedAt') && <FactsSection on={[id]} />}
          {main && (
            <Group>
              <ListRow onClick={() => select({ kind: 'event', id: main.id })}>
                <CalendarClock className="size-5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{main.title}</span>
              </ListRow>
            </Group>
          )}
          <Notes thing={t} placeholder={NOTE} />
          {journey.by.length > 1 && (
            <div className="mx-3 mb-4 flex flex-wrap gap-2">
              <Chip on={!by} onClick={() => setBy('')}>
                {tr('common.all')}
              </Chip>
              {journey.by.map((who, i) => (
                <Chip key={who} on={by === who} onClick={() => setBy(by === who ? '' : who)}>
                  <span className="-ml-2 rounded-full p-0.5" style={{ background: WAY_COLORS[i % WAY_COLORS.length] }}>
                    <ThingAvatar thing={getThing(doc, who)} size={22} mark={false} />
                  </span>
                  {firstName(doc, who)}
                </Chip>
              ))}
            </div>
          )}
          {sheets.all.length > 0 && <div className="mx-3 mb-8 grid grid-cols-1 gap-4">{sheets.all.map(showSheet)}</div>}
          {!daysFirst && days}
          {undated.length > 0 && (
            <Group title={tr('common.no-date')}>
              {undated.map((e) => (
                <EventRow key={e.id} event={e} />
              ))}
            </Group>
          )}
        </div>
      </div>
      <DocumentsGroup id={id} />
      <UsageFooter id={id} stamps={t} />
    </div>
  )
}

/** Where it was, with the same map as on the page of that place. */
function PlaceOf({ prop, onOpen }: { prop: YProp; onOpen: () => void }) {
  const { doc } = useApp(), { parts, geo } = whereIs(doc, prop), at = geo ? undefined : placeOf(parts), mark = addressMark(doc, prop)
  if (at && at.entry.kind !== 'house') return <PlacePanel facet={at.target.facet} parts={at.target.parts} mark={mark} onOpen={onOpen} />
  return <PlaceSpot place={{ name: '', parts, geo }} mark={mark} fixed low onOpen={onOpen} />
}

const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <button className={cn('flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-medium transition active:scale-95', on ? 'bg-primary text-primary-foreground' : 'bg-black/5 hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15')} aria-pressed={on} onClick={onClick}>
    {children}
  </button>
)

/** Like the top of a person: the day in the middle, below it name, time and place. As soon as there is a photo of it, the day stands on its lower edge. */
function Head({ event, cover, place, query, onPhoto }: { event: EventInfo; cover?: Media; place: string; query: MapQuery | null; onPhoto: (el: HTMLElement) => void }) {
  const small = useMediaSrc(cover, 400), large = useMediaSrc(cover, 1600), wide = useWide()
  return (
    <>
      {cover && (
        <button data-media={cover.id} className="relative mx-3 block h-[clamp(15rem,36cqw,26rem)] w-[calc(100%-1.5rem)] overflow-hidden rounded-3xl bg-foreground/10 shadow-xs" title={tr('common.photo-open')} onClick={(e) => onPhoto(e.currentTarget)}>
          {(large ?? small) && <img src={large ?? small} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />}
        </button>
      )}
      <Hero
        picture={
          <span className={cn('rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10 [&>span]:bg-transparent', cover && '-mt-14 shadow-md')}>
            <DateTile event={event} size={80} />
          </span>
        }
      >
        <h2 className={cn(wide ? wideTitleClass : titleClass, 'mt-2 max-w-full wrap-anywhere')}>{event.title}<ThingAreas thing={event.t} className="ml-2" /></h2>
        <TypePicker thing={event.t} quiet className="text-sm text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{whenText(event) || tr('common.no-date-yet')}</p>
        {place && place !== event.title && <MapMenu query={query} render={<p className={cn('text-sm text-muted-foreground', noCallout)} />}>{place}</MapMenu>}
      </Hero>
    </>
  )
}

/** How many are listed until all are asked for. */
const FIRST = 9

/** Who organised it and who was there, in one list: who they are and what they were there. */
function People({ event, hosts, guests }: { event: EventInfo; hosts: Who[]; guests: Who[] }) {
  const { doc, user, clickThing } = useApp()
  const [all, setAll] = useState(false)
  const people = [...new Set([...hosts, ...guests].map((p) => p.id))].map((id) => {
    const as = [hosts, guests].map((l) => l.find((p) => p.id === id)), t = getThing(doc, id)
    const roles = [as[0] && tr('eventEditor.host'), as[1] && tr('eventPage.guest')].filter((x) => !!x)
    return { id, t, roles, nick: as[0]?.nick ?? as[1]?.nick, sub: kindOf(t) === KIND.org ? orgSubInfo(doc, id, t) : personSubInfo(doc, id, t) }
  })
  const about = (p: (typeof people)[number]) => {
    const it = aboutThing(doc, p.id)
    return { text: [it.text, p.nick?.name, ...p.roles].join('\n'), facets: it.facets }
  }
  const few = firstOf(people, FIRST), rest = people.slice(few.length)
  return (
    <FindGroup title={`${isUpcoming(event) ? tr('eventEditor.who-comes') : tr('eventEditor.who-was-there')} (${people.length})`} least={FIRST + 1} items={people} about={about} rows={(found, finding) => (<>
      {(all || finding ? found : few).map(({ id, t, sub, roles, nick }) => (
        <ListRow key={id} data-person-menu={id} onClick={() => clickThing(id, false)}>
          <ThingAvatar thing={t} size={36} />
          <RowText title={displayName(t)} sub={sub}>
            <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1.5">
              {roles.map((r) => <RowTag key={r}>{r}</RowTag>)}
              {nick && <RowLine>{tr('eventRow.as', { name: nick.name })}</RowLine>}
            </span>
          </RowText>
          {id === user && <span className="shrink-0 self-start text-2xs leading-5 text-muted-foreground">{tr('closest.me')}</span>}
        </ListRow>
      ))}
      {!all && !finding && rest.length > 0 && <MoreRow down icon={<Users />} title={tr('common.show-all-n', { n: people.length })} sub={rest.slice(0, 8).map((p) => firstName(doc, p.id)).join(', ')} onClick={() => setAll(true)} />}
      {all && !finding && rest.length > 0 && (
        <button className="w-full px-3 py-2.5 text-center text-sm text-primary hover:bg-muted/50" onClick={() => setAll(false)}>
          {tr('common.show-less')}
        </button>
      )}
    </>)} />
  )
}

const severalDays = (e: EventInfo) => {
  const [from, to] = firstAndLastDay(e) ?? ['', '']
  return (daysBetween(from, to) ?? 0) > (momentOf(e.start) ? 1 : 0)
}

/** The parts of the event on that day. */
const partsOf = (c: Chapter) => c.stops.flatMap((s) => (s.k === 'event' && s.part ? [s.e] : []))

/** One day: its notes, its maps, and what happened in the order it did. */
function Day({ event, chapter, clocks, number, named, photos, onNote, children }: { event: EventInfo; chapter: Chapter; /** parts have a time of day, on one of the days */ clocks: boolean; number: number; named: boolean; photos: Media[]; onNote: () => void; children: ReactNode }) {
  const { doc } = useApp(), parts = partsOf(chapter), program = programOf(doc, parts, event)
  /** parts that follow each other stand on one line, in between what else there was; with hours of their own they stand above it */
  const stops: (Stop | EventInfo[])[] = []
  for (const s of chapter.stops) {
    const last = stops[stops.length - 1]
    if (s.k !== 'event' || !s.part) stops.push(s)
    else if (program.view !== 'line' || program.beside.includes(s.e)) continue
    else if (Array.isArray(last)) last.push(s.e)
    else stops.push([s.e])
  }
  return (
    <section data-day={chapter.date} className={cn('mx-3 scroll-mt-(--page-top)', named ? 'mb-8' : 'mb-4')}>
      {named && (
        <div className="mb-2 flex items-end gap-3 px-1">
          <div className="min-w-0 flex-1">
            {number > 0 && <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{tr('eventPage.day-n', { number })}</p>}
            <h3 className="text-xl font-semibold tracking-tight">{weekdayText(`${chapter.date}T12:00`)}</h3>
          </div>
          <IconButton title={tr('eventPage.note-add')} onClick={onNote}>
            <NotebookPen className="size-4.5" />
          </IconButton>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3">
        {children}
        {program.view !== 'line' && <div className={card}><DayProgram main={event} events={parts} /></div>}
        {program.view === 'line' && program.beside.length > 0 && <div className={cn(card, '[&>:last-child]:border-0')}><BesideRows main={event} events={program.beside} /></div>}
        {stops.map((s) => (Array.isArray(s) ? <div key={s[0].id} className={card}><PartsLine main={event} events={s} clocks={clocks} /></div> : <StopRow key={s.key} stop={s} photos={photos} />))}
      </div>
    </section>
  )
}

function StopRow({ stop: s, photos }: { stop: Stop; photos: Media[] }) {
  const { doc, select, clickThing } = useApp()
  if (s.k === 'photos') {
    const from = clockText(s.at), to = clockText(s.to)
    return (
      <div data-stop={s.key}>
        <p className="mb-1.5 px-1 text-xs text-muted-foreground tabular-nums">{[from === to ? from : `${from} – ${to}`, s.name].filter(Boolean).join(' · ')}</p>
        <PhotoRows photos={s.photos} all={photos} />
      </div>
    )
  }
  const people = s.k === 'visit' ? s.who : eventPeople(doc, s.e.t, 'guest').map((p) => p.id)
  const title = s.k === 'visit' ? s.name : s.e.title, sub = s.k === 'visit' ? '' : eventPlace(s.e.t)
  const open = () => (s.k === 'event' ? select({ kind: 'event', id: s.e.id }) : s.place ? select({ kind: 'place', id: s.place }) : clickThing(s.who[0], false))
  return (
    <button data-stop={s.key} className={cn(card, 'flex w-full items-center gap-3 px-3 py-2.5 text-left hover:brightness-98')} onClick={open}>
      {s.allDay ? <MapPin className="size-5 shrink-0 text-muted-foreground" /> : <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{clockText(s.at)}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{title}</span>
        {sub && sub !== title && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
      </span>
      {people.length > 0 && (
        <span className="flex shrink-0 -space-x-1.5">
          {people.slice(0, 5).map((id) => (
            <ThingAvatar key={id} thing={getThing(doc, id)} size={26} className="ring-2 ring-background" />
          ))}
        </span>
      )}
    </button>
  )
}
