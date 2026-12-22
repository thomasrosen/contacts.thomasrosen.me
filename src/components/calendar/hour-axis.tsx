import { cn } from '@/lib/utils'
import { DAY, HOUR, clock, minuteOfDay } from './lib/time'

/** The hours at the edge of a day. The one the now-line passes steps aside. */
export function HourAxis({ hourHeight, now, from = 0, to = 24, className }: { hourHeight: number; now?: number; from?: number; to?: number; className?: string }) {
  const at = now === undefined ? -DAY : minuteOfDay(now)
  return (
    <div data-slot="hour-axis" aria-hidden className={cn('relative text-[11px] leading-none text-muted-foreground tabular-nums', className)} style={{ height: (to - from) * hourHeight }}>
      {Array.from({ length: to - from - 1 }, (_, i) => from + i + 1).map((h) => (
        <span key={h} className={cn('absolute right-2 -translate-y-1/2 transition-opacity duration-300', Math.abs(at - h * HOUR) < (HOUR * 14) / hourHeight && 'opacity-0')} style={{ top: (h - from) * hourHeight }}>
          {clock(h * HOUR)}
        </span>
      ))}
    </div>
  )
}
