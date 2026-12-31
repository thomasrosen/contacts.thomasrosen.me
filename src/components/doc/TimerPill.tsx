import type { ReactNode } from 'react'
import { GlassGroup } from '@/components/glass/GlassButton'
import { Pause, Play, Timer as TimerIcon } from '@/components/icons'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { findTimer, pauseTimer, startTimer, useTimerWindow, type Spot, type Timer } from '@/model/timers'
import { allowSound } from './ring'

/** --color-timer, for the glass */
const ORANGE = '#ff9230'

/**
 * A timer as a round pill: the small button in front starts and holds it, the rest opens
 * its window (Timers.tsx). Between the words of a text as high as a line, orange on a breath of orange (`t` only once it
 * runs), light or dark like the text; `big` above the search, of orange glass.
 */
export function TimerPill({ spot, t, big, children }: { spot: Spot; t?: Timer; big?: boolean; children: ReactNode }) {
  const runs = t?.ends !== undefined, does = t ? (runs ? tr('common.pause') : tr('timers.resume')) : tr('timers.start')
  const inside = (
    <>
      <button type="button" title={does} aria-label={does} className={cn('relative flex shrink-0 items-center justify-center rounded-full transition active:scale-90', big ? 'size-8.5 bg-white/25 [&_svg]:size-5' : 'size-[1.15em] before:absolute before:-inset-x-1.5 before:-inset-y-1 [&_svg]:size-full')} onClick={() => toggleTimer(spot)}>
        {runs ? <Pause filled /> : t || big ? <Play filled /> : <TimerIcon />}
      </button>
      <button type="button" className={cn('flex h-full min-w-0 items-center rounded-r-full', big ? 'gap-2.5 pr-4.5 pl-2.5' : 'self-baseline pr-[0.4em] pl-[0.22em]')} onClick={() => useTimerWindow.setState({ spot })}>
        {children}
      </button>
    </>
  )
  if (big) return <GlassGroup tint={ORANGE} role="group" aria-label={spot.label} className="h-(--ctl) max-w-full min-w-0 shrink pl-1.5 text-lg font-semibold whitespace-nowrap text-timer-light!">{inside}</GlassGroup>
  return (
    <span role="group" aria-label={spot.label} className="relative -my-px inline-flex h-[1.32em] max-w-full items-center rounded-[0.42em] bg-timer/15 pl-[0.25em] font-semibold whitespace-nowrap text-timer-ink select-none dark:bg-timer/20">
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
