import { Bell, CalendarDays, Link } from '@/components/icons'
import type { ReactNode } from 'react'
import { Group } from '@/components/Grouped'
import { useCalendar } from './calendar-context'
import { CalendarDot } from './calendar-dot'
import { DayExcerpt } from './day-excerpt'
import { EventHeader } from './event-header'
import { GuestList } from './guest-list'
import { useI18n } from './lib/i18n'
import { DAY } from './lib/time'
import type { CalendarSource, Occurrence } from './lib/types'
import { NoteCard } from './note-card'
import { PhaseList } from './phase-list'
import { PlaceCard } from './place-card'
import { SettingRow } from './setting-row'

/** Everything about an event, to read. `onNote`: its note can be written here, as everywhere. */
export function EventDetail({ o, source, map, onNote }: { o: Occurrence; source?: CalendarSource; map?: ReactNode; onNote?: (text: string) => void }) {
  const { event } = o
  const { t, duration } = useI18n()
  const { now } = useCalendar()
  const alerts = event.alerts ?? []
  return (
    <div data-slot="event-detail">
      <EventHeader o={o} />
      {event.place && (
        <Group>
          <PlaceCard place={event.place} map={map} />
        </Group>
      )}
      {!!event.phases?.length && (
        <Group title={t.event.parts}>
          <PhaseList phases={event.phases} color={o.color} />
        </Group>
      )}
      {!!event.people?.length && <GuestList people={event.people} host={event.host} />}
      {(event.note || onNote) && (
        <Group title={t.event.notes}>
          <NoteCard text={event.note ?? ''} about={event.title} onChange={onNote} />
        </Group>
      )}
      {!o.allDay && o.end - o.start < DAY && (
        <Group>
          <DayExcerpt o={o} />
        </Group>
      )}
      <Group>
        {source && (
          <SettingRow icon={<CalendarDays />} label={t.event.calendar}>
            <CalendarDot color={source.color} /> <span className="truncate text-muted-foreground">{source.name}</span>
          </SettingRow>
        )}
        {o.start > now && (
          <SettingRow icon={<Bell />} label={t.event.alert}>
            <span className="text-muted-foreground">{alerts.length ? alerts.map((a) => (a ? t.event.alertBefore(duration(a)) : t.event.atStart)).join(', ') : t.event.noAlert}</span>
          </SettingRow>
        )}
        {event.url && (
          <SettingRow icon={<Link />} label={new URL(event.url).hostname} />
        )}
      </Group>
    </div>
  )
}
