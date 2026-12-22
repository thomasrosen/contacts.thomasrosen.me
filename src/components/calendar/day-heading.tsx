import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { DayNumber } from './day-number'
import { useI18n } from './lib/i18n'

/** Weekday and number on top of a day's column. */
export function DayHeading({ day, today, selected, stacked, className, ...props }: { day: number; today?: boolean; selected?: boolean; stacked?: boolean } & ComponentProps<'button'>) {
  const { weekday, longDay } = useI18n()
  return (
    <button type="button" data-slot="day-heading" aria-label={longDay(day)} className={cn('flex w-full items-center justify-center rounded-lg text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring', stacked ? 'flex-col' : 'gap-1', className)} {...props}>
      <span className={cn('leading-none transition-colors duration-300', stacked && 'mb-0.5 text-[11px]', today ? 'font-medium text-red-500' : 'text-muted-foreground')}>{weekday(day, 'short')}</span>
      <DayNumber day={day} today={today} selected={selected} />
    </button>
  )
}
