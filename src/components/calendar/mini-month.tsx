import { useState } from 'react'
import type { Matcher } from 'react-day-picker'
import { enGB } from 'react-day-picker/locale'
import { Calendar, CalendarDayButton } from '@/components/ui/calendar'
import { cn } from '@/lib/utils'
import { useCalendar } from './calendar-context'
import { CalendarDot } from './calendar-dot'
import { dateFrom, dayFrom, dayOf } from './lib/time'

const toDate = (day: number) => {
  const { year, month, day: d } = dateFrom(day)
  return new Date(year, month - 1, d)
}
const two = (n: number) => String(n).padStart(2, '0')
const fromDate = (d: Date) => dayFrom(`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`)

/** A day of the small month, with dots for what it holds. */
function MiniDay({ children, className, ...props }: React.ComponentProps<typeof CalendarDayButton>) {
  const { index } = useCalendar()
  const { today, shown, range, first, last } = props.modifiers
  const colors = [...new Set(index.days(fromDate(props.day.date)).map((o) => o.color))].slice(0, 3)
  return (
    <CalendarDayButton
      {...props}
      className={cn(
        className,
        'rounded-full transition-colors duration-300',
        shown && !range && (today ? 'bg-red-500 text-white hover:bg-red-500 hover:text-white' : 'bg-foreground text-background hover:bg-foreground hover:text-background dark:hover:text-background'),
        range && 'rounded-none bg-muted',
        first && 'rounded-l-full',
        last && 'rounded-r-full',
        today && (!shown || range) && 'font-semibold text-red-500',
      )}
    >
      {children}
      <span className="absolute bottom-1 flex gap-px opacity-100!">
        {colors.map((color) => (
          <CalendarDot key={color} color={color} className="size-1 border-0" />
        ))}
      </span>
    </CalendarDayButton>
  )
}
const PARTS = { DayButton: MiniDay }

/**
 * A small month to jump to a day (shadcn's Calendar). `range`: how many days from `day` on the main view
 * shows. `locale`: of react-day-picker, for another language.
 */
export function MiniMonth({ day, range = 1, onDay, locale = enGB, className }: { day: number; range?: number; onDay: (day: number) => void; locale?: React.ComponentProps<typeof Calendar>['locale']; className?: string }) {
  const { now } = useCalendar()
  // turns along with the day that is shown, and can be leafed through on its own
  const [view, setView] = useState({ day, month: toDate(day) })
  if (view.day !== day) setView({ day, month: toDate(day) })
  const to = toDate(day + range - 1)
  const modifiers: Record<string, Matcher> = range > 1 ? { range: { from: toDate(day), to }, first: toDate(day), last: to } : { shown: toDate(day) }
  return (
    <Calendar
      locale={locale}
      showWeekNumber
      fixedWeeks
      month={view.month}
      onMonthChange={(month) => setView({ day, month })}
      today={toDate(dayOf(now))}
      modifiers={modifiers}
      onDayClick={(d) => onDay(fromDate(d))}
      className={cn('w-full bg-transparent p-1 [--cell-size:--spacing(8.5)]', className)}
      classNames={{ week: 'mt-0.5 flex w-full', today: '' }}
      components={PARTS}
    />
  )
}
