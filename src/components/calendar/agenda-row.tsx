import { MapPin, Repeat } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { EventIcon } from './event-icon'
import { FaceStack } from './face-stack'
import { calColor } from './lib/color'
import { useI18n } from './lib/i18n'
import { clock, DAY, dayOf } from './lib/time'
import type { Occurrence } from './lib/types'

/** An event in the list: start and end at the left, then colour, title, place and who is there. */
export function AgendaRow({ o, day, selected, past, className, ...props }: { o: Occurrence; day?: number; selected?: boolean; past?: boolean } & ComponentProps<'button'>) {
  const { event } = o
  const { t } = useI18n()
  // an event of several days: on this day it may only go on or end
  const goesOn = day !== undefined && dayOf(o.start) < day, ends = day === undefined || o.end <= (day + 1) * DAY
  return (
    <button
      type="button"
      data-slot="agenda-row"
      data-morph={day === undefined || !goesOn ? o.key : undefined}
      aria-pressed={selected}
      style={calColor(o.color)}
      className={cn('group/row flex w-full items-stretch gap-3 px-3 py-2.5 text-left transition-colors duration-300 outline-none focus-visible:bg-muted', selected ? 'bg-[color-mix(in_oklab,var(--cal)_16%,var(--card))]' : 'hover:bg-muted/50', event.status === 'declined' && 'opacity-55', className)}
      {...props}
    >
      <span className={cn('flex w-11 shrink-0 flex-col text-right text-sm leading-5 tabular-nums', past && 'opacity-55')}>
        {o.allDay ? (
          <span className="text-[11px] text-muted-foreground">{t.allDay}</span>
        ) : (
          <>
            <span>{goesOn ? '…' : clock(o.start)}</span>
            <span className="text-xs text-muted-foreground">{ends ? clock(o.end) : '…'}</span>
          </>
        )}
      </span>
      <span aria-hidden className={cn('w-1 shrink-0 rounded-full bg-(--cal) transition-[width] duration-300 ease-(--cal-ease)', selected && 'w-1.5', event.status === 'tentative' && 'opacity-45')} />
      <span className={cn('min-w-0 flex-1', past && 'opacity-55')}>
        <span className="flex items-center gap-1.5 text-sm leading-5 font-medium">
          {event.icon && <EventIcon name={event.icon} />}
          <span className={cn('truncate', event.status === 'declined' && 'line-through')}>{event.title}</span>
          {o.recurring && <Repeat aria-label={t.repeats} className="size-3 shrink-0 text-muted-foreground" />}
        </span>
        {event.place && (
          <span className="flex items-center gap-1 text-xs leading-5 text-muted-foreground">
            <MapPin className="size-3 shrink-0" />
            <span className="truncate">{event.place.name}</span>
          </span>
        )}
      </span>
      {!!event.people?.length && <FaceStack people={event.people} max={3} className="self-center" />}
    </button>
  )
}
