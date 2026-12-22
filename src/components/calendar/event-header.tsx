import { Repeat } from 'lucide-react'
import { cn } from '@/lib/utils'
import { EventIcon } from './event-icon'
import { approxText } from './lib/approx'
import { calColor } from './lib/color'
import { useI18n } from './lib/i18n'
import { ruleText } from './lib/recurrence'
import { clock, DAY, dayOf } from './lib/time'
import type { Occurrence } from './lib/types'

/** What an event is and when, large, beside a bar in its colour. */
export function EventHeader({ o, className }: { o: Occurrence; className?: string }) {
  const { event } = o
  const i18n = useI18n()
  const { t, longDay, relativeDay, duration, day } = i18n
  const first = dayOf(o.start), last = dayOf(o.end - 1), several = last > first && (o.allDay || o.end - o.start >= DAY)
  // of an entry in the timeline maybe only the month or the year is known
  const partial = event.start.length < 10
  const rough = (iso: string, d: number) => (iso.length === 4 ? iso : iso.length === 7 ? day(d, { month: 'long', year: 'numeric' }) : longDay(d))
  const when = partial || event.ongoing ? [rough(event.start, first), event.ongoing ? t.now : event.end && rough(event.end, last)].filter(Boolean).join(' – ') : several ? `${longDay(first)} – ${longDay(last)}` : longDay(first)
  const near = relativeDay(first)
  const starts = approxText(event.startApprox, i18n), ends = approxText(event.endApprox, i18n)
  return (
    <header data-slot="event-header" style={calColor(o.color)} className={cn('relative pl-4', className)}>
      <span aria-hidden className={cn('absolute inset-y-0.5 left-0 w-1.5 rounded-full bg-(--cal)', event.status && 'opacity-45')} />
      <h2 className={cn('flex items-center gap-2 text-2xl leading-tight font-semibold tracking-tight text-balance', event.status === 'declined' && 'line-through')}>
        {event.icon && <EventIcon name={event.icon} className="size-7" />}
        <span className="min-w-0 break-words">{event.title}</span>
      </h2>
      <p className="mt-1.5 text-[15px]">
        {near && <span className={cn('font-medium', near === t.today && 'text-red-500')}>{near}, </span>}
        {when}
      </p>
      {!o.allDay && !partial && (
        <p className="text-[15px] tabular-nums">
          {clock(o.start)} – {clock(o.end)} <span className="text-muted-foreground">{duration(o.end - o.start)}</span>
        </p>
      )}
      {(starts || ends) && (
        <p className="mt-1 text-sm text-muted-foreground">
          {starts && `${t.event.starts} ${starts}`}
          {starts && ends && <br />}
          {ends && `${t.event.ends} ${ends}`}
        </p>
      )}
      {event.rrule && (
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
          <Repeat className="size-3.5" /> {ruleText(event.rrule, event.start, i18n)}
        </p>
      )}
      {event.status && <p className="mt-1.5 w-fit rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">{t.event[event.status]}</p>}
    </header>
  )
}
