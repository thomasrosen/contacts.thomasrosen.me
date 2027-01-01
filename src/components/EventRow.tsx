import { ThingSign } from './AreaPicker'
import { MONTHS_TINY } from '@/i18n/when'
import { tr } from '@/i18n'
import { ListRow } from '@/components/ListRow'
import { useState } from 'react'
import { useApp } from '@/context'
import { createEvent, eventPeople, eventPlace, eventsOf, mainEventOf, splitWhen, subEvents, whenText, weekday, type Dated, type EventInfo, type EventRole } from '@/model/events'
import { displayName, getThing, kindOf, pairKey, val } from '@/model/ops'
import { parseDateParts } from '@/model/period'
import { KIND } from '@/model/schema'
import { dayText, type SpecialDay } from '@/model/specialDays'
import { cn } from '@/lib/utils'
import { AddRow, addRowClass, Group, useReadOnly } from './Grouped'
import { PartsTimeline } from './SubEvents'
import { ThingAvatar } from './ThingAvatar'

/** How many of the guests are shown with their picture. */
const FACES = 6
const MONTHS = MONTHS_TINY

/** The day as a small calendar leaf: weekday, day, month; what is not known is left out. */
export function DateTile({ event, size = 44 }: { event: Dated; size?: number }) {
  const p = parseDateParts(splitWhen(event.start || event.end).date)
  const top = weekday(p).replace('.', '') || (p.m ? MONTHS[p.m - 1] : '')
  const [main, below] = p.d ? [p.d, p.m ? (top === MONTHS[p.m - 1] ? '' : MONTHS[p.m - 1]) : p.y] : [p.y ?? (p.m ? '' : '?'), '']
  return (
    <span className="flex shrink-0 flex-col items-center justify-center rounded-xl bg-muted leading-none text-foreground" style={{ width: size, height: size, fontSize: size / 44 }} aria-hidden>
      {top && <span className="text-[9em] font-semibold text-red-500 uppercase">{top}</span>}
      <span className={cn('font-semibold tabular-nums', p.d ? 'text-[17em]' : 'text-[13em]')}>{main}</span>
      {below && <span className="text-[9em] text-muted-foreground">{below}</span>}
    </span>
  )
}

/** An event in a list: day, name, when and where, and (with `people`) who was there; `parts`: with its parts under it; `who`: on whose page it is; `day`: on which of its days it stands here, if not its first. */
export function EventRow({ event, roles, who, people, parts, day }: { event: EventInfo; day?: string; who?: string; roles?: EventRole[]; people?: boolean; parts?: boolean }) {
  const { doc, select, selection } = useApp()
  const open = selection.kind === 'event' && selection.id === event.id
  const hosts = eventPeople(doc, event.t, 'host'), guests = eventPeople(doc, event.t, 'guest')
  const hostNames = hosts.map((h) => h.nick?.name ?? displayName(getThing(doc, h.id))).join(', ')
  const main = mainEventOf(doc, event)
  const subs = parts ? subEvents(doc, event.id) : []
  const nick = who && [...hosts, ...guests].find((p) => p.id === who && p.nick)?.nick
  const lines = [
    whenText(event) || tr('common.no-date-yet'),
    main && tr('common.part-of', { title: main.title }),
    [eventPlace(event.t), roles?.includes('host') ? tr('eventRow.as-host') : hostNames && tr('eventRow.by', { hostNames }), nick && tr('eventRow.as', { name: nick.name })].filter(Boolean).join(' · '),
  ].filter((l) => !!l)
  // people by their first name, as they are called
  const names = guests.map((g) => {
    const t = getThing(doc, g.id)
    return g.nick?.name || (kindOf(t) === KIND.person && val(t, 'givenName')) || displayName(t)
  })
  const row = (
    <ListRow data-pick={event.id} top current={open} onClick={() => select({ kind: 'event', id: event.id })}>
      <DateTile event={day ? { ...event, start: day } : event} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium wrap-anywhere">{event.title}<ThingSign thing={event.t} className="ml-1.5" /></span>
        {lines.map((l) => (
          <span key={l} className="block truncate text-xs text-muted-foreground">
            {l}
          </span>
        ))}
        {people && guests.length > 0 && (
          <span className="mt-1.5 flex items-center" title={names.join(', ')}>
            <span className="flex shrink-0 -space-x-1.5">
              {guests.slice(0, FACES).map((g) => (
                <ThingAvatar key={g.id} thing={getThing(doc, g.id)} size={24} className="ring-2 ring-background" />
              ))}
            </span>
            <span className="ml-2 min-w-0 truncate text-xs text-muted-foreground">{names.join(', ')}</span>
          </span>
        )}
      </span>
    </ListRow>
  )
  if (!subs.length) return row
  return (
    <div>
      {row}
      <PartsTimeline main={event} parts={subs} compact />
    </div>
  )
}

/** A birthday or another special day in the same list: whose it is and which one. A tap opens the person, the organisation or the couple. */
export function SpecialDayRow({ day }: { day: SpecialDay }) {
  const { doc, select, selection } = useApp()
  const [a, b] = day.who
  const open = b ? selection.kind === 'pair' && pairKey(selection.a, selection.b) === pairKey(a, b) : selection.kind === 'things' && selection.ids.length === 1 && selection.ids[0] === a
  return (
    <ListRow top current={open} onClick={() => select(b ? { kind: 'pair', a, b } : { kind: 'things', ids: [a] })}>
      <DateTile event={day} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium wrap-anywhere">{day.title}</span>
        <span className="block truncate text-xs text-muted-foreground">{dayText(doc, day.what)}</span>
        <span className="block truncate text-xs text-muted-foreground">{whenText(day)}</span>
      </span>
      {/* in the middle beside the day, also when the name takes several lines */}
      <span className="flex h-11 shrink-0 items-center -space-x-2.5">
        {day.who.map((id) => (
          <ThingAvatar key={id} thing={getThing(doc, id)} size={36} className="ring-2 ring-background" />
        ))}
      </span>
    </ListRow>
  )
}

/** How many of a person's events are listed until all are asked for. */
const FIRST = 5

/** The events of a person or an organisation. `role`: what it is in one that is added here. */
export function EventsGroup({ id, role }: { id: string; role: EventRole }) {
  const { doc, user, select } = useApp()
  const [all, setAll] = useState(false)
  const events = eventsOf(doc, id)
  const shown = all ? events : events.slice(0, FIRST)
  if (useReadOnly() && !events.length) return null
  return (
    <Group title={tr('common.events-n', { n: events.length })}>
      {shown.map(({ event, roles }) => (
        <EventRow key={event.id} event={event} roles={roles} who={id} />
      ))}
      {shown.length < events.length && (
        <button className={cn(addRowClass, 'text-primary')} onClick={() => setAll(true)}>
          {tr('common.show-all-n', { n: events.length })}
        </button>
      )}
      <AddRow label={tr('common.event-add')} onClick={() => select({ kind: 'event', id: createEvent(doc, user, { id, role }) })} />
    </Group>
  )
}
