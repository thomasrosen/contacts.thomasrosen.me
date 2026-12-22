import { Repeat } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { EventIcon } from './event-icon'
import { cal, calColor } from './lib/color'
import { useI18n } from './lib/i18n'
import { clock } from './lib/time'
import type { Occurrence } from './lib/types'

/**
 * An event in one line, as in a day of the month: colour, title, and the time if there is room.
 * An open event (`selected`) is shown in its full colour, here and in every other view.
 */
export function EventChip({ o, selected, time, past, className, style, ...props }: { o: Occurrence; selected?: boolean; time?: boolean; past?: boolean } & ComponentProps<'button'>) {
  const { event } = o
  const { t } = useI18n()
  return (
    <button
      type="button"
      data-slot="event-chip"
      data-morph={o.key}
      aria-pressed={selected}
      title={event.title}
      style={{ ...calColor(o.color), ...style }}
      className={cn(
        'group/chip @container/chip relative flex h-[1.65em] w-full min-w-0 items-center gap-[0.35em] rounded-[0.42em] pr-[0.3em] pl-[0.68em] text-left text-[11px] leading-none font-medium transition-[background-color,color,opacity,scale] duration-300 ease-(--cal-ease) outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97]',
        selected ? 'bg-(--cal) text-white' : cn(cal.tint, cal.tintHover, cal.ink),
        event.status === 'tentative' && !selected && 'cal-maybe',
        event.status === 'declined' && 'line-through opacity-55',
        past && !selected && 'opacity-60',
        className,
      )}
      {...props}
    >
      <span aria-hidden className={cn('absolute inset-y-[0.22em] left-[0.2em] w-[0.2em] rounded-full transition-colors duration-300', selected ? 'bg-white/70' : cal.solid)} />
      {event.icon && time && <EventIcon name={event.icon} plain className="hidden size-[1.05em] @min-[8rem]/chip:block" />}
      <span className="cal-fade min-w-0 flex-1 py-[0.2em]">{event.title}</span>
      {time && o.recurring && <Repeat aria-label={t.repeats} className="hidden size-[0.9em] shrink-0 opacity-60 @min-[9rem]/chip:block" strokeWidth={2.5} />}
      {time && !o.allDay && <span className="shrink-0 font-normal tabular-nums opacity-75">{clock(o.start)}</span>}
    </button>
  )
}
