import { FactsGroup } from './facts/FactsGroup'
import { CalendarClock, MapPin, NotebookPen } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { useMediaSrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { addDays, daysBetween, eventOf, eventPeople, eventPlace, eventsAbove, splitWhen, subEvents, whenText, type EventInfo } from '@/model/events'
import { geoEntry, useGeoVersion } from '@/model/geoCache'
import { isLoadingPlace, loadPlaces } from '@/model/geoFetch'
import { journeyOf, WAY_COLORS, type Chapter, type Stop } from '@/model/journey'
import { laidOn, sheetsOf, type JourneySheet as Sheet } from '@/model/journeySheets'
import type { Media } from '@/model/media'
import { library, useMediaVersion } from '@/model/mediaStore'
import { addProp, displayName, getThing, kindOf, propsOf, propValue, removeProp, val, whoName } from '@/model/ops'
import { KIND } from '@/model/schema'
import { laid } from '@/model/sheetLaid'
import { wideTitleClass } from './Columns'
import { DateTile, EventRow } from './EventRow'
import { Group } from './Grouped'
import { JourneySheet } from './JourneySheet'
import { NoteDialog, NotePreview } from './Notes'
import { DocumentsGroup } from './doc/DocumentsGroup'
import { showPhoto } from './photo/open'
import { PhotoRows } from './photo/PhotoRows'
import { ThingAvatar } from './ThingAvatar'
import { UsageFooter } from './Usage'

const JourneyMap = lazy(() => import('./JourneyMap'))

const card = 'overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10'
const NOTE = 'Was war los? …'

const clock = (at: number) => new Date(at).toLocaleTimeString('de-DE', { hour: 'numeric', minute: '2-digit' })
const dayName = (date: string) => new Date(`${date}T12:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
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
 * An event big, to look at: what happened day by day with its photos, notes and parts, next to a
 * map with the way, which follows while one reads. A journey and a single evening are the same
 * thing here, there is only more or less of it (model/journey.ts). Edited in the panel (EventEditor).
 */
export function EventPage({ id }: { id: string }) {
  const { doc, user, compact, select, clickThing } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), geo = useGeoVersion()
  const [by, setBy] = useState('')
  const [day, setDay] = useState<string | null>(null)
  const [noteOpen, setNoteOpen] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const t = getThing(doc, id)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const journey = useMemo(() => (t ? journeyOf(doc, eventOf(id, t), by) : null), [doc, id, t, by, version, media, geo])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sheets = useMemo(() => journey && sheetsOf(journey, library().live.flatMap((m) => laid(m) ?? [])), [journey, media])
  const onMap = useMemo(() => (sheets ? laidOn(sheets, day) : []), [sheets, day])
  const target = journey?.target
  useEffect(() => {
    if (target && !geoEntry(target.key) && !isLoadingPlace(target.key) && navigator.onLine) void loadPlaces([target])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.key])

  const many = (journey?.chapters.length ?? 0) > 1
  // the day that is being read is the one on the map; on top it shows all of them
  useEffect(() => {
    const el = root.current?.closest<HTMLElement>('[data-page]')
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
  const openPhotos = useCallback((list: Media[], el: HTMLElement) => showPhoto(list[0].id, { from: el, list: (photos ?? list).map((m) => m.id) }), [photos])
  const showStop = useCallback((key: string) => {
    const el = root.current?.querySelector<HTMLElement>(`[data-stop="${CSS.escape(key)}"]`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [])

  if (!t || !journey || !sheets) return <p className="p-4 text-sm text-muted-foreground">Nicht gefunden.</p>
  const event = eventOf(id, t)
  const hosts = eventPeople(doc, t, 'host').map((p) => p.id), own = eventPeople(doc, t, 'guest').map((p) => p.id)
  const above = eventsAbove(doc, event), main = above[0]
  const guests = own.length ? own : (above.map((e) => eventPeople(doc, e.t, 'guest').map((p) => p.id)).find((l) => l.length) ?? [])
  const place = [event, ...above].map((e) => eventPlace(e.t)).find(Boolean)
  const cover = coverOf(journey.photos, guests)
  const showSheet = (s: Sheet) => <JourneySheet key={s.l.key} sheet={s} by={journey.by} onPhotos={openPhotos} onStop={showStop} />
  const notes = propsOf(t, 'note').filter(([, p]) => !p.get('day'))
  const dated = new Set(journey.chapters.flatMap((c) => c.items.map((x) => x.key)))
  const undated = subEvents(doc, id).filter((e) => !dated.has(e.id))
  const first = splitWhen(event.start).date
  const hasMap = !!journey.area || journey.legs.length > 0 || journey.chapters.some((c) => c.items.some((x) => x.spot))
  const addNote = (date?: string) => setNoteOpen(addProp(doc, user, t, 'note', { text: true, ...(date ? { extra: { day: date } } : {}) }))
  const closeNote = () => {
    // a note left empty is not kept
    const p = propsOf(t, 'note').find(([nid]) => nid === noteOpen)?.[1]
    if (noteOpen && p && !propValue(p).trim()) removeProp(doc, user, t, noteOpen)
    setNoteOpen(null)
  }
  const note = ([propId, prop]: (typeof notes)[number]) => {
    const author = String(prop.get('createdBy') ?? ''), who = getThing(doc, author)
    return (
      <div key={propId} className={cn('flex items-start py-0.5', who && 'pl-3')}>
        {who && (
          <button className="mt-2.5 rounded-full" title={whoName(doc, author)} onClick={() => clickThing(author, false)}>
            <ThingAvatar thing={who} size={24} />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <NotePreview thing={t} propId={propId} prop={prop} removable={false} placeholder={NOTE} onOpen={() => setNoteOpen(propId)} />
        </div>
      </div>
    )
  }

  return (
    <div ref={root} className={cn('mx-auto', !hasMap && 'max-w-3xl')}>
      <Head event={event} cover={cover} place={place ?? ''} onPhoto={(el) => cover && openPhotos([cover], el)} />
      {!!t.get('deletedAt') && <p className="mx-3 mb-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">Gelöscht (von {whoName(doc, t.get('deletedBy'))}).</p>}
      <div className={cn('grid grid-cols-1 items-start', hasMap && '@3xl/page:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @5xl/page:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]')}>
        {hasMap && (
          <div className="sticky top-0 z-10 mx-3 mb-4 @3xl/page:order-last @3xl/page:top-(--page-top) @3xl/page:ml-1">
            <div className={cn('relative h-[32dvh] @3xl/page:h-[calc(100dvh-var(--page-top)-1.5rem)]', card, 'bg-[#f3f1ec] shadow-md dark:bg-[#2b2c30]')}>
              <Suspense>
                <JourneyMap key={id} journey={journey} title={place || event.title} day={day} sheets={onMap} onEvent={showStop} onPhotos={openPhotos} />
              </Suspense>
            </div>
          </div>
        )}
        <div className="min-w-0">
          {guests.length + hosts.length > 0 && <People hosts={hosts} guests={guests.filter((g) => !hosts.includes(g))} />}
          {!t.get('deletedAt') && <FactsGroup id={id} guests={[...hosts, ...guests]} />}
          {main && (
            <Group>
              <button className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50" onClick={() => select({ kind: 'event', id: main.id })}>
                <CalendarClock className="size-5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{main.title}</span>
              </button>
            </Group>
          )}
          <Group>
            {notes.map(note)}
            <button className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm text-muted-foreground hover:bg-muted/50" onClick={() => addNote()}>
              <NotebookPen className="size-5 shrink-0" /> Notiz
            </button>
          </Group>
          {journey.by.length > 1 && (
            <div className="mx-3 mb-4 flex flex-wrap gap-2">
              <Chip on={!by} onClick={() => setBy('')}>
                Alle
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
          {journey.chapters.map((c) => (
            <Day key={c.date} chapter={c} number={many ? (daysBetween(first, c.date) ?? -1) + 1 : 0} named={many || (!!first && c.date !== first && c.date !== addDays(first, 1))} photos={journey.photos} onNote={() => addNote(c.date)}>
              {c.notes.length > 0 && <div className={cn(card, 'divide-y')}>{c.notes.map((n) => note([n.propId, n.prop]))}</div>}
              {sheets.days.get(c.date)?.map(showSheet)}
            </Day>
          ))}
          {undated.length > 0 && (
            <Group title="Ohne Datum">
              {undated.map((e) => (
                <EventRow key={e.id} event={e} />
              ))}
            </Group>
          )}
        </div>
      </div>
      <DocumentsGroup id={id} />
      <UsageFooter id={id} stamps={t} />
      <NoteDialog thing={t} propId={noteOpen} placeholder={NOTE} onClose={closeNote} />
    </div>
  )
}

const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => (
  <button className={cn('flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-medium transition active:scale-95', on ? 'bg-primary text-primary-foreground' : 'bg-black/5 hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15')} aria-pressed={on} onClick={onClick}>
    {children}
  </button>
)

/** Name, time and place, on a photo of it as soon as there is one. */
function Head({ event, cover, place, onPhoto }: { event: EventInfo; cover?: Media; place: string; onPhoto: (el: HTMLElement) => void }) {
  const small = useMediaSrc(cover, 400), large = useMediaSrc(cover, 1600), when = whenText(event) || 'Noch kein Datum'
  if (!cover)
    return (
      <div className="flex items-center gap-4 px-6 pt-2 pb-6">
        <span className="rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10 [&>span]:bg-transparent">
          <DateTile event={event} size={80} />
        </span>
        <div className="min-w-0">
          <h2 className={cn(wideTitleClass, 'wrap-anywhere')}>{event.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{when}</p>
          {place && <p className="text-sm text-muted-foreground">{place}</p>}
        </div>
      </div>
    )
  return (
    <button data-media={cover.id} className="relative mx-3 mb-4 block h-[clamp(15rem,36cqw,26rem)] w-[calc(100%-1.5rem)] overflow-hidden rounded-3xl bg-foreground/10 text-left text-white shadow-xs" title="Foto öffnen" onClick={(e) => onPhoto(e.currentTarget)}>
      {(large ?? small) && <img src={large ?? small} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />}
      <span className="absolute inset-0 bg-linear-to-t from-black/70 via-black/15 to-transparent" />
      <span className="absolute inset-x-0 bottom-0 block p-5 @3xl/page:p-7">
        <span className="block text-3xl font-semibold tracking-tight text-balance wrap-anywhere @3xl/page:text-5xl">{event.title}</span>
        <span className="mt-1.5 block text-sm text-white/90 @3xl/page:text-base">{[when, place].filter((x) => x && x !== event.title).join(' · ')}</span>
      </span>
    </button>
  )
}

/** How many are there before the rest is asked for. */
const FACES = 12

function People({ hosts, guests }: { hosts: string[]; guests: string[] }) {
  const { doc, clickThing } = useApp()
  const [all, setAll] = useState(false)
  const list = [...hosts, ...guests], shown = all || list.length <= FACES + 1 ? list : list.slice(0, FACES)
  return (
    <div className="mx-3 mb-4 flex flex-wrap gap-x-1 gap-y-2">
      {shown.map((id) => (
        <button key={id} className="flex w-16 flex-col items-center gap-1 rounded-xl py-1 transition hover:bg-black/5 dark:hover:bg-white/10" title={hosts.includes(id) ? `${displayName(getThing(doc, id))} (Veranstalter)` : displayName(getThing(doc, id))} onClick={() => clickThing(id, false)}>
          <ThingAvatar thing={getThing(doc, id)} size={44} />
          <span className={cn('w-full truncate px-0.5 text-center text-xs', hosts.includes(id) && 'font-semibold')}>{firstName(doc, id)}</span>
        </button>
      ))}
      {shown.length < list.length && (
        <button className="flex w-16 flex-col items-center rounded-xl py-1 hover:bg-black/5 dark:hover:bg-white/10" onClick={() => setAll(true)}>
          <span className="flex size-11 items-center justify-center rounded-full bg-black/5 text-sm font-medium dark:bg-white/10">+{list.length - shown.length}</span>
        </button>
      )}
    </div>
  )
}

/** One day: its notes, its maps, and what happened in the order it did. */
function Day({ chapter, number, named, photos, onNote, children }: { chapter: Chapter; number: number; named: boolean; photos: Media[]; onNote: () => void; children: ReactNode }) {
  return (
    <section data-day={chapter.date} className="mx-3 mb-8 scroll-mt-(--page-top)">
      {named && (
        <div className="mb-2 flex items-end gap-3 px-1">
          <div className="min-w-0 flex-1">
            {number > 0 && <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Tag {number}</p>}
            <h3 className="text-xl font-semibold tracking-tight">{dayName(chapter.date)}</h3>
          </div>
          <button className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-black/5 dark:hover:bg-white/10" title="Notiz hinzufügen" aria-label={`Notiz zu ${dayName(chapter.date)} hinzufügen`} onClick={onNote}>
            <NotebookPen className="size-4.5" />
          </button>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3">
        {children}
        {chapter.stops.map((s) => (
          <StopRow key={s.key} stop={s} photos={photos} />
        ))}
      </div>
    </section>
  )
}

function StopRow({ stop: s, photos }: { stop: Stop; photos: Media[] }) {
  const { doc, select, clickThing } = useApp()
  if (s.k === 'photos') {
    const from = clock(s.at), to = clock(s.to)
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
      {s.allDay ? <MapPin className="size-5 shrink-0 text-muted-foreground" /> : <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{clock(s.at)}</span>}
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
