import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Pause, Play, Timer as TimerIcon, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { docTitle } from '@/model/documents'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { endTimer, findTimer, isOver, leftOf, moreTime, restartTimer, useTimers, useTimerWindow, type Spot, type Timer } from '@/model/timers'
import { stampText } from '@/model/writtenText'
import { useUi } from '@/state/ui'
import { RoundButton } from '../SheetDialog'
import { showPhoto } from '../photo/open'
import { allowSound, ring, stopRinging } from './ring'
import { TimerPill, toggleTimer } from './TimerPill'
import { useWriting } from './writing'
import { HelpButton } from '../Help'

/*
 * The timers that run, above the search, whatever is open: the same pills as in the text (TimerPill). A tap
 * opens the window of one. One that is over flashes, rings and stands big in the middle.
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

function goTo(t: Spot) {
  const ui = useUi.getState()
  ui.set({ docSpot: { media: t.media, place: t.place } })
  showPhoto(t.media, { list: ui.openPhoto === t.media ? ui.photoList : [t.media] })
}
const nameOf = (t: Spot) => {
  const m = mediaOf(t.media)
  return m ? docTitle(m) : ''
}

/** How much is left, as a ring. */
function Ring({ part, className }: { part: number; className?: string }) {
  return (
    <svg viewBox="0 0 36 36" aria-hidden className={cn('-rotate-90', className)}>
      <circle cx="18" cy="18" r="16.5" fill="none" stroke="currentColor" strokeWidth="2.5" className="opacity-10" />
      <circle cx="18" cy="18" r="16.5" fill="none" stroke="var(--color-timer)" strokeWidth="2.5" strokeLinecap="round" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - part} className={part ? undefined : 'opacity-0'} />
    </svg>
  )
}

/** What it is for and where it was started; a tap leads back there. */
const Names = ({ t, onGo }: { t: Spot; onGo: () => void }) => (
  <button className="mt-5 flex w-full flex-col items-center rounded-3xl" title={tr('timers.go', { name: nameOf(t) })} onClick={() => (onGo(), goTo(t))}>
    <span className="line-clamp-3 text-3xl font-bold tracking-tight text-balance wrap-anywhere">{t.label}</span>
    <span className="mt-1 max-w-full truncate text-base text-muted-foreground">{nameOf(t)}</span>
  </button>
)
const wide = 'h-13 rounded-full text-base'
const card = 'flex flex-col items-center rounded-[2.5rem] bg-popover p-6 text-center text-popover-foreground shadow-2xl'

/** One timer in the middle: start it, hold it, stop it, give it more time. Also before it runs. */
function TimerWindow({ spot, now }: { spot: Spot; now: number }) {
  const t = useTimers((s) => findTimer(spot, s.list)), left = t ? leftOf(t, now) : spot.seconds * 1000, runs = t?.ends !== undefined
  const close = () => useTimerWindow.setState({ spot: undefined }), first = useRef<HTMLButtonElement>(null)
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent initialFocus={first} showCloseButton={false} className={cn(card, 'gap-0 text-base')}>
        <DialogTitle className="sr-only">{tr('timers.timer')}</DialogTitle>
        <span className="absolute top-3 left-3">
          <RoundButton title={tr('common.close')} onClick={close}>
            <X />
          </RoundButton>
        </span>
        <HelpButton id="timers" size="lg" className="absolute top-3 right-3" />
        <span className="relative mt-3 flex size-48 items-center justify-center">
          <Ring part={Math.min(1, Math.max(0, left / (t ?? spot).seconds / 1000))} className="absolute inset-0 size-full" />
          <span role="timer" className={cn('text-4xl font-semibold tabular-nums', t && !runs && 'opacity-50')}>{t ? leftText(t, now) : stampText(spot.seconds)}</span>
        </span>
        <Names t={spot} onGo={close} />
        <div className="mt-6 grid w-full grid-cols-2 gap-2.5">
          <Button ref={first} className={cn(wide, 'col-span-2 bg-timer text-lg font-semibold text-timer-light hover:bg-timer/90 [&_svg]:size-5')} onClick={() => toggleTimer(spot)}>
            {runs ? <Pause filled /> : <Play filled />}
            {t ? (runs ? tr('common.pause') : tr('timers.resume')) : tr('timers.begin')}
          </Button>
          <Button variant="secondary" className={cn(wide, !t && 'col-span-2')} onClick={() => (t ? moreTime(t.id, 60) : useTimerWindow.setState({ spot: { ...spot, seconds: spot.seconds + 60 } }))}>
            {tr('timers.more')}
          </Button>
          {t && (
            <Button variant="secondary" className={wide} onClick={() => endTimer(t.id)}>
              {tr('timers.stop')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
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
      <span aria-hidden className="timer-flash pointer-events-none fixed inset-0 bg-timer" />
      {list.map((t) => (
        <div key={t.id} className={cn(card, 'relative w-full max-w-sm shrink-0 animate-in duration-300 zoom-in-50')}>
          <span className="timer-shake flex size-24 items-center justify-center rounded-full bg-timer text-timer-light">
            <TimerIcon className="size-12" />
          </span>
          <Names t={t} onGo={() => endTimer(t.id)} />
          <span role="timer" className="mt-3 text-2xl font-semibold text-orange-600 tabular-nums dark:text-timer">+{stampText(Math.max(0, -leftOf(t, now)) / 1000)}</span>
          <div className="mt-6 grid w-full grid-cols-2 gap-2.5">
            <Button data-done className={cn(wide, 'col-span-2 bg-timer text-lg font-semibold text-timer-light hover:bg-timer/90 [&_svg]:size-5')} onClick={() => endTimer(t.id)}>
              {tr('common.done')}
            </Button>
            <Button variant="secondary" className={wide} onClick={() => moreTime(t.id, 60)}>
              {tr('timers.more')}
            </Button>
            <Button variant="secondary" className={wide} onClick={() => restartTimer(t.id)}>
              {tr('timers.again')}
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
  const list = useTimers((s) => s.list), searching = useUi((u) => u.searching), writes = useWriting((w) => !!w.id), spot = useTimerWindow((w) => w.spot)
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
  /** the bar of whoever writes stands below them, above the search */
  const above = writes && !sheet
  return (
    <>
      {shown.length > 0 && !(searching && compact) && (
        <div
          className={cn('pointer-events-none absolute z-35 flex flex-wrap items-end justify-center gap-2 transition-[right,bottom] duration-200 [&>*]:pointer-events-auto', 'right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--edge-l))]')}
          style={{ bottom: `calc(${sheet ? 'var(--sheet-peek) + 0.75rem' : 'var(--edge-b) + 3.5rem'} + ${above ? '3.5rem' : '0rem'})` }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {shown.map((t) => (
            <TimerPill key={t.id} spot={t} t={t} big>
              <span className="max-w-44 min-w-0 truncate text-base font-semibold">{t.label}</span>
              <span role="timer" className="tabular-nums">{leftText(t, now)}</span>
            </TimerPill>
          ))}
        </div>
      )}
      {over.length > 0 ? <Over list={over} /> : spot && <TimerWindow spot={spot} now={now} />}
    </>
  )
}
