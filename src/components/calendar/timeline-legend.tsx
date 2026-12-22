import { cn } from '@/lib/utils'
import { calColor } from './lib/color'
import type { CalendarSource } from './lib/types'

/** What the colours mean; a tap hides or shows all entries of one. */
export function TimelineLegend({ groups, hidden, onToggle, className }: { groups: CalendarSource[]; hidden: ReadonlySet<string>; onToggle: (id: string) => void; className?: string }) {
  return (
    <div data-slot="timeline-legend" className={cn('cal-noscrollbar flex gap-1 overflow-x-auto', className)}>
      {groups.map((g) => {
        const on = !hidden.has(g.id)
        return (
          <button key={g.id} type="button" aria-pressed={on} onClick={() => onToggle(g.id)} style={calColor(g.color)} className={cn('flex h-8 shrink-0 items-center gap-2 rounded-full px-2.5 text-[13px] font-medium transition-[background-color,opacity] duration-300 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring', !on && 'text-muted-foreground')}>
            <span aria-hidden className="relative h-[5px] w-5">
              <span className={cn('absolute inset-0 origin-left bg-(--cal) transition-transform duration-300 ease-(--cal-ease)', !on && 'scale-x-0')} />
              <span className="absolute -inset-y-1 left-0 w-0.5 rounded-full bg-(--cal)" />
              <span className={cn('absolute -inset-y-1 left-0 w-0.5 rounded-full bg-(--cal) transition-transform duration-300 ease-(--cal-ease)', on && 'translate-x-[18px]')} />
            </span>
            {g.name}
          </button>
        )
      })}
    </div>
  )
}
