import { motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { spring } from './lib/motion'
import { dateFrom, isWeekend } from './lib/time'

/**
 * The number of a day. Today is red, the chosen day black (today and chosen: red and filled).
 * `group`: day numbers with the same group share one circle, which slides from day to day.
 */
export function DayNumber({ day, today, selected, group, faded, className }: { day: number; today?: boolean; selected?: boolean; group?: string; faded?: boolean; className?: string }) {
  const filled = selected || (today && !group)
  return (
    <span data-slot="day-number" className={cn('relative inline-flex size-[1.9em] items-center justify-center leading-none font-medium tabular-nums', className)}>
      {filled && <motion.span layoutId={group && `day-${group}`} transition={spring} className={cn('absolute inset-0 rounded-full transition-colors duration-300', today ? 'bg-red-500' : 'bg-foreground')} />}
      <span
        className={cn(
          'relative transition-colors duration-300',
          filled ? (today ? 'text-white' : 'text-background') : today ? 'font-semibold text-red-500' : faded ? 'text-muted-foreground/50' : isWeekend(day) ? 'text-muted-foreground' : 'text-foreground',
        )}
      >
        {dateFrom(day).day}
      </span>
    </span>
  )
}
