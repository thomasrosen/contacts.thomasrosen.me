import { MapPin, Repeat } from '@/components/icons'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { EventTime } from './event-time'
import { FaceStack } from './face-stack'
import { calColor } from './lib/color'
import { useI18n } from './lib/i18n'
import { isBar, lastDayOf } from './lib/layout'
import { dayOf } from './lib/time'
import type { Occurrence } from './lib/types'

/** An event in the list: its colour, name, when, where and who. The open one stands on its colour, nothing moves. */
export function AgendaRow({ o, selected, className, ...props }: { o: Occurrence; selected?: boolean } & ComponentProps<'button'>) {
  const { event } = o
  const { t, day } = useI18n()
  const people = event.people ?? []
  const first = dayOf(o.start), last = lastDayOf(o), short = (d: number) => day(d, { weekday: 'short', day: 'numeric', month: 'short' })
  return (
    <button
      type="button"
      data-slot="agenda-row"
      data-pick={o.event.pick}
      data-morph={o.key}
      aria-pressed={selected}
      style={calColor(o.color)}
      className={cn('flex w-full items-stretch gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors duration-300 outline-none focus-visible:bg-muted', selected ? 'bg-[color-mix(in_oklab,var(--cal)_16%,var(--card))] dark:bg-[color-mix(in_oklab,var(--cal)_28%,var(--card))]' : 'hover:bg-muted/60', event.status === 'declined' && 'opacity-55', className)}
      {...props}
    >
      <span aria-hidden className={cn('my-0.5 w-[3px] shrink-0 rounded-full bg-(--cal)', event.status === 'tentative' && 'opacity-45')} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <span className={cn('truncate', event.status === 'declined' && 'line-through')}>{event.title}</span>
          {o.recurring && <Repeat aria-label={t.repeats} className="size-3 shrink-0 text-muted-foreground" />}
        </span>
        <span className="block truncate text-xs text-muted-foreground">{isBar(o) && last > first ? `${short(first)} – ${short(last)}` : <EventTime o={o} />}</span>
        {event.place && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="size-3 shrink-0" />
            <span className="truncate">{event.place.name}</span>
          </span>
        )}
        {people.length > 0 && (
          <span className="mt-1.5 flex items-center gap-2">
            <FaceStack people={people} max={5} className="shrink-0" />
            <span className="min-w-0 truncate text-xs text-muted-foreground">{people.map((p) => p.name.split(' ')[0]).join(', ')}</span>
          </span>
        )}
      </span>
    </button>
  )
}
