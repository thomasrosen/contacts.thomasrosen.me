import { MapPin, Repeat } from '@/components/icons'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { EventTime } from './event-time'
import { FaceStack } from './face-stack'
import { cal, calColor } from './lib/color'
import { useI18n } from './lib/i18n'
import type { Occurrence } from './lib/types'

/**
 * An event among the hours of a day; fills the box it is put into. What it shows depends on `room`, the
 * height in px that nothing covers. `fadeTop`/`fadeBottom` (parts of the height): start or end are only
 * roughly known, the colour runs out softly.
 */
export function EventBlock({ o, room, selected, past, fadeTop = 0, fadeBottom = 0, indent = 0, lifted, className, style, children, ...props }: { o: Occurrence; room: number; selected?: boolean; past?: boolean; fadeTop?: number; fadeBottom?: number; /** px the text begins lower, where the start fades in */ indent?: number; lifted?: boolean } & ComponentProps<'button'>) {
  const { event } = o
  const { t } = useI18n()
  const inner = room - indent
  const oneLine = inner < 33
  const mask = fadeTop || fadeBottom ? `linear-gradient(to bottom, ${selected ? 'rgb(0 0 0 / 0.55)' : 'transparent'}, black ${(fadeTop * 100).toFixed(1)}%, black ${(100 - fadeBottom * 100).toFixed(1)}%, transparent)` : undefined
  // the page shows through nowhere, also not where one event lies on another; only where it begins softly
  const ground = fadeTop || fadeBottom ? `linear-gradient(to bottom, transparent, black ${(fadeTop * 45).toFixed(1)}%, black ${(100 - fadeBottom * 45).toFixed(1)}%, transparent)` : undefined
  const pale = event.status === 'declined' && !selected
  const lines = Math.min(3, Math.max(1, Math.floor((inner - 20) / 15)))
  return (
    <button
      type="button"
      data-slot="event-block"
      data-pick={o.event.pick}
      data-morph={o.key}
      aria-pressed={selected}
      style={{ ...calColor(o.color), ...style }}
      className={cn('group/block @container/block relative block size-full min-w-0 rounded-[4px] text-left text-xs leading-tight transition-[color,opacity,box-shadow] duration-300 ease-(--cal-ease) outline-none focus-visible:ring-2 focus-visible:ring-ring', lifted && 'shadow-xl', event.status === 'declined' && 'line-through', className)}
      {...props}
    >
      <span aria-hidden className={cn('absolute inset-0 rounded-[inherit] bg-background', !ground && 'ring-1 ring-background')} style={{ maskImage: ground }} />
      {/* ground and edge run out where the time is not certain; the text stays readable */}
      <span aria-hidden className={cn('absolute inset-0 overflow-hidden rounded-[inherit]', pale ? 'opacity-45' : past && !selected && 'opacity-75')} style={{ maskImage: mask }}>
        <span className={cn('absolute inset-0 transition-colors duration-300', selected ? 'bg-(--cal)' : cn(cal.tint, 'group-hover/block:bg-[color-mix(in_oklab,var(--cal)_30%,var(--card))] dark:group-hover/block:bg-[color-mix(in_oklab,var(--cal)_44%,var(--card))]'), event.status === 'tentative' && !selected && 'cal-maybe')} />
        <span className={cn('absolute inset-y-0 left-0 w-[3px] transition-colors duration-300', selected ? 'bg-(--cal-on)/40' : cal.solid)} />
      </span>
      <span className={cn('absolute inset-x-0 top-0 flex min-w-0 flex-col overflow-hidden pr-1 pl-2 transition-colors duration-300', oneLine ? 'justify-center' : 'pt-1', selected ? 'text-(--cal-on)' : cal.ink, pale ? 'opacity-60' : past && !selected && 'opacity-80')} style={{ height: Math.min(room, indent + inner), maxHeight: '100%', paddingTop: indent ? indent + (oneLine ? 0 : 4) : undefined }}>
        <span className={cn('flex min-w-0 items-start gap-1 font-semibold', oneLine && 'items-center leading-none')}>
          <span className={cn('min-w-0 flex-1', lines === 1 ? 'cal-fade' : lines === 2 ? 'line-clamp-2 hyphens-auto' : 'line-clamp-3 hyphens-auto')}>{event.title}</span>
          {o.recurring && <Repeat aria-label={t.repeats} className="hidden size-3 shrink-0 opacity-55 @min-[6rem]/block:block" bold />}
        </span>
        {!oneLine && <EventTime o={o} className="cal-fade mt-px shrink-0 text-2xs opacity-85" />}
        {inner > 66 && event.place && (
          <span className="mt-0.5 flex min-w-0 shrink-0 items-center gap-1 text-2xs opacity-85">
            <MapPin className="size-3 shrink-0" /> <span className="cal-fade min-w-0">{event.place.name}</span>
          </span>
        )}
        {inner > 104 && !!event.people?.length && <FaceStack people={event.people} size={20} max={3} className="mt-1.5 shrink-0" />}
        {inner > 150 && event.note && <span className="mt-1.5 line-clamp-4 text-2xs whitespace-pre-line opacity-85">{event.note}</span>}
      </span>
      {children}
    </button>
  )
}
