import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { EventIcon } from './event-icon'
import { cal, calColor } from './lib/color'
import type { Occurrence } from './lib/types'

/**
 * All-day or over several days: a stronger bar. Where it comes from the week before or goes on into the
 * next one (`before`, `after`), its end is open. The title stays in sight while the days scroll past.
 */
export function EventSpan({ o, selected, before, after, past, sticky, className, style, ...props }: { o: Occurrence; selected?: boolean; before?: boolean; after?: boolean; past?: boolean; sticky?: number } & ComponentProps<'button'>) {
  const { event } = o
  return (
    <button
      type="button"
      data-slot="event-span"
      data-morph={o.key}
      aria-pressed={selected}
      title={event.title}
      style={{ ...calColor(o.color), ...style }}
      className={cn(
        'flex h-[1.65em] w-full min-w-0 items-center text-left text-[11px] leading-none font-semibold transition-[background-color,color,opacity,scale] duration-300 ease-(--cal-ease) outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]',
        before ? 'rounded-l-none' : 'rounded-l-full',
        after ? 'rounded-r-none' : 'rounded-r-full',
        selected ? 'bg-(--cal) text-white' : cn(cal.strong, cal.ink, 'hover:brightness-97 dark:hover:brightness-115'),
        event.status === 'tentative' && !selected && 'cal-maybe',
        event.status === 'declined' && 'line-through opacity-55',
        past && !selected && 'opacity-60',
        className,
      )}
      {...props}
    >
      <span className={cn('flex max-w-full min-w-0 items-center gap-[0.35em] pr-[0.4em]', before ? 'pl-[0.6em]' : event.icon ? 'pl-[0.22em]' : 'pl-[0.7em]', sticky !== undefined && 'sticky')} style={sticky !== undefined ? { left: sticky } : undefined}>
        {event.icon && <EventIcon name={event.icon} className={cn('size-[1.25em]', selected && 'bg-white/25')} />}
        <span className="cal-fade min-w-0 py-[0.2em] pr-[0.6em]">{event.title}</span>
      </span>
    </button>
  )
}
