import { cn } from '@/lib/utils'
import { calColor } from './lib/color'
import { clock, minutesFrom } from './lib/time'
import type { EventPhase } from './lib/types'

/** The parts of an event one below the other, on a line in its colour. */
export function PhaseList({ phases, color }: { phases: EventPhase[]; color: string }) {
  const time = (iso: string) => (iso.length > 10 ? clock(minutesFrom(iso)) : iso.slice(0, 7))
  return (
    <ol data-slot="phase-list" style={calColor(color)} className="py-2">
      {phases.map((p, i) => (
        <li key={p.title + p.start} className="relative flex items-baseline gap-3 px-3 py-1.5 text-sm">
          <span className="w-13 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{time(p.start)}</span>
          <span aria-hidden className="relative w-2 self-stretch">
            <span className={cn('absolute left-1/2 w-0.5 -translate-x-1/2 bg-(--cal)/35', i ? '-top-1.5' : 'top-2.5', i < phases.length - 1 ? '-bottom-1.5' : 'bottom-2.5')} />
            <span className="absolute top-1.5 left-0 size-2 rounded-full bg-(--cal) ring-2 ring-background" />
          </span>
          <span className="min-w-0 flex-1">{p.title}</span>
        </li>
      ))}
    </ol>
  )
}
