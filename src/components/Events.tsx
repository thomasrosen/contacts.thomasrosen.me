import { CalendarDays, ChevronRight, ListFilter, Search, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type Ref } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { eventOf, isAfterToday, liveEvents, monthOf, newestFirst, ownEvents, searchEvents, type EventInfo } from '@/model/events'
import { kindOf } from '@/model/ops'
import { getRoots, KIND } from '@/model/schema'
import { LIST_KINDS, searchDays, specialDays, type ListKind, type SpecialDay } from '@/model/specialDays'
import { useUi } from '@/state/ui'
import { cn } from '@/lib/utils'
import { SwitchRow } from './calendar/setting-row'
import { EventRow, SpecialDayRow } from './EventRow'
import { Group } from './Grouped'
import { floatSurface, MainViewNav } from './MainViewSwitch'
import { Button } from './ui/button'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'

type Entry = EventInfo | SpecialDay
type Month = { title: string; entries: Entry[] }

/** Neighbours with the same heading together. */
function byMonth(entries: Entry[]) {
  const groups: Month[] = []
  for (const e of entries) {
    const title = monthOf(e), last = groups[groups.length - 1]
    if (last?.title === title) last.entries.push(e)
    else groups.push({ title, entries: [e] })
  }
  return groups
}

/** Where today is among the events; those of today stand right below it. */
function TodayMark({ ref }: { ref: Ref<HTMLDivElement> }) {
  const [today] = useState(() => new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }))
  return (
    <div ref={ref} className="mx-3 mb-4 flex items-center gap-3" role="separator" aria-label={`Heute, ${today}`}>
      <span className="rounded-full bg-red-500 px-2.5 py-1 text-xs leading-none font-semibold text-white">Heute</span>
      <span className="text-xs font-medium text-red-600 dark:text-red-400">{today}</span>
      <span className="h-px flex-1 bg-red-500/50" />
    </div>
  )
}

/** Chooses what the list shows: events, birthdays, other special days, all of it or nothing. */
function KindFilter({ hidden, onChange }: { hidden: ListKind[]; onChange: (hidden: ListKind[]) => void }) {
  return (
    <Popover>
      <PopoverTrigger
        className={cn('flex size-12 shrink-0 items-center justify-center rounded-full', floatSurface, hidden.length ? 'bg-primary text-primary-foreground hover:bg-primary/80' : 'hover:bg-sidebar-accent')}
        title="Anzeigen"
        aria-label={hidden.length ? 'Anzeigen (manches ist ausgeblendet)' : 'Anzeigen'}
      >
        <ListFilter className="size-5" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 max-w-[calc(100vw-1.5rem)] gap-0 p-0">
        <p className="px-3 pt-3 pb-1 text-sm font-medium">Anzeigen</p>
        {LIST_KINDS.map((k) => (
          <SwitchRow key={k.id} label={k.label} checked={!hidden.includes(k.id)} onChange={(on) => onChange(on ? hidden.filter((x) => x !== k.id) : [...hidden, k.id])} />
        ))}
        <div className="grid grid-cols-2 gap-2 p-3 pt-2">
          <Button variant="secondary" size="sm" disabled={!hidden.length} onClick={() => onChange([])}>
            Alles
          </Button>
          <Button variant="secondary" size="sm" disabled={hidden.length === LIST_KINDS.length} onClick={() => onChange(LIST_KINDS.map((k) => k.id))}>
            Nichts
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** What of the next event above today stays visible after jumping there. */
const PEEK = 96

/** All events and special days in one list, the newest on top; it opens where today is. */
export function Events() {
  const { doc, selection, compact } = useApp()
  useDocVersion(doc, { throttleMs: 300 })
  const [trashOpen, setTrashOpen] = useState(false)
  const query = useUi((u) => u.eventQuery)
  const setQuery = (eventQuery: string) => useUi.getState().set({ eventQuery })
  const scroller = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), today = useRef<HTMLDivElement>(null)
  const hidden = useUi((u) => u.eventsHidden)
  const setHidden = (eventsHidden: ListKind[]) => useUi.getState().set({ eventsHidden })
  const withEvents = !hidden.includes('event')
  const events = withEvents ? liveEvents(doc) : [], days = specialDays(doc).filter((d) => !hidden.includes(d.kind))
  // a search finds the parts of events too, each on its own
  const searching = !!query.trim(), any = events.length + days.length > 0
  const found: Entry[] = [...(searching ? searchEvents(doc, events, query) : ownEvents(doc, events)), ...(searching ? searchDays(doc, days, query) : days)].sort(newestFirst)
  const ahead = found.filter((e) => isAfterToday(e))
  const months = byMonth(ahead), past = byMonth(found.slice(ahead.length))
  // the month goes on below today: its name is not repeated
  const goesOn = months.length > 0 && past[0]?.title === months[months.length - 1].title
  const deleted = searchEvents(
    doc,
    [...getRoots(doc).things].filter(([, t]) => withEvents && kindOf(t) === KIND.event && t.get('deletedAt')).map(([id, t]) => eventOf(id, t)),
    query,
  ).sort(newestFirst)
  const editing = selection.kind !== 'none'

  const toToday = (behavior: ScrollBehavior) => {
    const box = scroller.current, mark = today.current
    if (!box || !mark || !bar.current) return
    box.scrollTo({ top: box.scrollTop + mark.getBoundingClientRect().top - bar.current.getBoundingClientRect().bottom - PEEK, behavior })
  }
  // opened, or the search was cleared: where today is; while searching: from the top
  useLayoutEffect(() => {
    if (!searching) toToday('instant')
  }, [searching, any, hidden])
  useLayoutEffect(() => {
    if (query.trim()) scroller.current?.scrollTo({ top: 0 })
  }, [query])

  const group = (g: Month, title: string | undefined) => (
    <Group key={g.title + g.entries[0].id} title={title}>
      {g.entries.map((e) => ('what' in e ? <SpecialDayRow key={e.id} day={e} /> : <EventRow key={e.id} event={e} people parts={!searching} />))}
    </Group>
  )

  return (
    <div className="absolute inset-0 bg-[#fafafa] pl-(--pane-l) dark:bg-background">
      <h1 className="sr-only">Termine</h1>
      <div ref={scroller} className="h-full overflow-y-auto overscroll-contain">
        <div
          className={cn('mx-auto max-w-2xl pr-(--edge-r) pl-(--edge-l) transition-[padding] duration-200', editing && !compact && 'max-w-[calc(42rem+27.5rem)] pr-[27.5rem]')}
          style={{ paddingTop: 'calc(var(--toolbar-top) + 4.25rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}
        >
          {!any && !withEvents && (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <CalendarDays className="size-10 text-muted-foreground" />
              <p className="font-medium">{hidden.length === LIST_KINDS.length ? 'Alles ausgeblendet' : 'Keine Einträge'}</p>
              <Button variant="secondary" onClick={() => setHidden([])}>
                Alles anzeigen
              </Button>
            </div>
          )}
          {!any && withEvents && (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <CalendarDays className="size-10 text-muted-foreground" />
              <p className="font-medium">Noch keine Termine</p>
              <p className="max-w-96 text-sm text-muted-foreground">Trag ein, was war oder was kommt: wann, wo, wer veranstaltet hat und wer da war.</p>
            </div>
          )}
          {any && !found.length && <p className="px-6 py-16 text-center text-sm text-muted-foreground">Nichts passt zu „{query.trim()}“.</p>}
          {months.map((g) => group(g, g.title))}
          {found.length > 0 && <TodayMark ref={today} />}
          {past.map((g, i) => group(g, i === 0 && goesOn ? undefined : g.title))}
          {deleted.length > 0 && (
            <>
              <button className="mx-6 mb-2 flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" aria-expanded={trashOpen} onClick={() => setTrashOpen(!trashOpen)}>
                <ChevronRight className={cn('size-4 transition-transform', trashOpen && 'rotate-90')} /> Gelöschte Termine ({deleted.length})
              </button>
              {trashOpen && (
                <Group>
                  {deleted.map((e) => (
                    <EventRow key={e.id} event={e} people />
                  ))}
                </Group>
              )}
            </>
          )}
        </div>
      </div>
      {/* phone: the page scrolls under the floating header; a soft fade keeps the header readable */}
      {compact && <div className="pointer-events-none absolute inset-x-0 top-0 h-[calc(var(--toolbar-top)-0.5rem)] bg-gradient-to-b from-[#fafafa] via-[#fafafa]/85 to-transparent dark:from-background dark:via-background/85" />}
      <div
        ref={bar}
        className="pointer-events-none absolute right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--edge-l))] flex gap-2 transition-[right] duration-200 [&>*]:pointer-events-auto"
        style={{ top: 'var(--toolbar-top)' }}
      >
        <MainViewNav />
        <label className={cn('flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full pr-1.5 pl-4 sm:max-w-80', floatSurface)}>
          <Search className="size-5 shrink-0 text-muted-foreground" />
          <input
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            value={query}
            placeholder="Termine suchen"
            aria-label="Termine suchen"
            enterKeyHint="search"
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground" title="Suche leeren" aria-label="Suche leeren" onClick={() => setQuery('')}>
              <X className="size-4.5" />
            </button>
          )}
        </label>
        <KindFilter hidden={hidden} onChange={setHidden} />
        <button className={cn('flex h-12 shrink-0 items-center rounded-full px-5 text-base font-medium hover:bg-sidebar-accent disabled:text-muted-foreground', floatSurface)} title="Zu heute springen" disabled={!found.length} onClick={() => toToday('smooth')}>
          Heute
        </button>
      </div>
    </div>
  )
}
