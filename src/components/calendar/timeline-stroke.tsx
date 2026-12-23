import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { cal, calColor } from './lib/color'
import { textWidth, type TimelineItem } from './lib/timeline'
import type { TimeScale } from './lib/use-time-scale'

const LEAST = 3
/** From the middle of the stroke to its name, in px. */
const TO_NAME = 7
/** How much room a stroke takes with its name, in px. */
// eslint-disable-next-line react/only-export-components
export const strokeWidth = (item: TimelineItem, ppm: number) => {
  const w = Math.max(LEAST, (item.to - item.from) * ppm)
  return Math.max(w, w / 2 + TO_NAME + textWidth(item.title))
}

/**
 * A single moment on the timeline, such as a birth: a stroke with its name beside it. If it is only roughly
 * known, the stroke is as wide as the time in which it can lie, and runs out to both sides.
 */
export function TimelineStroke({ item, scale: { left, ppm }, named = true, selected, className, ...props }: { item: TimelineItem; scale: TimeScale; /** Without its name where there is no room. */ named?: boolean; selected?: boolean } & ComponentProps<'button'>) {
  const w = Math.max(LEAST, (item.to - item.from) * ppm), a = ((item.from + item.to) / 2 - left) * ppm - w / 2
  const exact = item.surely < item.until, soft = !exact && w > LEAST * 2
  return (
    <button
      type="button"
      data-slot="timeline-stroke"
      data-morph={item.key}
      aria-pressed={selected}
      aria-label={item.title}
      title={[item.title, item.occurrence.event.note].filter(Boolean).join('\n')}
      style={{ ...calColor(item.color), transform: `translateX(${a}px)`, width: named ? strokeWidth(item, ppm) : w }}
      className={cn(
        // easier to hit than it is wide
        'group/stroke absolute top-0 left-0 h-[22px] rounded-[3px] text-left text-xs leading-none font-medium transition-opacity duration-300 outline-none before:absolute before:inset-y-0 before:-inset-x-1 focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
      {...props}
    >
      <span aria-hidden className={cn('absolute inset-y-0 left-0 transition-opacity', soft ? 'opacity-70 group-hover/stroke:opacity-100' : cn('rounded-[1.5px]', cal.solid, !named && 'opacity-60 group-hover/stroke:opacity-100'))} style={{ width: w, background: soft ? 'linear-gradient(to right, transparent, var(--cal), transparent)' : undefined }} />
      {named && (
        <span className={cn('absolute top-0 flex h-full items-center whitespace-nowrap', selected && 'font-bold', cal.ink)} style={{ left: w / 2 + TO_NAME }}>
          {item.title}
        </span>
      )}
    </button>
  )
}
