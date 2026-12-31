import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { GlassButton } from '@/components/glass/GlassButton'
import { Check, ChevronDown, ChevronLeft, Pause, Play, Plus, RotateCcw, X } from '@/components/icons'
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

/** As narrow as where a large dialog fills the screen (max-sm). */
const narrow = window.matchMedia('(width < 40rem)')
const onNarrow = (done: () => void) => (narrow.addEventListener('change', done), () => narrow.removeEventListener('change', done))
const usePhone = () => useSyncExternalStore(onNarrow, () => narrow.matches)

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

/** Which step of the text it belongs to, "Schritt 2"; not where that is its name already. */
const stepOf = (t: Spot) => {
  const n = /^step (\d+)$/.exec(t.place)?.[1], no = n && tr('guide.step', { step: n })
  return no && no !== t.label ? no : undefined
}

/** What one can do with it. `main`: what one mostly wants. */
type Deed = { title: string; short?: string; icon: ReactNode; main?: boolean; ref?: Ref<HTMLButtonElement>; onClick: () => void }

/**
 * One timer as large as there is room, always black, or orange once it is over: the step it is for, the time, how long it was
 * set to, and around it how much is left. The step leads back to where it was started. On a phone it fills the
 * screen: the way back at the top (`onBack`), below the dial every button on a line of its own. Else it is a square with a button in each corner.
 */
function Face({ t, part, over, big, small, deeds, onGo, onBack, children }: { t: Spot; part: number; over?: boolean; big: string; small: string; deeds: Deed[]; onGo: () => void; onBack?: () => void; /** in the upper left corner of the square, on a phone at the top right */ children?: ReactNode }) {
  const phone = usePhone(), step = stepOf(t)
  const look = (d: Deed) => (over ? (d.main ? 'bg-timer-glow text-black/75' : 'bg-timer-glow/35 text-white hover:bg-timer-glow/50') : d.main ? 'bg-timer text-black/75 hover:bg-timer/90' : 'bg-white/18 text-white hover:bg-white/26')
  const dial = (
    <div className={cn('@container/timer relative aspect-square', phone ? 'w-[min(100%,24rem,max(10rem,100svh-24rem-var(--safe-t)-var(--safe-b)))]' : 'mx-auto w-full max-w-120', over ? 'text-timer-glow' : 'text-timer')}>
      <Marks part={part} className={cn('absolute', phone ? 'inset-0' : 'inset-[9%]')} />
      <div className={cn('absolute flex flex-col items-center justify-center text-center', phone ? 'inset-[14%]' : 'inset-[21%]')}>
        <button className="grid max-w-full rounded-xl px-2 text-[4.6cqw] leading-tight font-medium text-white" title={tr('timers.go', { name: nameOf(t) })} onClick={() => (onGo(), goTo(t))}>
          {step && <span className="text-[4.2cqw] text-white/65">{step} </span>}
          <span className="line-clamp-2 wrap-anywhere">{t.label}</span>
        </button>
        <span role="timer" className={cn('leading-[1.15] font-semibold tracking-tight whitespace-nowrap text-white tabular-nums', big.length > 6 ? 'text-[13cqw]' : 'text-[17cqw]')}>{big}</span>
        <span className="text-[4.2cqw] leading-tight font-medium uppercase tabular-nums">{small}</span>
      </div>
      {!phone && children}
      {!phone && deeds.map((d, i) => (
        <button key={i} ref={d.ref} type="button" title={d.title} aria-label={d.title} className={cn('absolute flex items-center justify-center rounded-full transition active:scale-90', CORNERS[i], look(d))} onClick={d.onClick}>
          {d.short ?? d.icon}
        </button>
      ))}
    </div>
  )
  if (!phone) return dial
  return (
    <div className="flex flex-1 flex-col px-6 pt-[calc(var(--safe-t)+0.5rem)] pb-[calc(var(--bar-room)+1rem)]">
      <div className="-mx-3 flex h-11 items-center justify-between">
        {onBack && (
          <GlassButton className="h-11 gap-0.5 pr-4 pl-2 text-base font-medium" onClick={onBack}>
            <ChevronLeft className="size-6" />
            {tr('common.back')}
          </GlassButton>
        )}
        {children}
      </div>
      <div className="flex flex-1 items-center justify-center py-6">{dial}</div>
      {/* as high as three of them, so that the dial does not move when it starts */}
      <div className="grid min-h-44 content-start gap-2.5">
        {deeds.map((d, i) => (
          <button key={i} ref={d.ref} type="button" className={cn('flex h-13 items-center justify-center gap-2.5 rounded-full text-lg font-semibold transition active:scale-97 [&_svg]:size-6', look(d))} onClick={d.onClick}>
            {d.icon}
            {d.title}
          </button>
        ))}
      </div>
    </div>
  )
}
/** Where the buttons of the square stand, in the order of the list on the phone; the lower ones are what one mostly wants. */
const CORNERS = ['right-[4%] bottom-[4%] size-[17%] [&_svg]:size-[46%]', 'bottom-[4%] left-[4%] size-[17%] [&_svg]:size-[46%]', 'top-[4%] right-[4%] size-[13%] text-[5cqw] font-semibold']
/** The box around it: the whole screen of a phone, else a square with round corners. */
const box = 'flex flex-col sm:justify-center sm:rounded-[3.5rem] sm:p-3'

/** One timer: start it, hold it, stop it, give it more time. Also before it runs. */
function TimerWindow({ spot, now }: { spot: Spot; now: number }) {
  const t = useTimers((s) => findTimer(spot, s.list)), left = t ? leftOf(t, now) : spot.seconds * 1000, runs = t?.ends !== undefined, phone = usePhone()
  const close = () => useTimerWindow.setState({ spot: undefined }), first = useRef<HTMLButtonElement>(null)
  const deeds: Deed[] = [{ title: t ? (runs ? tr('common.pause') : tr('timers.resume')) : tr('timers.begin'), icon: runs ? <Pause filled /> : <Play filled />, main: true, ref: first, onClick: () => toggleTimer(spot) }]
  // before it runs there is nothing to stop; the square is left by its X then
  if (t) deeds.push({ title: tr('timers.stop'), icon: <X />, onClick: () => endTimer(t.id) })
  else if (!phone) deeds.push({ title: tr('common.cancel'), icon: <X />, onClick: close })
  deeds.push({ title: tr('timers.more'), short: '+1', icon: <Plus />, onClick: () => (t ? moreTime(t.id, 60) : useTimerWindow.setState({ spot: { ...spot, seconds: spot.seconds + 60 } })) })
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent full initialFocus={first} showCloseButton={false} className={cn(box, 'bg-black text-white ring-0 max-sm:p-0! max-sm:overflow-y-auto sm:max-w-md dark:ring-1 dark:ring-white/15')}>
        <DialogTitle className="sr-only">{tr('timers.timer')}</DialogTitle>
        <Face t={spot} part={Math.min(1, Math.max(0, left / (t ?? spot).seconds / 1000))} big={t ? leftText(t, now) : stampText(spot.seconds)} small={spanText(t?.seconds ?? spot.seconds)} deeds={deeds} onGo={close} onBack={close}>
          {phone || !t ? (
            <HelpButton id="timers" size="lg" className={cn('bg-white/18 text-white', !phone && 'absolute top-[4%] left-[4%] size-[13%]')} />
          ) : (
            <button type="button" title={tr('common.close')} aria-label={tr('common.close')} className="absolute top-[4%] left-[4%] flex size-[13%] items-center justify-center rounded-full bg-white/18 text-white transition hover:bg-white/26 active:scale-90 [&_svg]:size-[50%]" onClick={close}>
              <ChevronDown />
            </button>
          )}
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
      <div key={t.id} className={cn(box, 'relative w-full animate-in text-white duration-300 zoom-in-90 max-sm:h-full max-sm:overflow-y-auto sm:max-w-md sm:bg-timer-over sm:shadow-2xl')}>
        <Face
          t={t}
          over
          part={1}
          big={tr('common.done')}
          small={`${spanText(t.seconds)} · +${stampText(Math.max(0, -leftOf(t, now)) / 1000)}`}
          deeds={[
            { title: tr('common.done'), icon: <Check />, main: true, ref: done, onClick: () => endTimer(t.id) },
            { title: tr('timers.again'), icon: <RotateCcw />, onClick: () => restartTimer(t.id) },
            { title: tr('timers.more'), short: '+1', icon: <Plus />, onClick: () => moreTime(t.id, 60) },
          ]}
          onGo={() => endTimer(t.id)}
        />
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
          style={{ bottom: `calc(${sheet ? 'var(--sheet-peek) + 0.75rem' : 'var(--edge-b) + 3.5rem'} + ${above ? '3.5rem' : /* the buttons that lead through a recipe */ cards ? 'var(--ctl) + 0.5rem' : '0rem'})` }}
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
