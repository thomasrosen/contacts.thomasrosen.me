import { useMemo, type CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import { EventSpan } from './event-span'
import { isBar, layoutBars } from './lib/layout'
import type { Occurrence } from './lib/types'
import { MoreCount } from './more-count'

export const LANE = 23

/** How many rows the bars of these days need, and how many are shown while folded. */
// eslint-disable-next-line react/only-export-components
export function useBars(list: Occurrence[], first: number, last: number) {
  return useMemo(() => layoutBars(list.filter(isBar), first, last), [list, first, last])
}

/**
 * The all-day events above the hours, as bars across their days. More than `max` rows are folded into
 * a number per day. `first`: the day at the left edge, `width`: of one day.
 */
export function AllDayLane({ bars, first, width, max, selected, now, sticky, onOpen, onMore, className, style }: { bars: ReturnType<typeof useBars>; first: number; width: number; max: number; selected?: string; now: number; sticky?: number; onOpen?: (o: Occurrence) => void; onMore?: () => void; className?: string; style?: CSSProperties }) {
  const rows = Math.max(0, ...bars.map((b) => b.lane + 1))
  // the last row holds the numbers when not everything fits
  const shown = rows > max ? max - 1 : rows
  const hidden = new Map<number, string[]>()
  if (rows > max) for (const b of bars) if (b.lane >= shown) for (let d = b.first; d <= b.last; d++) hidden.set(d, [...(hidden.get(d) ?? []), b.o.color])
  return (
    <div data-slot="all-day-lane" className={cn('relative', className)} style={style}>
      {bars
        .filter((b) => b.lane < shown)
        .map((b) => (
          <div key={b.o.key} className="absolute transition-[top] duration-300 ease-(--cal-ease)" style={{ top: b.lane * LANE, left: (b.first - first) * width + 1, width: (b.last - b.first + 1) * width - 3 }}>
            <EventSpan o={b.o} before={b.before} after={b.after} selected={selected === b.o.key} past={b.o.end < now} sticky={sticky} className="h-[21px] text-xs" onClick={() => onOpen?.(b.o)} />
          </div>
        ))}
      {[...hidden].map(([d, colors]) => (
        <MoreCount key={d} colors={colors} onClick={onMore} className="absolute" style={{ top: shown * LANE, left: (d - first) * width + 1 }} />
      ))}
    </div>
  )
}
