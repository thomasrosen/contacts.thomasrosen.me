import { createContext, use, useState } from 'react'
import type { Matcher, MonthCaptionProps } from 'react-day-picker'
import { enGB } from 'react-day-picker/locale'
import { ChevronRight } from '@/components/icons'
import { Calendar, CalendarDayButton } from '@/components/ui/calendar'
import { cn } from '@/lib/utils'
import { useCalendar } from './calendar-context'
import { CalendarDot } from './calendar-dot'
import { addMonths, dateFrom, dayFrom, dayOf } from './lib/time'
import { turns, useSwipe } from './lib/use-swipe'

const toDate = (day: number) => {
  const { year, month, day: d } = dateFrom(day)
  return new Date(year, month - 1, d)
}
const two = (n: number) => String(n).padStart(2, '0')
const fromDate = (d: Date) => dayFrom(`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`)

/** A day of the small month, with dots for what it holds. */
function MiniDay({ children, className, ...props }: React.ComponentProps<typeof CalendarDayButton>) {
  const { index } = useCalendar()
  const { today, shown, range, first, last, choosing } = props.modifiers
  const colors = [...new Set(index.days(fromDate(props.day.date)).map((o) => o.color))].slice(0, 3)
  return (
    <CalendarDayButton
      {...props}
      className={cn(
        className,
        // the frame of the focus only for the keyboard, and round like the day
        'isolate rounded-full border-0 text-sm transition-colors duration-300 group-data-[focused=true]/day:ring-0 group-data-[focused=true]/day:focus-visible:ring-2 group-data-[focused=true]/day:focus-visible:ring-ring',
        // today is always a red circle; the day one looks at is a black one
        today && (!choosing || shown) && 'bg-red-500 font-semibold text-white hover:bg-red-500 hover:text-white dark:hover:bg-red-500',
        // where one chooses, only what is chosen is full
        today && choosing && !shown && 'bg-red-500/15 font-semibold text-red-500 hover:bg-red-500/25 hover:text-red-500 dark:hover:bg-red-500/25 dark:hover:text-red-500',
        choosing && 'text-base',
        shown && !today && 'bg-foreground font-semibold text-background hover:bg-foreground hover:text-background dark:hover:bg-foreground dark:hover:text-background',
        // several days lie on one band, from edge to edge
        range && "before:absolute before:inset-x-0 before:inset-y-0.5 before:-z-10 before:bg-foreground/8 before:content-['']",
        range && today && 'bg-transparent hover:bg-transparent dark:hover:bg-transparent',
        first && 'before:rounded-l-full',
        last && 'before:rounded-r-full',
      )}
    >
      {range && today && <span aria-hidden className="absolute inset-0.5 -z-10 m-auto aspect-square h-[calc(100%-0.25rem)] rounded-full bg-red-500 opacity-100!" />}
      {children}
      <span className="absolute bottom-1 flex gap-px opacity-100!">
        {colors.map((color) => (
          <CalendarDot key={color} color={today || (shown && !range) ? 'currentColor' : color} className="size-1 border-0" />
        ))}
      </span>
    </CalendarDayButton>
  )
}

const OnTitle = createContext<((day: number) => void) | undefined>(undefined)
/** "Januar 2027 ›" at the left; a tap goes on to the years. */
function MiniTitle({ calendarMonth, children, className }: MonthCaptionProps) {
  const onTitle = use(OnTitle)
  if (!onTitle) return <div className={className}>{children}</div>
  return (
    <div className={className}>
      <button type="button" className="flex h-full items-center gap-0.5 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onTitle(fromDate(calendarMonth.date))}>
        {children}
        <ChevronRight className="size-4 text-muted-foreground" />
      </button>
    </div>
  )
}
const PARTS = { DayButton: MiniDay, MonthCaption: MiniTitle }

/**
 * A small month to jump to a day (shadcn's Calendar). `range`: how many days from `day` on the main view
 * shows. `locale`: of react-day-picker, for another language. `onTitle`: a tap on the name of the month.
 * `choosing`: one day is chosen for a field, nothing but the days of the month; `chosen`, if there is one already.
 */
export function MiniMonth({ day, range = 1, onDay, onTitle, choosing = false, chosen, locale = enGB, className }: { day: number; range?: number; onDay: (day: number) => void; onTitle?: (day: number) => void; choosing?: boolean; chosen?: number; locale?: React.ComponentProps<typeof Calendar>['locale']; className?: string }) {
  const { now } = useCalendar()
  // turns along with the day that is shown, and can be leafed through on its own
  const [view, setView] = useState({ day, month: toDate(day) })
  if (view.day !== day) setView({ day, month: toDate(day) })
  const to = toDate(day + range - 1), mark = choosing ? chosen : day
  const swipe = useSwipe({ move: () => {}, end: (by, speed) => turns(by, speed) && setView({ day, month: toDate(addMonths(fromDate(view.month), turns(by, speed))) }) })
  const modifiers: Record<string, Matcher> = range > 1 ? { range: { from: toDate(day), to }, first: toDate(day), last: to } : { shown: mark !== undefined && toDate(mark), choosing }
  return (
    <OnTitle value={onTitle}><div className="touch-pan-y" {...swipe}><Calendar
      locale={locale}
      showWeekNumber={!choosing}
      showOutsideDays={!choosing}
      fixedWeeks={!choosing}
      month={view.month}
      onMonthChange={(month) => setView({ day, month })}
      today={toDate(dayOf(now))}
      modifiers={modifiers}
      onDayClick={(d) => onDay(fromDate(d))}
      className={cn('w-full bg-transparent p-1 [--cell-size:--spacing(8.5)]', className)}
      classNames={{
        week: 'mt-0.5 flex w-full',
        today: '',
        month: 'flex w-full flex-col gap-2',
        month_caption: 'flex h-(--cell-size) w-full items-center px-2',
        caption_label: 'text-base font-semibold select-none first-letter:uppercase',
        nav: 'absolute top-0 right-0 z-10 flex gap-1',
        weekday: 'flex-1 text-2xs font-semibold text-muted-foreground uppercase select-none',
      }}
      components={PARTS}
    /></div></OnTitle>
  )
}
