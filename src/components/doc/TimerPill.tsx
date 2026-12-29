import type { ReactNode } from 'react'
import { squeeze } from '@/components/glass/rubber'
import { Pause, Play } from '@/components/icons'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { findTimer, pauseTimer, startTimer, useTimerWindow, type Spot, type Timer } from '@/model/timers'
import { allowSound } from './ring'

/**
 * A timer as a round, orange pill: the small button in front starts and holds it, the rest opens its window
 * (Timers.tsx). Between the words of a text as high as a line (`t` only once it runs), `big` above the search.
 */
export function TimerPill({ spot, t, big, children }: { spot: Spot; t?: Timer; big?: boolean; children: ReactNode }) {
  const runs = t?.ends !== undefined, does = t ? (runs ? tr('common.pause') : tr('timers.resume')) : tr('timers.start')
  return (
    <span
      role="group"
      aria-label={spot.label}
      onPointerDown={big ? squeeze : undefined}
      className={cn(
        'inline-flex max-w-full items-center rounded-full bg-orange-500 font-sans font-semibold whitespace-nowrap text-black select-none',
        big ? 'h-(--ctl) min-w-0 shrink animate-in touch-none pl-1.5 text-lg shadow-lg duration-200 zoom-in-90' : 'relative -my-px mx-0.5 h-[1.6em] pl-[0.2em] text-[0.92em]',
      )}
    >
      <button type="button" title={does} aria-label={does} className={cn('relative flex shrink-0 items-center justify-center rounded-full bg-black text-orange-400 transition active:scale-90', big ? 'size-8.5 [&_svg]:size-5' : 'size-[1.2em] before:absolute before:-inset-x-1 before:-inset-y-2 [&_svg]:size-[0.85em]')} onClick={() => toggleTimer(spot)}>
        {runs ? <Pause filled /> : <Play filled />}
      </button>
      <button type="button" className={cn('flex h-full min-w-0 items-center rounded-r-full', big ? 'gap-2.5 pr-4.5 pl-2.5' : 'self-baseline pr-[0.65em] pl-[0.35em]')} onClick={() => useTimerWindow.setState({ spot })}>
        {children}
      </button>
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
