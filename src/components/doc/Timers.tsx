import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Pause, Play, RotateCcw, X } from '@/components/icons'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { docTitle } from '@/model/documents'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { endTimer, findTimer, isOver, leftOf, moreTime, restartTimer, useTimers, useTimerWindow, type Spot, type Timer } from '@/model/timers'
import { stampText } from '@/model/writtenText'
import { useUi } from '@/state/ui'
import { showPhoto } from '../photo/open'
import { allowSound, ring, stopRinging } from './ring'
import { spanText } from './format'
import { useGuideCard } from './guidePages'
import { TimerPill, toggleTimer } from './TimerPill'
import { useWriting } from './writing'
import { HelpButton } from '../Help'

/*
 * The timers that run, above the search, whatever is open: the same pills as in the text (TimerPill). A tap
 * opens one large and black, like on a clock. One that is over flashes, rings and is orange.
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

/** How much is left: sixty marks around it, like the minutes of a clock, that go out one after the other. */
function Marks({ part, className }: { part: number; className?: string }) {
  return (
    <svg viewBox="-50 -50 100 100" aria-hidden className={className}>
      {Array.from({ length: 60 }, (_, i) => (
        <line key={i} y1="-48.5" y2="-41.5" strokeWidth="1.9" strokeLinecap="round" stroke="currentColor" transform={`rotate(${i * 6})`} className="transition-opacity duration-300" opacity={i < Math.ceil(part * 60) ? 1 : 0.28} />
      ))}
    </svg>
  )
}

/**
 * One timer as large as there is room, always black, or orange once it is over: what it is for, the time, how long it was set to,
 * around it how much is left, and a button in each corner (`children`). What it is for leads back to where it was started.
 */
function Face({ t, part, over, big, small, onGo, children }: { t: Spot; part: number; over?: boolean; big: string; small: string; onGo: () => void; children: ReactNode }) {
  return (
    <div className={cn('@container/timer relative mx-auto aspect-square w-full max-w-120', over ? 'text-timer-glow' : 'text-timer')}>
      <Marks part={part} className="absolute inset-[9%]" />
      <div className="absolute inset-[21%] flex flex-col items-center justify-center text-center">
        <button className="max-w-full rounded-xl px-2 text-[4.6cqw] leading-tight font-medium text-white" title={tr('timers.go', { name: nameOf(t) })} onClick={() => (onGo(), goTo(t))}>
          <span className="line-clamp-2 wrap-anywhere">{t.label}</span>
        </button>
        <span role="timer" className={cn('leading-[1.15] font-semibold tracking-tight whitespace-nowrap text-white tabular-nums', big.length > 6 ? 'text-[13cqw]' : 'text-[17cqw]')}>{big}</span>
        <span className="text-[4.2cqw] leading-tight font-medium uppercase tabular-nums">{small}</span>
      </div>
      {children}
    </div>
  )
}
/** The buttons in its corners; the lower ones are what one mostly wants. */
const corner = 'absolute flex items-center justify-center rounded-full transition active:scale-90'
const low = cn(corner, 'bottom-[4%] size-[17%] [&_svg]:size-[46%]'), high = cn(corner, 'top-[4%] size-[13%] [&_svg]:size-[50%]')
const grey = 'bg-white/18 text-white hover:bg-white/26', orange = 'bg-timer text-black/75 hover:bg-timer/90'
const Corner = ({ title, className, ...props }: ComponentProps<'button'> & { title: string }) => <button type="button" title={title} aria-label={title} className={className} {...props} />
const More = ({ className, onClick }: { className: string; onClick: () => void }) => (
  <Corner title={tr('timers.more')} className={cn(high, 'right-[4%] text-[5cqw] font-semibold', className)} onClick={onClick}>
    +1
  </Corner>
)
/** The box around it: the whole screen of a phone, else a square with round corners. */
const box = 'flex flex-col justify-center sm:rounded-[3.5rem] sm:p-3'

/** One timer: start it, hold it, stop it, give it more time. Also before it runs. */
function TimerWindow({ spot, now }: { spot: Spot; now: number }) {
  const t = useTimers((s) => findTimer(spot, s.list)), left = t ? leftOf(t, now) : spot.seconds * 1000, runs = t?.ends !== undefined
  const close = () => useTimerWindow.setState({ spot: undefined }), first = useRef<HTMLButtonElement>(null), does = t ? (runs ? tr('common.pause') : tr('timers.resume')) : tr('timers.begin')
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent full initialFocus={first} showCloseButton={false} className={cn(box, 'bg-black text-white ring-0 max-sm:justify-center sm:max-w-md dark:ring-1 dark:ring-white/15')}>
        <DialogTitle className="sr-only">{tr('timers.timer')}</DialogTitle>
        <Face t={spot} part={Math.min(1, Math.max(0, left / (t ?? spot).seconds / 1000))} big={t ? leftText(t, now) : stampText(spot.seconds)} small={spanText(t?.seconds ?? spot.seconds)} onGo={close}>
          {t ? (
            <Corner title={tr('common.close')} className={cn(high, grey, 'left-[4%]')} onClick={close}>
              <ChevronDown />
            </Corner>
          ) : (
            <HelpButton id="timers" size="lg" className="absolute top-[4%] left-[4%] size-[13%] bg-white/18 text-white" />
          )}
          <More className={grey} onClick={() => (t ? moreTime(t.id, 60) : useTimerWindow.setState({ spot: { ...spot, seconds: spot.seconds + 60 } }))} />
          <Corner title={t ? tr('timers.stop') : tr('common.cancel')} className={cn(low, grey, 'left-[4%]')} onClick={() => (t ? endTimer(t.id) : close())}>
            <X />
          </Corner>
          <Corner ref={first} title={does} className={cn(low, orange, 'right-[4%]')} onClick={() => toggleTimer(spot)}>
            {runs ? <Pause filled /> : <Play filled />}
          </Corner>
        </Face>
      </DialogContent>
    </Dialog>
  )
}

/** Over: orange, over everything. Of several one after the other. */
function Over({ list }: { list: Timer[] }) {
  const now = useNow(true), done = useRef<HTMLButtonElement>(null), t = list[0]
  useEffect(() => {
    ring()
    return stopRinging
  }, [])
  useEffect(() => done.current?.focus(), [t.id])
  return createPortal(
    <div
      role="alertdialog"
      aria-modal
      aria-label={tr('timers.over')}
      className="fixed inset-0 z-100 flex animate-in items-center justify-center bg-black/45 backdrop-blur-sm duration-200 fade-in-0 max-sm:bg-timer-over"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        endTimer(t.id)
      }}
    >
      <span aria-hidden className="timer-flash pointer-events-none fixed inset-0 bg-timer" />
      <div key={t.id} className={cn(box, 'relative w-full animate-in bg-timer-over p-4 text-white duration-300 zoom-in-90 sm:max-w-md sm:shadow-2xl')}>
        <Face t={t} over part={1} big={tr('common.done')} small={`${spanText(t.seconds)} · +${stampText(Math.max(0, -leftOf(t, now)) / 1000)}`} onGo={() => endTimer(t.id)}>
          <More className="bg-timer-glow/35 text-white hover:bg-timer-glow/50" onClick={() => moreTime(t.id, 60)} />
          <Corner ref={done} title={tr('common.done')} className={cn(low, 'left-[4%] bg-timer-glow text-black/60')} onClick={() => endTimer(t.id)}>
            <X />
          </Corner>
          <Corner title={tr('timers.again')} className={cn(low, 'right-[4%] bg-timer-glow text-black/60')} onClick={() => restartTimer(t.id)}>
            <RotateCcw />
          </Corner>
        </Face>
      </div>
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
  const above = writes && !sheet, cards = useGuideCard((g) => !!g.media) && !sheet
  return (
    <>
      {shown.length > 0 && !(searching && compact) && (
        <div
          className={cn('pointer-events-none absolute z-35 flex flex-wrap items-end justify-center gap-2 transition-[right,bottom] duration-200 [&>*]:pointer-events-auto', 'right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--edge-l))]')}
          style={{ bottom: `calc(${sheet ? 'var(--sheet-peek) + 0.75rem' : 'var(--edge-b) + 3.5rem'} + ${above ? '3.5rem' : /* the buttons that lead through a recipe */ cards ? '3.75rem' : '0rem'})` }}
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
