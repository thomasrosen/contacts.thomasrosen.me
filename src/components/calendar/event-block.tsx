import { MapPin, Repeat } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { EventIcon } from './event-icon'
import { EventTime } from './event-time'
import { FaceStack } from './face-stack'
import { cal, calColor } from './lib/color'
import { useI18n } from './lib/i18n'
import type { Occurrence } from './lib/types'

/**
 * An event among the hours of a day; fills the box it is put into. What it shows depends on its
 * `height` (px). `fadeTop`/`fadeBottom` (px): start or end are only roughly known, the colour runs out softly.
 */
export function EventBlock({ o, height, selected, past, fadeTop = 0, fadeBottom = 0, dragging, className, style, children, ...props }: { o: Occurrence; height: number; selected?: boolean; past?: boolean; fadeTop?: number; fadeBottom?: number; dragging?: boolean } & ComponentProps<'button'>) {
  const { event } = o
  const { t } = useI18n()
  const inner = height - fadeTop * 0.5
  const oneLine = inner < 34
  const mask = fadeTop || fadeBottom ? `linear-gradient(to bottom, transparent, black ${fadeTop}px, black calc(100% - ${fadeBottom}px), transparent)` : undefined
  return (
    <button
      type="button"
      data-slot="event-block"
      data-morph={o.key}
      aria-pressed={selected}
      style={{ ...calColor(o.color), ...style }}
      className={cn('group/block @container/block relative block size-full min-w-0 rounded-lg text-left text-xs leading-tight transition-[color,opacity,scale,box-shadow] duration-300 ease-(--cal-ease) outline-none focus-visible:ring-2 focus-visible:ring-ring', dragging ? 'z-10 scale-[1.02] shadow-xl' : 'active:scale-[0.985]', event.status === 'declined' && 'line-through opacity-55', past && !selected && 'opacity-60', className)}
      {...props}
    >
      {/* ground and edge run out where the time is not certain; the text stays readable */}
      <span aria-hidden className="absolute inset-0 overflow-hidden rounded-[inherit] ring-1 ring-background" style={{ maskImage: mask }}>
        <span className={cn('absolute inset-0 transition-colors duration-300', selected ? 'bg-(--cal)' : cn(cal.tint, 'group-hover/block:bg-[color-mix(in_oklab,var(--cal)_26%,var(--card))] dark:group-hover/block:bg-[color-mix(in_oklab,var(--cal)_40%,var(--card))]'), event.status === 'tentative' && !selected && 'cal-maybe')} />
        <span className={cn('absolute inset-y-1 left-1 w-[3px] rounded-full transition-colors duration-300', selected ? 'bg-white/70' : cal.solid)} />
      </span>
      <span className={cn('relative flex h-full min-w-0 flex-col overflow-hidden pr-1.5 pl-3 transition-colors duration-300', oneLine ? 'justify-center' : 'pt-1.5', selected ? 'text-white' : cal.ink)} style={fadeTop && !oneLine ? { paddingTop: 6 + fadeTop * 0.5 } : undefined}>
        <span className={cn('flex min-w-0 items-center gap-1 font-semibold', oneLine && 'leading-none')}>
          {event.icon && !oneLine && <EventIcon name={event.icon} plain className="hidden @min-[6rem]/block:block" />}
          <span className={cn('min-w-0 flex-1', inner < 62 ? 'cal-fade' : 'line-clamp-2 hyphens-auto')}>{event.title}</span>
          {o.recurring && <Repeat aria-label={t.repeats} className="hidden size-3 shrink-0 opacity-55 @min-[5.5rem]/block:block" strokeWidth={2.5} />}
        </span>
        {!oneLine && <EventTime o={o} className="cal-fade mt-0.5 shrink-0 text-[11px] opacity-80" />}
        {inner > 74 && event.place && (
          <span className="mt-0.5 flex min-w-0 shrink-0 items-center gap-1 text-[11px] opacity-80">
            <MapPin className="size-3 shrink-0" /> <span className="cal-fade min-w-0">{event.place.name}</span>
          </span>
        )}
        {inner > 118 && !!event.people?.length && <FaceStack people={event.people} size={20} max={3} className="mt-1.5 shrink-0 [&_*]:ring-transparent" />}
      </span>
      {children}
    </button>
  )
}
