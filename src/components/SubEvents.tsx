import { tr } from '@/i18n'
import { ListRow, RowText } from '@/components/ListRow'
import { CalendarClock, ChevronRight, Link } from '@/components/icons'
import { lazy, Suspense, useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { createSubEvent, eventPeople, linkSubEvent, linkableEvents, searchEvents, partsByDay, splitWhen, subEventLabels, subEvents, unlinkSubEvent, whenText, type EventInfo } from '@/model/events'
import { partPlace, programOf } from '@/model/program'
import { cn } from '@/lib/utils'
import { getThing } from '@/model/ops'
import { AddRowContent, addRowClass, Group, RemoveButton } from './Grouped'
import { PickExisting } from './PickExisting'
import { MenuHelp } from './Help'
import { ThingAvatar } from './ThingAvatar'

// brings parts of the calendar along
const Program = lazy(() => import('./Program').then((m) => ({ default: m.Program })))

/**
 * The parts of an event as a timetable, day by day. `compact`: under the event in a list, always as a line,
 * where the day is only named if a part is on another one.
 */
export function PartsTimeline({ main, parts, compact }: { main: EventInfo; parts: EventInfo[]; compact?: boolean }) {
  const days = partsByDay(parts, main), clocks = days.some((d) => d.parts.some((p) => p.time))
  const named = !compact || days.some((d) => d.date !== splitWhen(main.start).date)
  return (
    <div className={cn('grid grid-cols-1', compact ? 'gap-1.5 pr-3 pb-2 pl-[60px]' : 'gap-3 py-3')}>
      {days.map((day) => (
        <section key={day.date}>
          {named && <h4 className={cn('px-2 font-medium', compact ? 'text-xs' : 'px-3 pb-0.5 text-sm')}>{day.title}</h4>}
          {compact ? <PartsLine main={main} events={day.parts.map((p) => p.event)} compact /> : <DayProgram main={main} events={day.parts.map((p) => p.event)} clocks={clocks} />}
        </section>
      ))}
    </div>
  )
}

/** The parts of one day, shown by how many take place at the same time (model/program.ts). */
export function DayProgram({ main, events, clocks }: { main: EventInfo; events: EventInfo[]; clocks?: boolean }) {
  const { doc } = useApp(), program = programOf(doc, events, main)
  return (
    <>
      <BesideRows main={main} events={program.beside} />
      {program.view === 'line' ? (
        <PartsLine main={main} events={events.filter((e) => !program.beside.includes(e))} clocks={clocks} />
      ) : (
        <Suspense>
          <Program main={main} program={program} />
        </Suspense>
      )}
    </>
  )
}

/** Above the others: what goes on beside them or has no hours of its own. */
export function BesideRows({ main, events }: { main: EventInfo; events: EventInfo[] }) {
  const { doc, select, selection } = useApp(), here = partPlace(doc, main, main)
  return partsByDay(events, main).flatMap((d) => d.parts).map(({ event: e, time, more }) => {
    const place = partPlace(doc, e, main)
    return (
      <div key={e.id} data-stop={e.id} className="border-b border-border/70">
        <ListRow data-pick={e.id} current={selection.kind === 'event' && selection.id === e.id} onClick={() => select({ kind: 'event', id: e.id })}>
          <RowText title={e.title} sub={[time, more, place !== here && place].filter(Boolean).join(' · ')} />
          <PartFaces event={e} />
        </ListRow>
      </div>
    )
  })
}

/** Parts that come one after the other: their times one below the other and beside them the parts on a line, as in the calendar (phase-list). */
export function PartsLine({ main, events, compact, clocks }: { main: EventInfo; events: EventInfo[]; compact?: boolean; /** leaves room for the times, as there are some on another day */ clocks?: boolean }) {
  const { doc, select, selection } = useApp()
  const parts = partsByDay(events, main).flatMap((d) => d.parts), timed = clocks || parts.some((p) => p.time), here = partPlace(doc, main, main)
  return (
    <ol className={cn(!compact && 'p-1')}>
      {parts.map(({ event: e, time, more }, i) => {
        const own = compact ? 0 : subEvents(doc, e.id).length, place = compact ? here : partPlace(doc, e, main)
        const info = compact ? '' : [more, place !== here && place, own && tr('subEvents.n-parts', { n: own })].filter(Boolean).join(' · ')
        const open = selection.kind === 'event' && selection.id === e.id
        const when = timed && <span className={cn('w-[5ch] shrink-0 text-right text-xs leading-5 text-muted-foreground tabular-nums', compact && 'leading-4')}>{time}</span>
        return (
          <li key={e.id} data-stop={e.id}>
            <button
              data-pick={e.id}
              className={cn('group/part flex w-full items-start rounded-lg px-2 text-left hover:bg-muted', compact ? 'gap-2 py-0.5 text-xs' : 'gap-3 py-1.5 text-sm', open && 'bg-primary/5')}
              aria-current={open || undefined}
              onClick={() => select({ kind: 'event', id: e.id })}
            >
              {!compact && when}
              {/* the dot, on the line from the part before to the next one of the day; without times below the signs of other rows */}
              <span className={cn('relative shrink-0 self-stretch', timed || compact ? 'w-2' : 'ml-0.5 w-5')} aria-hidden>
                <span className={cn('absolute left-1/2 w-0.5 -translate-x-1/2 bg-foreground/15', i ? '-top-1.5' : 'top-2', i < parts.length - 1 ? '-bottom-1.5' : compact ? 'bottom-2' : 'bottom-[calc(100%-0.75rem)]')} />
                <span className={cn('absolute left-1/2 -translate-x-1/2 rounded-full bg-foreground/70 ring-2 ring-background', compact ? 'top-[5px] size-1.5' : 'top-1.5 size-2')} />
              </span>
              {compact && when}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{e.title}</span>
                {info && <span className="block truncate text-xs text-muted-foreground">{info}</span>}
              </span>
              {!compact && <PartFaces event={e} className="self-center" />}
              <ChevronRight className={cn('shrink-0 self-center text-muted-foreground/60 transition-transform group-hover/part:translate-x-0.5', compact ? 'size-3.5' : 'size-4')} />
            </button>
          </li>
        )
      })}
    </ol>
  )
}

/** Who is there, if it is said of this part itself. */
export function PartFaces({ event, size = 24, className }: { event: EventInfo; size?: number; className?: string }) {
  const { doc } = useApp(), people = eventPeople(doc, event.t, 'guest')
  if (!people.length) return null
  return (
    <span className={cn('flex shrink-0 -space-x-1.5', className)}>
      {people.slice(0, 4).map((p) => (
        <ThingAvatar key={p.id} thing={getThing(doc, p.id)} size={size} className="ring-2 ring-background" />
      ))}
    </span>
  )
}

/** The parts of an event ("Einlass", a single concert): events of their own that are linked to it. */
export function SubEventsGroup({ event }: { event: EventInfo }) {
  const { doc } = useApp(), subs = subEvents(doc, event.id)
  return (
    <Group help="events" title={subs.length ? tr('subEvents.title-n', { n: subs.length }) : tr('subEvents.title')}>
      {subs.length > 0 && <PartsTimeline main={event} parts={subs} />}
      <AddSubEvent event={event} />
    </Group>
  )
}

/** The row that adds a part: a new one, which opens to be filled in, or an event that is there already. */
export function AddSubEvent({ event, className }: { event: EventInfo; className?: string }) {
  const { doc, user, select } = useApp()
  const [linking, setLinking] = useState(false)
  const used = new Set(subEvents(doc, event.id).map((s) => s.title.toLowerCase()))
  const add = (title: string) => select({ kind: 'event', id: createSubEvent(doc, user, event, title) })
  if (linking)
    return (
      <PickExisting
        placeholder={tr('subEvents.search')}
        empty={tr('subEvents.none-fitting')}
        find={(q) => searchEvents(doc, linkableEvents(doc, event), q).map((e) => ({ id: e.id, title: e.title, sub: whenText(e) || tr('common.no-date-yet') }))}
        onPick={(id) => linkSubEvent(doc, user, event.id, getThing(doc, id)!)}
        onDone={() => setLinking(false)}
      />
    )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(addRowClass, className)}>
        <AddRowContent label={tr('subEvents.add')} />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        {subEventLabels(doc)
          .filter((label) => !used.has(label.toLowerCase()))
          .map((label) => (
            <MenuItem key={label} onClick={() => add(label)}>
              {label}
            </MenuItem>
          ))}
        <MenuItem onClick={() => add('')}>{tr('subEvents.own')}</MenuItem>
        <MenuSeparator />
        <MenuItem onClick={() => setLinking(true)}>
          <Link /> {tr('subEvents.existing')}
        </MenuItem>
        <MenuHelp id="events" />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** In a part: the event it belongs to. Unlinked, it stays as an event of its own. */
export function MainEventGroup({ event, main }: { event: EventInfo; main: EventInfo }) {
  const { doc, user, select } = useApp()
  return (
    <Group title={tr('common.belongs-to')}>
      <div data-pick={main.id} className="flex items-center gap-2 px-3 py-2 hover:bg-muted/50 [&>button:first-child]:mt-0">
        <RemoveButton title={tr('subEvents.unlink')} onClick={() => unlinkSubEvent(doc, user, event.t)} />
        <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => select({ kind: 'event', id: main.id })}>
          <CalendarClock className="size-5 shrink-0 text-muted-foreground" />
          <RowText title={main.title} sub={whenText(main) || tr('common.no-date-yet')} />
          <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
        </button>
      </div>
    </Group>
  )
}
