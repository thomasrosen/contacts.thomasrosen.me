import { CalendarDays, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { eventOf, isUpcoming, liveEvents, newestFirst, splitWhen, type EventInfo } from '@/model/events'
import { getThing, kindOf } from '@/model/ops'
import { MONTH_NAMES, parseDateParts } from '@/model/period'
import { getRoots, KIND } from '@/model/schema'
import { cn } from '@/lib/utils'
import { EventRow } from './EventRow'
import { Group } from './Grouped'
import { MainViewNav } from './MainViewSwitch'

/** The month an event stands under: "Dezember 2026", only "2015" when the month is not known. */
function headingOf(e: EventInfo) {
  const { y, m } = parseDateParts(splitWhen(e.start || e.end).date)
  return !y ? 'Ohne Datum' : m ? `${MONTH_NAMES[m - 1]} ${y}` : String(y)
}

/** Neighbours with the same heading together. */
function byMonth(events: EventInfo[]) {
  const groups: { title: string; events: EventInfo[] }[] = []
  for (const e of events) {
    const title = headingOf(e), last = groups[groups.length - 1]
    if (last?.title === title) last.events.push(e)
    else groups.push({ title, events: [e] })
  }
  return groups
}

/** All events: what comes next on top, then what has been, newest first. */
export function Events() {
  const { doc, selection, compact } = useApp()
  useDocVersion(doc, { throttleMs: 300 })
  const [trashOpen, setTrashOpen] = useState(false)
  const all = liveEvents(doc).sort(newestFirst)
  const next = all.filter((e) => isUpcoming(e)).reverse()
  const past = all.filter((e) => !next.includes(e))
  const deleted = [...getRoots(doc).things]
    .filter(([, t]) => kindOf(t) === KIND.event && t.get('deletedAt'))
    .map(([id]) => eventOf(id, getThing(doc, id)!))
    .sort(newestFirst)
  const editing = selection.kind !== 'none'

  return (
    <div className="absolute inset-0 bg-[#fafafa] pl-(--pane-l) dark:bg-background">
      <div className="h-full overflow-y-auto overscroll-contain">
        <div
          className={cn('mx-auto max-w-2xl pr-(--edge-r) pl-(--edge-l) transition-[padding] duration-200', editing && !compact && 'max-w-[calc(42rem+27.5rem)] pr-[27.5rem]')}
          style={{ paddingTop: compact ? 'calc(var(--toolbar-top) + 0.75rem)' : 'calc(var(--toolbar-top) + 4.5rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}
        >
          <h1 className="mb-5 px-6 text-2xl font-semibold tracking-tight sm:text-3xl">Termine</h1>
          {!all.length && (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <CalendarDays className="size-10 text-muted-foreground" />
              <p className="font-medium">Noch keine Termine</p>
              <p className="max-w-96 text-sm text-muted-foreground">Trag ein, was war oder was kommt: wann, wo, wer veranstaltet hat und wer da war.</p>
            </div>
          )}
          {next.length > 0 && (
            <Group title="Als Nächstes">
              {next.map((e) => (
                <EventRow key={e.id} event={e} people />
              ))}
            </Group>
          )}
          {byMonth(past).map((g) => (
            <Group key={g.title + g.events[0].id} title={g.title}>
              {g.events.map((e) => (
                <EventRow key={e.id} event={e} people />
              ))}
            </Group>
          ))}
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
      <div className="pointer-events-none absolute right-(--edge-r) left-[calc(var(--pane-l,0px)+var(--edge-l))] flex gap-2 [&>*]:pointer-events-auto" style={{ top: 'var(--toolbar-top)' }}>
        <MainViewNav />
      </div>
    </div>
  )
}
