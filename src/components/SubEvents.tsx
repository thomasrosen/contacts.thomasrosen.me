import { tr } from '@/i18n'
import { RowText } from '@/components/ListRow'
import { CalendarClock, ChevronRight, Link, Search } from '@/components/icons'
import { useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { createSubEvent, linkSubEvent, linkableEvents, searchEvents, partsByDay, splitWhen, subEventLabels, subEvents, unlinkSubEvent, whenText, type EventInfo } from '@/model/events'
import { cn } from '@/lib/utils'
import { AddRowContent, addRowClass, fieldBox, Group, RemoveButton } from './Grouped'
import { MenuHelp } from './Help'

/**
 * The parts of an event as a timetable: per day the times one below the other and beside them the parts on
 * a line, as in the calendar (phase-list). `compact`: under the event in a list, where the day is only named if a part is on another one.
 */
export function PartsTimeline({ main, parts, compact }: { main: EventInfo; parts: EventInfo[]; compact?: boolean }) {
  const { doc, select, selection } = useApp()
  const days = partsByDay(parts, main)
  const named = !compact || days.some((d) => d.date !== splitWhen(main.start).date)
  return (
    <div className={cn('grid grid-cols-1', compact ? 'gap-1.5 pr-3 pb-2 pl-[60px]' : 'gap-3 px-1 py-3')}>
      {days.map((day) => {
        const timed = day.parts.some((p) => p.time)
        return (
          <section key={day.date}>
            {named && <h4 className={cn('px-2 font-medium', compact ? 'text-xs' : 'pb-0.5 text-sm')}>{day.title}</h4>}
            <ol className={cn(!compact && 'py-1')}>
              {day.parts.map(({ event: e, time, more }, i) => {
                const own = compact ? 0 : subEvents(doc, e.id).length
                const info = compact ? '' : [more, own && tr('subEvents.n-parts', { n: own })].filter(Boolean).join(' · ')
                const open = selection.kind === 'event' && selection.id === e.id
                const when = timed && <span className={cn('w-[5ch] shrink-0 text-right text-xs leading-5 text-muted-foreground tabular-nums', compact && 'leading-4')}>{time}</span>
                return (
                  <li key={e.id}>
                    <button
                      data-pick={e.id}
                      className={cn('group/part flex w-full items-start rounded-lg px-2 text-left hover:bg-muted', compact ? 'gap-2 py-0.5 text-xs' : 'gap-3 py-1.5 text-sm', open && 'bg-primary/5')}
                      aria-current={open || undefined}
                      onClick={() => select({ kind: 'event', id: e.id })}
                    >
                      {!compact && when}
                      {/* the dot, on the line from the part before to the next one of the day */}
                      <span className="relative w-2 shrink-0 self-stretch" aria-hidden>
                        <span className={cn('absolute left-1/2 w-0.5 -translate-x-1/2 bg-foreground/15', i ? '-top-1.5' : 'top-2', i < day.parts.length - 1 ? '-bottom-1.5' : compact ? 'bottom-2' : 'bottom-[calc(100%-0.75rem)]')} />
                        <span className={cn('absolute left-1/2 -translate-x-1/2 rounded-full bg-foreground/70 ring-2 ring-background', compact ? 'top-[5px] size-1.5' : 'top-1.5 size-2')} />
                      </span>
                      {compact && when}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{e.title}</span>
                        {info && <span className="block truncate text-xs text-muted-foreground">{info}</span>}
                      </span>
                      <ChevronRight className={cn('shrink-0 self-center text-muted-foreground/60 transition-transform group-hover/part:translate-x-0.5', compact ? 'size-3.5' : 'size-4')} />
                    </button>
                  </li>
                )
              })}
            </ol>
          </section>
        )
      })}
    </div>
  )
}

/** Choose an event that exists already to become a part of this one. */
function LinkExisting({ main, onDone }: { main: EventInfo; onDone: () => void }) {
  const { doc, user } = useApp()
  const [q, setQ] = useState('')
  const hits = searchEvents(doc, linkableEvents(doc, main), q).slice(0, 8)
  return (
    <div className="grid gap-1 p-3">
      <div className="flex items-center gap-2">
        <label className={cn(fieldBox, 'flex h-9 min-w-0 flex-1 items-center gap-2 px-2 focus-within:ring-2 focus-within:ring-ring/40')}>
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input autoFocus className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60" placeholder={tr('subEvents.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button className="shrink-0 px-1 text-sm text-primary" onClick={onDone}>
          {tr('common.cancel')}
        </button>
      </div>
      {hits.map((e) => (
        <button
          key={e.id}
          className="rounded-md px-2 py-1.5 text-left hover:bg-muted"
          onClick={() => {
            linkSubEvent(doc, user, main.id, e.t)
            onDone()
          }}
        >
          <span className="block truncate text-sm">{e.title}</span>
          <span className="block truncate text-xs text-muted-foreground">{whenText(e) || tr('common.no-date-yet')}</span>
        </button>
      ))}
      {!hits.length && <p className="p-2 text-sm text-muted-foreground">{tr('subEvents.none-fitting')}</p>}
    </div>
  )
}

/** The parts of an event ("Einlass", a single concert): events of their own that are linked to it. */
export function SubEventsGroup({ event }: { event: EventInfo }) {
  const { doc, user, select } = useApp()
  const [linking, setLinking] = useState(false)
  const subs = subEvents(doc, event.id)
  const used = new Set(subs.map((s) => s.title.toLowerCase()))
  const add = (title: string) => select({ kind: 'event', id: createSubEvent(doc, user, event, title) })
  return (
    <Group help="events" title={subs.length ? tr('subEvents.title-n', { n: subs.length }) : tr('subEvents.title')}>
      {subs.length > 0 && <PartsTimeline main={event} parts={subs} />}
      {linking ? (
        <LinkExisting main={event} onDone={() => setLinking(false)} />
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger className={addRowClass}>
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
      )}
    </Group>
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
