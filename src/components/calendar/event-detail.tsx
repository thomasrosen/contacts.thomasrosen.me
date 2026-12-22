import { Bell, CalendarDays, Link } from 'lucide-react'
import { useState } from 'react'
import { Group } from '@/components/Grouped'
import { cn } from '@/lib/utils'
import { useCalendar } from './calendar-context'
import { CalendarDot } from './calendar-dot'
import { DayExcerpt } from './day-excerpt'
import { EventHeader } from './event-header'
import { GuestList } from './guest-list'
import { useI18n } from './lib/i18n'
import { DAY } from './lib/time'
import type { CalendarSource, Occurrence } from './lib/types'
import { PhaseList } from './phase-list'
import { PlaceCard } from './place-card'
import { SettingRow } from './setting-row'

function Notes({ text }: { text: string }) {
  const { t } = useI18n()
  const [all, setAll] = useState(false)
  const long = text.length > 140
  return (
    <div className="px-3 py-2.5 text-sm">
      <p className={cn('whitespace-pre-wrap', long && !all && 'line-clamp-3')}>{text}</p>
      {long && (
        <button type="button" className="mt-1 font-medium text-muted-foreground transition-colors hover:text-foreground" onClick={() => setAll(!all)}>
          {all ? t.event.less : t.event.more}
        </button>
      )}
    </div>
  )
}

/** Everything about an event, to read. */
export function EventDetail({ o, source }: { o: Occurrence; source?: CalendarSource }) {
  const { event } = o
  const { t, duration } = useI18n()
  const { now } = useCalendar()
  const alerts = event.alerts ?? []
  return (
    <div data-slot="event-detail">
      <EventHeader o={o} className="mx-5 mt-1 mb-5" />
      {event.place && (
        <Group>
          <PlaceCard place={event.place} />
        </Group>
      )}
      {!!event.phases?.length && (
        <Group title={t.event.parts}>
          <PhaseList phases={event.phases} color={o.color} />
        </Group>
      )}
      {event.note && (
        <Group title={t.event.notes}>
          <Notes text={event.note} />
        </Group>
      )}
      {!!event.people?.length && <GuestList people={event.people} host={event.host} />}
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
