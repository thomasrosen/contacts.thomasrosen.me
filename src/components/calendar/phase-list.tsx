import { cn } from '@/lib/utils'
import { calColor } from './lib/color'
import { clock, minutesFrom } from './lib/time'
import type { EventPhase } from './lib/types'

/** The parts of an event one below the other, on a line in its colour. `compact`: below the event in a list. */
export function PhaseList({ phases, color, compact }: { phases: EventPhase[]; color: string; compact?: boolean }) {
  const time = (iso: string) => (iso.length > 10 ? clock(minutesFrom(iso)) : iso.slice(0, 7))
  return (
    <ol data-slot="phase-list" style={calColor(color)} className={compact ? 'pb-1 pl-2' : 'py-2'}>
      {phases.map((p, i) => (
        <li key={p.title + p.start} className={cn('relative flex items-baseline', compact ? 'gap-2 py-0.5 text-xs' : 'gap-3 px-3 py-1.5 text-sm')}>
          <span className={cn('shrink-0 text-right text-xs text-muted-foreground tabular-nums', compact ? 'order-2' : 'w-13')}>{time(p.start)}</span>
          <span aria-hidden className={cn('relative w-2 self-stretch', compact && '-ml-[2.5px]')}>
            <span className={cn('absolute left-1/2 w-0.5 -translate-x-1/2 bg-(--cal)/35', i ? '-top-1.5' : compact ? 'top-2' : 'top-2.5', i < phases.length - 1 ? '-bottom-1.5' : compact ? 'bottom-2' : 'bottom-2.5')} />
            <span className={cn('absolute left-1/2 -translate-x-1/2 rounded-full bg-(--cal) ring-2 ring-background', compact ? 'top-1.5 size-1.5' : 'top-1.5 size-2')} />
          </span>
          <span className={cn('min-w-0 flex-1', compact && 'order-3 truncate')}>{p.title}</span>
        </li>
      ))}
    </ol>
  )
}
