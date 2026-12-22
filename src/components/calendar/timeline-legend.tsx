import { cn } from '@/lib/utils'
import { CalendarDot } from './calendar-dot'
import type { CalendarSource } from './lib/types'

/** What the colours mean; a tap hides or shows all entries of one. */
export function TimelineLegend({ groups, hidden, onToggle, className }: { groups: CalendarSource[]; hidden: ReadonlySet<string>; onToggle: (id: string) => void; className?: string }) {
  return (
    <div data-slot="timeline-legend" className={cn('cal-noscrollbar flex gap-1 overflow-x-auto', className)}>
      {groups.map((g) => {
        const on = !hidden.has(g.id)
        return (
          <button key={g.id} type="button" aria-pressed={on} onClick={() => onToggle(g.id)} className={cn('flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium transition-colors duration-300 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring', !on && 'text-muted-foreground')}>
            <CalendarDot color={g.color} hollow={!on} />
            {g.name}
          </button>
        )
      })}
    </div>
  )
}
