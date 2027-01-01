import { Repeat } from '@/components/icons'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { EventTime } from './event-time'
import { cal, calColor } from './lib/color'
import { useI18n } from './lib/i18n'
import type { Occurrence } from './lib/types'

/**
 * An event in a day of the month or on the timeline: its colour and title, and with `time` a second line
 * that says when. One that goes on after midnight lies across its days; where it comes from the week before or
 * goes on into the next one (`before`, `after`), its end is open. An open event (`selected`) is shown in its full colour, here and in every other view.
 */
export function EventChip({ o, selected, time, before, after, past, className, style, ...props }: { o: Occurrence; selected?: boolean; time?: boolean; before?: boolean; after?: boolean; past?: boolean } & ComponentProps<'button'>) {
  const { event } = o
  const { t } = useI18n()
  return (
    <button
      type="button"
      data-slot="event-chip"
      data-pick={o.event.pick}
      data-morph={o.key}
      aria-pressed={selected}
      title={event.title}
      style={{ ...calColor(o.color), ...style }}
      className={cn(
        'group/chip @container/chip relative flex w-full min-w-0 flex-col justify-center overflow-hidden rounded-[3px] pr-0.5 pl-[0.55em] text-left text-2xs leading-none font-medium transition-[background-color,color,opacity,scale] duration-300 ease-(--cal-ease) outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97]',
        time && !o.allDay ? 'h-[2.8em]' : 'h-[1.65em]',
        before && 'rounded-l-none',
        after && 'rounded-r-none',
        selected ? cal.full : cn(cal.tint, cal.tintHover, cal.ink),
        event.status === 'tentative' && !selected && 'cal-maybe',
        event.status === 'declined' && 'line-through opacity-55',
        past && !selected && 'opacity-75',
        className,
      )}
      {...props}
    >
      {!before && <span aria-hidden className={cn('absolute inset-y-0 left-0 w-[3px] transition-colors duration-300', selected ? 'bg-(--cal-on)/40' : cal.solid)} />}
      <span className="flex min-w-0 items-center gap-1">
        <span className="cal-fade min-w-0 flex-1 py-[0.15em]">{event.title}</span>
        {o.recurring && <Repeat aria-label={t.repeats} className="hidden size-[0.9em] shrink-0 opacity-60 @min-[7rem]/chip:block" bold />}
      </span>
      {time && !o.allDay && (
        <>
          <EventTime o={o} start={!before} end={before} className="text-[0.92em] font-normal opacity-80 @min-[5.5rem]/chip:hidden" />
          <EventTime o={o} start={!before} className="cal-fade hidden text-[0.92em] font-normal opacity-80 @min-[5.5rem]/chip:block" />
        </>
      )}
    </button>
  )
}
