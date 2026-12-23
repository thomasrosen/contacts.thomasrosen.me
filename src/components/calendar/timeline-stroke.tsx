import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { cal, calColor } from './lib/color'
import type { TimelineItem } from './lib/timeline'
import type { TimeScale } from './lib/use-time-scale'
import { nameSteps, ROW, rowSize, TimelineNames, type Face, type RowSize } from './timeline-names'

const LEAST = 3
/** From the middle of a stroke to its name, in px: beside it, but not far from it if it is very wide. */
const toName = (w: number) => Math.max(5, Math.min(44, w / 2 + 3))
/** Where a stroke begins and ends with a name of a certain length beside it, in px from the beginning of time. */
// eslint-disable-next-line react/only-export-components
export function strokeSpan(i: TimelineItem, ppm: number, name: number): [number, number] {
  const w = Math.max(LEAST, (i.to - i.from) * ppm), mid = ((i.from + i.to) / 2) * ppm
  return [mid - w / 2, Math.max(mid + w / 2, name && mid + toName(w) + name)]
}

/**
 * A single moment on the timeline, such as a birth: a stroke with its name beside it. If it is only roughly
 * known, the stroke is as wide as the time in which it can lie, and runs out to both sides.
 */
export function TimelineStroke({ item, scale: { left, ppm }, detail = 0, size = DEFAULT, face, selected, className, ...props }: { item: TimelineItem; scale: TimeScale; /** Which of its `nameSteps`, from 0 for the whole name; none without room. */ detail?: number; size?: RowSize; /** Draws a picture. */ face?: Face; selected?: boolean } & ComponentProps<'button'>) {
  const names = nameSteps(item, size)[detail]
  const [from, to] = strokeSpan(item, ppm, names?.width ?? 0), w = Math.max(LEAST, (item.to - item.from) * ppm)
  const exact = item.surely < item.until, soft = !exact && w > LEAST * 2
  return (
    <button
      type="button"
      data-slot="timeline-stroke"
      data-morph={item.key}
      aria-pressed={selected}
      aria-label={item.title}
      title={[item.title, item.occurrence.event.note].filter(Boolean).join('\n')}
      style={{ ...calColor(item.color), transform: `translateX(${from - left * ppm}px)`, width: to - from, height: size.bar }}
      className={cn(
        // easier to hit than it is wide
        'group/stroke absolute top-0 left-0 rounded-[3px] text-left text-xs leading-none font-medium transition-opacity duration-300 outline-none before:absolute before:inset-y-0 before:-inset-x-1 focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
      {...props}
    >
      <span aria-hidden className={cn('absolute inset-y-0 left-0 transition-opacity', soft ? 'opacity-70 group-hover/stroke:opacity-100' : cn('rounded-[1.5px]', cal.solid, !names && 'opacity-60 group-hover/stroke:opacity-100'))} style={{ width: w, background: soft ? 'linear-gradient(to right, transparent, var(--cal), transparent)' : undefined }} />
      {names && (
        <span className={cn('absolute top-0 block', selected && 'font-bold', cal.ink)} style={{ left: w / 2 + toName(w) }}>
          <TimelineNames item={item} texts={names.texts} size={size} face={face} />
        </span>
      )}
    </button>
  )
}
const DEFAULT = rowSize(ROW)
