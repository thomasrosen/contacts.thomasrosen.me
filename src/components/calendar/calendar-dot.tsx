import { cn } from '@/lib/utils'
import { calColor } from './lib/color'

/** The colour of a calendar as a dot. `hollow`: the calendar is switched off. */
export function CalendarDot({ color, hollow, className }: { color: string; hollow?: boolean; className?: string }) {
  return (
    <span
      data-slot="calendar-dot"
      aria-hidden
      style={calColor(color)}
      className={cn('inline-block size-2.5 shrink-0 rounded-full border-2 border-(--cal) transition-colors duration-300', !hollow && 'bg-(--cal)', className)}
    />
  )
}
