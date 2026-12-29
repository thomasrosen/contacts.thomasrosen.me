import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { Pause, Play, Timer as TimerIcon, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { docTitle } from '@/model/documents'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { endTimer, isOver, leftOf, moreTime, pauseTimer, useTimers, type Timer } from '@/model/timers'
import { stampText } from '@/model/writtenText'
import { useUi } from '@/state/ui'
import { showPhoto } from '../photo/open'
import { allowSound, ring, stopRinging } from './ring'
import { useWriting } from './writing'

/*
 * The timers that run, above the search, whatever is open. A tap leads back to where it was
 * started, the small button holds it. One that is over flashes, rings and stands big in the middle.
 */

/** Counts up while a timer runs, so that what shows it is drawn again. */
export function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [on])
  return now
}
/** What is left, "9:42". */
export const leftText = (t: Timer, now: number) => stampText(Math.ceil(Math.max(0, leftOf(t, now)) / 1000))

function goTo(t: Timer) {
  const ui = useUi.getState()
  ui.set({ docSpot: { media: t.media, place: t.place } })
  showPhoto(t.media, { list: ui.openPhoto === t.media ? ui.photoList : [t.media] })
}
const nameOf = (t: Timer) => {
  const m = mediaOf(t.media)
  return m ? docTitle(m) : ''
}

/** How much is left, as a ring. */
function Ring({ t, now, className }: { t: Timer; now: number; className?: string }) {
  const part = Math.min(1, Math.max(0, leftOf(t, now) / (t.seconds * 1000)))
  return (
    <svg viewBox="0 0 36 36" aria-hidden className={cn('-rotate-90', className)}>
      <circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" strokeWidth="3.5" className="opacity-20" />
      <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--color-orange-400)" strokeWidth="3.5" strokeLinecap="round" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - part} className={part ? undefined : 'opacity-0'} />
    </svg>
  )
}

function Running({ t, now }: { t: Timer; now: number }) {
  const paused = t.ends === undefined, small = 'size-9 [&_svg]:size-5'
  return (
    <GlassGroup role="group" aria-label={t.label} className="h-13 max-w-full min-w-0 shrink animate-in gap-1 pr-2 pl-2 duration-200 zoom-in-90">
      <button className="flex h-full min-w-0 items-center gap-2.5 text-left" title={tr('timers.go', { name: nameOf(t) })} onClick={() => goTo(t)}>
        <Ring t={t} now={now} className="size-9 shrink-0" />
        <span className="min-w-0 pr-1">
          <span className="block max-w-44 truncate text-xs leading-4 text-muted-foreground">{t.label}</span>
          <span role="timer" className={cn('block text-lg leading-5 font-semibold tabular-nums', paused && 'opacity-60')}>{leftText(t, now)}</span>
        </span>
      </button>
      <GlassButton flat className={small} title={paused ? tr('common.next') : tr('common.pause')} aria-label={paused ? tr('common.next') : tr('common.pause')} onClick={() => (allowSound(), pauseTimer(t.id))}>
        {paused ? <Play filled /> : <Pause filled />}
      </GlassButton>
      {paused && (
        <GlassButton flat className={small} title={tr('timers.end')} aria-label={tr('timers.end')} onClick={() => endTimer(t.id)}>
          <X />
        </GlassButton>
      )}
    </GlassGroup>
  )
}

/** Over: big, in the middle of everything. */
function Over({ list }: { list: Timer[] }) {
  const now = useNow(true), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ring()
    return stopRinging
  }, [])
  useEffect(() => box.current?.querySelector<HTMLElement>('[data-done]')?.focus(), [list.length])
  return createPortal(
    <div
      role="alertdialog"
      aria-modal
      aria-label={tr('timers.over')}
      className="fixed inset-0 z-100 flex animate-in flex-col items-center justify-center gap-4 overflow-y-auto bg-black/45 p-5 backdrop-blur-sm duration-200 fade-in-0"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        endTimer(list[0].id)
      }}
      ref={box}
    >
      <span aria-hidden className="timer-flash pointer-events-none fixed inset-0 bg-orange-400" />
      {list.map((t) => (
        <div key={t.id} className="relative flex w-full max-w-sm shrink-0 animate-in flex-col items-center rounded-[2.5rem] bg-popover p-6 text-center text-popover-foreground shadow-2xl duration-300 zoom-in-50">
          <button className="flex w-full flex-col items-center rounded-3xl" onClick={() => (endTimer(t.id), goTo(t))}>
            <span className="timer-shake flex size-24 items-center justify-center rounded-full bg-orange-500 text-white">
              <TimerIcon className="size-12" />
            </span>
            <span className="mt-5 line-clamp-3 text-3xl font-bold tracking-tight text-balance break-words">{t.label}</span>
            <span className="mt-1 max-w-full truncate text-base text-muted-foreground">{nameOf(t)}</span>
            <span role="timer" className="mt-3 text-2xl font-semibold text-orange-600 tabular-nums dark:text-orange-400">+{stampText(Math.max(0, -leftOf(t, now)) / 1000)}</span>
          </button>
          <div className="mt-6 grid w-full grid-cols-2 gap-2.5">
            <Button variant="secondary" className="h-13 rounded-full text-base" onClick={() => moreTime(t.id, 60)}>
              {tr('timers.more')}
            </Button>
            <Button data-done className="h-13 rounded-full text-base" onClick={() => endTimer(t.id)}>
              {tr('common.done')}
            </Button>
          </div>
        </div>
      ))}
    </div>,
    document.body,
  )
}

export function Timers() {
  const { compact, selection } = useApp()
  const list = useTimers((s) => s.list), page = useUi((u) => u.page), photo = useUi((u) => u.openPhoto), searching = useUi((u) => u.searching), writes = useWriting((w) => !!w.id)
  useMediaVersion()
  const running = list.filter((t) => t.ends !== undefined), now = useNow(running.length > 0)
  // on time also where nothing is drawn, because the app is in the background
  const [, wake] = useState(0), worker = useRef<Worker | null>(null)
  const next = Math.min(...running.filter((t) => !isOver(t)).map((t) => t.ends!))
  useEffect(() => {
    if (next === Infinity) return void worker.current?.postMessage(null)
    if (!worker.current) {
      worker.current = new Worker(new URL('./timer.worker.ts', import.meta.url), { type: 'module' })
      worker.current.onmessage = () => wake((n) => n + 1)
    }
    worker.current.postMessage(Math.max(0, next - Date.now()) + 20)
  }, [next])
  useEffect(() => () => worker.current?.terminate(), [])
  const any = running.length > 0
  useEffect(() => {
    if (!any) return
    // a phone that sleeps does not ring; the lock is gone whenever the app was in the background
    let lock: WakeLockSentinel | null | undefined, on = true
    const hold = async () => {
      if (document.visibilityState !== 'visible') return
      const got = await navigator.wakeLock?.request('screen').catch(() => null)
      if (on) lock = got
      else void got?.release()
    }
    void hold()
    document.addEventListener('visibilitychange', hold)
    // they went on while the app was closed: the first tap allows the sound again
    window.addEventListener('pointerdown', allowSound, { once: true })
    return () => {
      on = false
      void lock?.release()
      document.removeEventListener('visibilitychange', hold)
      window.removeEventListener('pointerdown', allowSound)
    }
  }, [any])
  const over = list.filter((t) => isOver(t, Math.max(now, Date.now()))), shown = list.filter((t) => !over.includes(t))
  const sheet = compact && selection.kind !== 'none'
  /** the search, or the bar of whoever writes, stands below them */
  const above = writes || (!photo && !(compact && page))
  return (
    <>
      {shown.length > 0 && !(searching && compact) && (
        <div
          className={cn('pointer-events-none absolute z-35 flex flex-wrap items-end justify-center gap-2 transition-[right,bottom] duration-200 [&>*]:pointer-events-auto', 'right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--edge-l))]')}
          style={{ bottom: `calc(${sheet ? 'var(--sheet-peek) + 0.75rem' : 'var(--edge-b)'} + ${above ? '3.5rem' : '0rem'})` }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {shown.map((t) => (
            <Running key={t.id} t={t} now={now} />
          ))}
        </div>
      )}
      {over.length > 0 && <Over list={over} />}
    </>
  )
}
