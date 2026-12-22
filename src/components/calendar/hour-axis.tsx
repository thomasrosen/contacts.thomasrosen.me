import { cn } from '@/lib/utils'
import { hours } from './day-column'
import { DAY, HOUR, clock, minuteOfDay } from './lib/time'

/**
 * The hours at the edge of a day; with room also the halves and quarters. The one the now-line passes steps
 * aside. `mark`: the exact time (a minute of the day) where something is being put.
 */
export function HourAxis({ hourHeight, now, mark, from = 0, to = 24, className }: { hourHeight: number; now?: number; mark?: number; from?: number; to?: number; className?: string }) {
  const at = now === undefined ? -DAY : minuteOfDay(now)
  const step = hourHeight >= 170 ? 15 : hourHeight >= 88 ? 30 : hourHeight >= 17 ? HOUR : 3 * HOUR
  const near = (HOUR * 14) / hourHeight
  const times = Array.from({ length: Math.ceil(((to - from) * HOUR) / step) - 1 }, (_, i) => from * HOUR + (i + 1) * step)
  return (
    <div data-slot="hour-axis" aria-hidden className={cn('relative text-[11px] leading-none text-muted-foreground tabular-nums', className)} style={{ height: hours((to - from) * HOUR) }}>
      {times.map((m) => {
        const full = m % HOUR === 0
        return (
          <span key={m} className={cn('absolute right-2 -translate-y-1/2 transition-opacity duration-300', !full && 'cal-pop text-[10px] opacity-60', (Math.abs(at - m) < near || (mark !== undefined && Math.abs(mark - m) < near && mark !== m)) && 'opacity-0')} style={{ top: hours(m - from * HOUR) }}>
            {full ? clock(m) : clock(m).slice(2)}
          </span>
        )
      })}
      {mark !== undefined && (
        <span className="absolute right-2 z-20 -translate-y-1/2 font-semibold text-foreground" style={{ top: hours(mark - from * HOUR) }}>
          {mark % HOUR ? clock(mark).slice(2) : clock(mark)}
        </span>
      )}
    </div>
  )
}
