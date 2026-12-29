import type { ReactNode } from 'react'
import { GlassGroup } from '@/components/glass/GlassButton'
import { Pause, Play } from '@/components/icons'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { findTimer, pauseTimer, startTimer, useTimerWindow, type Spot, type Timer } from '@/model/timers'
import { allowSound } from './ring'

/** --color-timer, for the glass */
const ORANGE = '#ff9230'

/**
 * A timer as a round pill: the small button in front starts and holds it, the rest opens
 * its window (Timers.tsx). Between the words of a text as high as a line, bright orange on dark (`t` only once it
 * runs); `big` above the search, of glass as orange as the button in its window.
 */
export function TimerPill({ spot, t, big, children }: { spot: Spot; t?: Timer; big?: boolean; children: ReactNode }) {
  const runs = t?.ends !== undefined, does = t ? (runs ? tr('common.pause') : tr('timers.resume')) : tr('timers.start')
  const inside = (
    <>
      <button type="button" title={does} aria-label={does} className={cn('relative flex shrink-0 items-center justify-center rounded-full transition active:scale-90', big ? 'size-8.5 bg-white/25 [&_svg]:size-5' : 'size-[1.2em] bg-timer/30 before:absolute before:-inset-x-1 before:-inset-y-2 [&_svg]:size-[0.85em]')} onClick={() => toggleTimer(spot)}>
        {runs ? <Pause filled /> : <Play filled />}
      </button>
      <button type="button" className={cn('flex h-full min-w-0 items-center rounded-r-full', big ? 'gap-2.5 pr-4.5 pl-2.5' : 'self-baseline pr-[0.65em] pl-[0.35em]')} onClick={() => useTimerWindow.setState({ spot })}>
        {children}
      </button>
    </>
  )
  if (big) return <GlassGroup tint={ORANGE} role="group" aria-label={spot.label} className="h-(--ctl) max-w-full min-w-0 shrink pl-1.5 font-sans text-lg font-semibold whitespace-nowrap text-timer-light!">{inside}</GlassGroup>
  return (
    <span role="group" aria-label={spot.label} className="relative -my-px mx-0.5 inline-flex h-[1.6em] max-w-full items-center rounded-full bg-timer-deep pl-[0.2em] font-sans text-[0.92em] font-semibold whitespace-nowrap text-timer select-none">
      {inside}
    </span>
  )
}
/** Starts it, holds it, or lets it go on. */
export function toggleTimer(spot: Spot) {
  allowSound()
  const t = findTimer(spot)
  if (t) pauseTimer(t.id)
  else startTimer(spot)
}
