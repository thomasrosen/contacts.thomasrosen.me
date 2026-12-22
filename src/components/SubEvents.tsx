import { CalendarClock, ChevronRight, Link2, Search } from 'lucide-react'
import { useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { createSubEvent, linkSubEvent, linkableEvents, searchEvents, subEventLabels, subEvents, subWhenText, unlinkSubEvent, whenText, type EventInfo } from '@/model/events'
import { cn } from '@/lib/utils'
import { AddRowContent, addRowClass, fieldBox, Group, RemoveButton } from './Grouped'

/** The parts of an event as short lines under it in a list. */
export function SubEventLines({ main, subs }: { main: EventInfo; subs: EventInfo[] }) {
  const { select, selection } = useApp()
  return (
    <div className="pb-2 pl-[68px]">
      {subs.map((s) => {
        const open = selection.kind === 'event' && selection.id === s.id
        const when = subWhenText(s, main)
        return (
          <button key={s.id} className={cn('flex w-full items-baseline gap-2 py-1 pr-3 text-left text-xs hover:bg-muted/50', open && 'bg-primary/5')} aria-current={open || undefined} onClick={() => select({ kind: 'event', id: s.id })}>
            <span className="min-w-0 truncate border-l-2 border-red-500/40 pl-2 font-medium">{s.title}</span>
            {when && <span className="shrink-0 text-muted-foreground">{when}</span>}
          </button>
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
      {subs.map((s) => (
        <button key={s.id} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50" onClick={() => select({ kind: 'event', id: s.id })}>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{s.title}</span>
            <span className="block truncate text-xs text-muted-foreground">{whenText(s) || 'Noch kein Datum'}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
        </button>
      ))}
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
