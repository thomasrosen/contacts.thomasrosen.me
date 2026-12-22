import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import { useI18n, type I18n } from './lib/i18n'
import { clock, dateFrom, dayOf, isWeekend } from './lib/time'
import { scaleSteps, ticks, type Step } from './lib/timeline'
import type { TimeScale } from './lib/use-time-scale'

const tickLabel = (min: number, step: Step, { day, weekday, month }: I18n) => {
  const d = dayOf(min)
  switch (step.unit) {
    case 'hour':
      return clock(min)
    case 'day':
      return step.n === 1 ? `${weekday(d, 'narrow')} ${dateFrom(d).day}` : day(d, { day: 'numeric' })
    case 'month':
      return month(d, 'short')
    case 'year':
      return String(dateFrom(d).year)
  }
}
const contextLabel = (min: number, step: Step, { longDay, monthYear }: I18n) => (step.unit === 'day' ? longDay(dayOf(min)) : step.unit === 'month' ? monthYear(dayOf(min)) : String(dateFrom(dayOf(min)).year))

/**
 * The ruler of time: names and fine lines as in the other views; above them stands the larger unit. Both
 * follow the zoom, from hours to centuries.
 */
export function TimelineAxis({ scale, width, className }: { scale: TimeScale; width: number; className?: string }) {
  const i18n = useI18n()
  const { left, ppm } = scale
  const { label, minor, context } = scaleSteps(ppm)
  const x = (m: number) => (m - left) * ppm
  const to = left + width / ppm
  const contexts = context ? ticks(context, left, to) : []
  return (
    <div data-slot="timeline-axis" className={cn('relative h-11 overflow-hidden border-b select-none', className)}>
      {contexts.map((m, i) => {
        const end = contexts[i + 1] ?? Infinity
        // stays at the left edge until the next one pushes it out
        const text = contextLabel(m, context!, i18n)
        return (
          <span key={m} className="absolute top-1 left-0 text-sm leading-none font-semibold whitespace-nowrap" style={{ transform: `translateX(${Math.min(Math.max(10, x(m) + 5), x(end) - text.length * 7.5 - 14)}px)` }}>
            {text}
          </span>
        )
      })}
      {minor && ticks(minor, left, to).map((m) => <span key={`m${m}`} className="absolute bottom-0 left-0 h-1.5 w-px bg-foreground/15" style={{ transform: `translateX(${x(m)}px)` }} />)}
      {ticks(label, left, to).map((m) => (
        <span key={m} className="absolute bottom-0 left-0 h-5 w-px bg-foreground/10" style={{ transform: `translateX(${x(m)}px)` }}>
          <span className={cn('absolute bottom-1.5 left-1.5 text-xs leading-none whitespace-nowrap text-muted-foreground tabular-nums', label.unit === 'day' && label.n === 1 && isWeekend(dayOf(m)) && 'opacity-70')}>{tickLabel(m, label, i18n)}</span>
        </span>
      ))}
    </div>
  )
}

/** The lines of the ruler behind the entries. */
export function TimelineLines({ scale, width }: { scale: TimeScale; width: number }) {
  const { left, ppm } = scale
  const lines = useMemo(() => ticks(scaleSteps(ppm).label, left, left + width / ppm), [left, ppm, width])
  return lines.map((m) => <span key={m} aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-px bg-foreground/8" style={{ transform: `translateX(${(m - left) * ppm}px)` }} />)
}
