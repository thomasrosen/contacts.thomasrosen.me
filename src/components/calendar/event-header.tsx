import { Repeat } from '@/components/icons'
import { cn } from '@/lib/utils'
import { DayTile } from './day-tile'
import { approxShort } from './lib/approx'
import { useI18n } from './lib/i18n'
import { ruleText } from './lib/recurrence'
import { clock, DAY, dayOf } from './lib/time'
import type { Occurrence } from './lib/types'

/** What an event is and when, like the head of a person or a place: its picture (the day), its name, the rest below. */
export function EventHeader({ o, className }: { o: Occurrence; className?: string }) {
  const { event } = o
  const i18n = useI18n()
  const { t, longDay, relativeDay, duration, day } = i18n
  const first = dayOf(o.start), last = dayOf(o.end - 1), several = last > first && (o.allDay || o.end - o.start >= DAY)
  // of an entry in the timeline maybe only the month or the year is known
  const partial = event.start.length < 10
  const rough = (iso: string, d: number) => (iso.length === 4 ? iso : iso.length === 7 ? day(d, { month: 'long', year: 'numeric' }) : longDay(d))
  const when = partial || event.ongoing ? [rough(event.start, first), event.ongoing ? t.now : event.end && rough(event.end, last)].filter(Boolean).join(' – ') : several ? `${longDay(first)} – ${longDay(last)}` : longDay(first)
  const near = !partial && relativeDay(first)
  const starts = approxShort(event.startApprox, i18n), ends = approxShort(event.endApprox, i18n)
  const date = event.rrule && !partial ? new Date(first * DAY * 60_000).toISOString() : event.start
  return (
    <header data-slot="event-header" className={cn('flex flex-col items-center gap-1 px-4 pt-2 pb-4 text-center text-sm text-muted-foreground', className)}>
      <DayTile date={date} size={80} className="rounded-2xl bg-background ring-1 ring-black/5 dark:ring-white/10" />
      <h2 className={cn('mt-2 max-w-full text-2xl leading-tight font-semibold tracking-tight text-balance break-words text-foreground', event.status === 'declined' && 'line-through')}>{event.title}</h2>
      <p>
        {near && <span className={cn('font-medium text-foreground', near === t.today && 'text-red-500')}>{near}, </span>}
        {when}
      </p>
      {!o.allDay && !partial && (
        <p className="tabular-nums">
          <span className="font-medium text-foreground">
            {clock(o.start)} – {clock(o.end)}
          </span>
          , {duration(o.end - o.start)}
        </p>
      )}
      {(starts || ends) && <p>{[starts && `${t.event.starts} ${starts}`, ends && `${t.event.ends.toLowerCase()} ${ends}`].filter(Boolean).join(', ')}</p>}
      {event.rrule && (
        <p className="flex items-center gap-1.5">
          <Repeat className="size-3.5 shrink-0" /> {ruleText(event.rrule, event.start, i18n)}
        </p>
      )}
      {event.status && <p className="mt-1 rounded-full bg-background px-2.5 py-0.5 text-xs font-medium text-foreground ring-1 ring-black/5 dark:ring-white/10">{t.event[event.status]}</p>}
    </header>
  )
}
