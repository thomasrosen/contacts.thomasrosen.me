import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { cal, calColor } from './lib/color'
import type { Occurrence } from './lib/types'

/**
 * All-day or over several days: a bar across its days. Where it comes from the week before or goes on into
 * the next one (`before`, `after`), its end is open. The title stays in sight while the days scroll past.
 */
export function EventSpan({ o, selected, before, after, past, sticky, className, style, ...props }: { o: Occurrence; selected?: boolean; before?: boolean; after?: boolean; past?: boolean; sticky?: number } & ComponentProps<'button'>) {
  const { event } = o
  return (
    <button
      type="button"
      data-slot="event-span"
      data-pick={o.event.pick}
      data-morph={o.key}
      aria-pressed={selected}
      title={event.title}
      style={{ ...calColor(o.color), ...style }}
      className={cn(
        'relative flex h-[1.65em] w-full min-w-0 items-center rounded-[3px] text-left text-2xs leading-none font-semibold transition-[background-color,color,opacity,scale] duration-300 ease-(--cal-ease) outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]',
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
      {!before && <span aria-hidden className={cn('absolute inset-y-0 left-0 w-[3px] rounded-l-[3px] transition-colors duration-300', selected ? 'bg-(--cal-on)/40' : cal.solid)} />}
      <span className={cn('flex max-w-full min-w-0 pl-[0.55em]', sticky !== undefined && 'sticky')} style={sticky !== undefined ? { left: sticky } : undefined}>
        <span className="cal-fade min-w-0 py-[0.2em] pr-[0.9em]">{event.title}</span>
      </span>
    </button>
  )
}
