import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import type { Stop } from './time'
import type { Timeline } from './timeline'

const TRACK = 'h-6 w-full cursor-pointer appearance-none bg-transparent accent-white [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-white/30 [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-white/30 [&::-webkit-slider-thumb]:-mt-2 [&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white'
/** As wide as the knob: its middle is never closer to the end than half of that. */
const KNOB = 1.25

/** All times at once, or one of them; between two, one becomes the other. */
export function TimeSlider({ timeline, stops, at, onChange }: { timeline: Timeline; stops: Stop[]; at: number | null; onChange: (at: number | null) => void }) {
  const [others, setOthers] = useState(0.1)
  const from = stops[0].at, to = stops[stops.length - 1].at, span = to - from || 1
  const near = at === null ? undefined : stops.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a))

  useEffect(() => {
    // not more often than the screen shows it
    const frame = requestAnimationFrame(() => timeline.show(at, others))
    return () => cancelAnimationFrame(frame)
  }, [timeline, at, others])

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-2">
      <div className="flex items-center gap-3">
        <p className="flex-1 text-2xl font-semibold tabular-nums" aria-live="polite">{near?.label ?? 'Alle Zeiten'}</p>
        <label className={cn('flex items-center gap-2 text-sm text-white/70 transition-opacity', at === null && 'pointer-events-none opacity-0')}>
          Andere Zeiten
          <input type="range" min={0} max={1} step="any" value={others} disabled={at === null} onChange={(e) => setOthers(e.target.valueAsNumber)} className={cn(TRACK, 'w-24')} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" aria-pressed={at === null} onClick={() => onChange(null)} className="h-8 shrink-0 rounded-full bg-white/15 px-4 text-sm font-medium aria-pressed:bg-white aria-pressed:text-black">
          Alle
        </button>
        <div className={cn('relative flex-1 transition-opacity', at === null && 'opacity-60')}>
          {stops.map((s) => {
            const part = (s.at - from) / span
            return <span key={s.at} aria-hidden className="pointer-events-none absolute top-1/2 size-2 -translate-1/2 rounded-full bg-white" style={{ left: `calc(${part * 100}% + ${(0.5 - part) * KNOB}rem)` }} />
          })}
          <input type="range" aria-label="Zeit" aria-valuetext={near?.label ?? 'Alle Zeiten'} min={from} max={to} step="any" value={at ?? from} onPointerDown={(e) => at === null && onChange(e.currentTarget.valueAsNumber)} onChange={(e) => onChange(e.target.valueAsNumber)} className={cn(TRACK, 'relative block', at === null && '[&::-moz-range-thumb]:opacity-0 [&::-webkit-slider-thumb]:opacity-0')} />
        </div>
      </div>
    </div>
  )
}
