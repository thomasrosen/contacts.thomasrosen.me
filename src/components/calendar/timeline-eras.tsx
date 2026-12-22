import { cn } from '@/lib/utils'
import { textWidth } from './lib/timeline'
import type { TimeScale } from './lib/use-time-scale'

export type Era = { title: string; from: number; to: number }

/** The great stretches of a life or a history above the ruler. A name stays in the middle of what is seen of its era. */
export function TimelineEras({ eras, scale, width, onEra, className }: { eras: Era[]; scale: TimeScale; width: number; onEra?: (era: Era) => void; className?: string }) {
  const { left, ppm } = scale
  return (
    <div data-slot="timeline-eras" className={cn('relative h-8 overflow-hidden select-none', className)}>
      {eras.map((e) => {
        const a = (e.from - left) * ppm, b = (e.to - left) * ppm
        if (b < 0 || a > width) return null
        const from = Math.max(0, a), to = Math.min(width, b), text = textWidth(e.title, '600 15px "Geist Variable", sans-serif') + 16
        return (
          <button key={e.title} type="button" onClick={() => onEra?.(e)} className="absolute inset-y-0 left-0 text-[15px] font-semibold tracking-tight outline-none focus-visible:bg-muted" style={{ transform: `translateX(${a}px)`, width: b - a }}>
            {a > 0 && <span className="absolute inset-y-1 left-0 border-l border-dashed border-foreground/45" />}
            <span className={cn('absolute top-1/2 left-0 -translate-y-1/2 whitespace-nowrap transition-opacity duration-300', to - from < text && 'opacity-0')} style={{ marginLeft: (from + to) / 2 - a - text / 2 + 8 }}>
              {e.title}
            </span>
          </button>
        )
      })}
    </div>
  )
}
