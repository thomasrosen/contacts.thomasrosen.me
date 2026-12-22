import { CalendarClock, ChevronRight, Link2, Search } from 'lucide-react'
import { useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { createSubEvent, linkSubEvent, linkableEvents, searchEvents, partsByDay, splitWhen, subEventLabels, subEvents, unlinkSubEvent, whenText, type EventInfo } from '@/model/events'
import { cn } from '@/lib/utils'
import { AddRowContent, addRowClass, fieldBox, Group, RemoveButton } from './Grouped'

/**
 * The parts of an event as a timetable: per day a small timeline, the time first so the column can
 * be scanned. `compact`: under the event in a list, where the day is only named if a part is on another one.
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
            <ol>
              {day.parts.map(({ event: e, time, more }, i) => {
                const own = compact ? 0 : subEvents(doc, e.id).length
                const info = compact ? '' : [more, own && `${own} ${own === 1 ? 'Subtermin' : 'Subtermine'}`].filter(Boolean).join(' · ')
                const open = selection.kind === 'event' && selection.id === e.id
                return (
                  <li key={e.id}>
                    <button
                      className={cn('group/part flex w-full items-stretch gap-2.5 rounded-lg px-2 text-left hover:bg-muted', compact ? 'text-xs' : 'text-sm', open && 'bg-primary/5')}
                      aria-current={open || undefined}
                      onClick={() => select({ kind: 'event', id: e.id })}
                    >
                      {/* the dot, with the line from the one before and to the next one of the day */}
                      <span className="flex w-2 shrink-0 flex-col items-center" aria-hidden>
                        <span className={cn('w-px', compact ? 'h-2' : 'h-3', i > 0 && 'bg-border')} />
                        <span className={cn('shrink-0 rounded-full bg-muted-foreground/40', compact ? 'size-1.5' : 'size-2')} />
                        <span className={cn('w-px flex-1', i < day.parts.length - 1 && 'bg-border')} />
                      </span>
                      {timed && <span className={cn('w-[5ch] shrink-0 text-right font-semibold tabular-nums', compact ? 'py-1' : 'py-1.5')}>{time}</span>}
                      <span className={cn('min-w-0 flex-1', compact ? 'py-1' : 'py-1.5')}>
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
          <input autoFocus className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60" placeholder="Termin suchen" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button className="shrink-0 px-1 text-sm text-primary" onClick={onDone}>
          Abbrechen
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
          <span className="block truncate text-xs text-muted-foreground">{whenText(e) || 'Noch kein Datum'}</span>
        </button>
      ))}
      {!hits.length && <p className="p-2 text-sm text-muted-foreground">Kein passender Termin.</p>}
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
    <Group title={subs.length ? `Subtermine (${subs.length})` : 'Subtermine'}>
      {subs.length > 0 && <PartsTimeline main={event} parts={subs} />}
      {linking ? (
        <LinkExisting main={event} onDone={() => setLinking(false)} />
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger className={addRowClass}>
            <AddRowContent label="Subtermin hinzufügen" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-64">
            {subEventLabels(doc)
              .filter((label) => !used.has(label.toLowerCase()))
              .map((label) => (
                <DropdownMenuItem key={label} onClick={() => add(label)}>
                  {label}
                </DropdownMenuItem>
              ))}
            <DropdownMenuItem onClick={() => add('')}>Eigener …</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setLinking(true)}>
              <Link2 /> Vorhandener Termin …
            </DropdownMenuItem>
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
    <Group title="Gehört zu">
      <div className="flex items-center gap-2 px-3 py-2 hover:bg-muted/50 [&>button:first-child]:mt-0">
        <RemoveButton title="Verknüpfung lösen" onClick={() => unlinkSubEvent(doc, user, event.t)} />
        <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => select({ kind: 'event', id: main.id })}>
          <CalendarClock className="size-5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{main.title}</span>
            <span className="block truncate text-xs text-muted-foreground">{whenText(main) || 'Noch kein Datum'}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
        </button>
      </div>
    </Group>
  )
}
