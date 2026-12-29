import { locale, tr } from '@/i18n'
import { AddComment, Pause, Play, RotateCcw, RotateCw } from '@/components/icons'
import { useEffect, useImperativeHandle, useRef, useState, type PointerEvent, type Ref } from 'react'
import { useApp } from '@/context'
import { useCanvas } from '@/hooks/useCanvas'
import { cn } from '@/lib/utils'
import type { Media } from '@/model/media'
import { patchMedia } from '@/model/mediaStore'
import { mediaFile } from '@/model/mediaPictures'
import { barsOf, WAVE_MOST } from '@/model/wave'
import { useUi } from '@/state/ui'
import { CommentFace, CommentPin } from '../comments/Comments'
import { together, useComments } from '../comments/spots'
import { newComment, showComments } from '../comments/commenting'
import { roundButton } from '../MainViewSwitch'
import { timeText } from './format'
import { useVoices } from './heard'
import { SoundMarks, VoiceLanes } from './Voices'

/*
 * Plays a recording like the Voice Memos of Apple, and looks like the picture of one among the files:
 * a red wave on dark tape runs through below a white line in the middle. Below it all of it at once,
 * with the comments at their time. Below both a bar for everybody who speaks (Voices.tsx). Both are pulled to go somewhere else.
 */

const RATES = [1, 1.25, 1.5, 2]
/** bars for each second, and how far apart they are in px */
const PER_SECOND = 10, STEP = 6
const RED = '#ff453a', DIM = 'rgb(255 255 255 / 0.28)'
/** how long a comment is shown while its time goes by */
const SHOWN = 5

const bar = (c: CanvasRenderingContext2D, x: number, h: number, high: number, wide: number) => {
  c.beginPath()
  c.roundRect(x - wide / 2, (h - high) / 2, wide, high, wide / 2)
  c.fill()
}

export type Player = { play: (seconds: number) => void; seek: (seconds: number) => void; now: () => number }

export function WavePlayer({ m, ref, onTime, small }: { m: Media; ref?: Ref<Player>; onTime?: (seconds: number) => void; /** only as high as it must be: above a transcript */ small?: boolean }) {
  const { user } = useApp()
  const audio = useRef<HTMLAudioElement>(null)
  const [src, setSrc] = useState(''), [failed, setFailed] = useState(false)
  const [now, setNow] = useState(0), [on, setOn] = useState(false), [rate, setRate] = useState(1)
  const [long, setLong] = useState(m.props.seconds ?? 0)
  const [fine, setFine] = useState<number[] | null>(null)
  const spot = useUi((u) => (u.docSpot?.media === m.id ? u.docSpot : null))
  const { voices, sounds } = useVoices(m)
  const comments = useComments(m.id), timed = comments.filter((c) => c.at.start !== undefined)
  useEffect(() => {
    let url = '', alive = true
    void mediaFile(m).then(
      async (f) => {
        if (!alive) return
        setSrc((url = URL.createObjectURL(f)))
        if (f.size > WAVE_MOST) return
        // finer than what is kept with the file: made here each time
        const sound = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await f.arrayBuffer()).catch(() => null)
        if (alive && sound) setFine(barsOf(sound.getChannelData(0), Math.max(1, Math.ceil(sound.duration * PER_SECOND))))
      },
      () => alive && setFailed(true),
    )
    return () => {
      alive = false
      URL.revokeObjectURL(url)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, m.ready])
  const go = (s: number) => {
    const to = Math.max(0, long ? Math.min(s, long) : s)
    if (audio.current) audio.current.currentTime = to
    setNow(to)
    onTime?.(to)
  }
  const play = (s: number) => {
    go(s)
    void audio.current?.play()
  }
  useImperativeHandle(ref, () => ({ play, seek: go, now: () => audio.current?.currentTime ?? 0 }))
  const start = spot?.start, came = useRef<unknown>(null)
  useEffect(() => {
    if (start === undefined || came.current === spot || !src) return
    came.current = spot
    // eslint-disable-next-line react/set-state-in-effect
    go(start)
  })
  // smoother than the player says it by itself
  useEffect(() => {
    if (!on) return
    let id = requestAnimationFrame(function step() {
      const t = audio.current?.currentTime ?? 0
      setNow(t)
      onTime?.(t)
      id = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on])

  const kept = m.props.wave ?? [], count = Math.max(1, Math.ceil(long * PER_SECOND))
  const loud = (i: number) => (fine ? (fine[i] ?? 0) : (kept[Math.floor((i / count) * kept.length)] ?? 0))
  const tape = useCanvas((c, w, h) => {
    const mid = w / 2, at = now * PER_SECOND, reach = Math.ceil(mid / STEP) + 1, wide = STEP * PER_SECOND
    // who speaks, below the wave: as many lines as speak in this recording, but never more than a third of it
    const lane = Math.min(5, (h * 0.3) / Math.max(1, voices.length) - 2)
    voices.forEach((v, row) => {
      c.fillStyle = v.color
      for (const s of v.spans) {
        const x = mid + (s.from - now) * wide, to = mid + (s.to - now) * wide
        if (to < 0) continue
        if (x > w) break
        c.beginPath()
        c.roundRect(x, h - 6 - (voices.length - row) * (lane + 2), Math.max(2, to - x), lane, lane / 2)
        c.fill()
      }
    })
    if (voices.length) h -= voices.length * (lane + 2) + 4
    for (let i = Math.max(0, Math.floor(at - reach)); i < Math.min(count, at + reach); i++) {
      c.fillStyle = i <= at ? RED : 'rgb(255 69 58 / 0.55)'
      bar(c, mid + (i - at) * STEP, h, Math.max(3, (loud(i) / 100) * h * 0.78), 3)
    }
  })
  const all = useCanvas((c, w, h) => {
    const n = Math.max(1, Math.floor(w / 4)), each = count / n
    for (let i = 0; i < n; i++) {
      let v = 0
      for (let k = Math.floor(i * each); k < Math.max(Math.floor(i * each) + 1, (i + 1) * each); k++) v = Math.max(v, loud(k))
      c.fillStyle = (i / n) * long <= now ? RED : DIM
      bar(c, (i + 0.5) * (w / n), h, Math.max(2, (v / 100) * h * 0.8), 2)
    }
  })

  // the tape is pulled along, in the small one the finger says where
  const pull = useRef<{ x: number; at: number; was: boolean } | null>(null)
  const grab = (e: PointerEvent<HTMLElement>, small: boolean) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    pull.current = { x: e.clientX, at: now, was: on }
    audio.current?.pause()
    if (small) move(e, small)
  }
  const move = (e: PointerEvent<HTMLElement>, small: boolean) => {
    const p = pull.current, box = e.currentTarget.getBoundingClientRect()
    if (p) go(small ? ((e.clientX - box.left) / box.width) * long : p.at - (e.clientX - p.x) / (STEP * PER_SECOND))
  }
  const drop = () => {
    if (pull.current?.was) void audio.current?.play()
    pull.current = null
  }
  const pulled = (small: boolean) => ({ onPointerDown: (e: PointerEvent<HTMLElement>) => grab(e, small), onPointerMove: (e: PointerEvent<HTMLElement>) => move(e, small), onPointerUp: drop, onPointerCancel: drop })

  const said = on ? timed.filter((c) => now >= c.at.start! && now < c.at.start! + SHOWN) : [], button = 'text-white hover:bg-white/12'
  const add = (e: React.MouseEvent) => {
    audio.current?.pause()
    newComment({ on: m.id, start: Math.round((audio.current?.currentTime ?? now) * 10) / 10 }, e.currentTarget.getBoundingClientRect())
  }
  if (failed) return <p className="rounded-3xl bg-background py-10 text-center text-muted-foreground shadow-xs">{tr('audio.not-playable')}</p>
  return (
    <div data-player className="@container overflow-hidden rounded-3xl bg-neutral-900 text-white shadow-md ring-1 ring-white/10 ring-inset">
      <audio
        ref={audio}
        src={src || undefined}
        onTimeUpdate={(e) => !pull.current && setNow(e.currentTarget.currentTime)}
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onError={() => src && setFailed(true)}
        onLoadedMetadata={(e) => {
          const { duration } = e.currentTarget
          // recordings of some browsers do not say how long they are
          if (!Number.isFinite(duration)) return
          setLong(duration)
          if (!m.props.seconds) patchMedia(m.id, { by: user, props: { seconds: Math.round(duration * 10) / 10 } })
        }}
      />
      <div
        role="slider"
        tabIndex={0}
        aria-label={tr('audio.position')}
        aria-valuemin={0}
        aria-valuemax={Math.round(long)}
        aria-valuenow={Math.round(now)}
        aria-valuetext={timeText(now)}
        className={cn('relative cursor-grab touch-pan-y outline-none select-none focus-visible:ring-2 focus-visible:ring-white/50 focus-visible:ring-inset active:cursor-grabbing', small ? 'h-20' : 'h-36')}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -5, ArrowRight: 5 }[e.key]
          if (step) (e.preventDefault(), go(now + step))
          else if (e.key === ' ') (e.preventDefault(), on ? audio.current?.pause() : void audio.current?.play())
        }}
        {...pulled(false)}
      >
        <canvas ref={tape} className="size-full" />
        <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-white" />
        <button className="absolute top-2 left-1/2 flex size-8 -translate-x-1/2 items-center justify-center rounded-full bg-comment text-black shadow-md transition-transform hover:scale-110" title={tr('comments.add-here')} aria-label={tr('comments.add-here')} onPointerDown={(e) => e.stopPropagation()} onClick={add}>
          <AddComment className="size-4.5" />
        </button>
        {said.length > 0 && (
          <button className="absolute bottom-2 left-1/2 ml-3 flex max-w-[45%] animate-in items-center gap-2 rounded-full bg-black/70 py-1 pr-3 pl-1 text-left text-xs fade-in-0" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => showComments(said.map((c) => c.m.id), e.currentTarget.getBoundingClientRect())}>
            <CommentFace by={said.at(-1)!.m.createdBy} size={22} />
            <span className="truncate">{said.at(-1)!.text}</span>
          </button>
        )}
      </div>
      <div className="px-4 pb-4">
        <div className={cn('relative cursor-pointer touch-none', timed.length ? 'pt-7' : 'pt-2')}>
          <div className="relative" {...pulled(true)}>
            <canvas ref={all} aria-hidden className="block h-9 w-full" />
            <VoiceLanes voices={voices} long={long} className="mt-1" />
            <span className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-white" style={{ left: `${long ? (now / long) * 100 : 0}%` }} />
          </div>
          <SoundMarks sounds={sounds} long={long} onGo={go} />
          {long > 0 && together(timed, (a, b) => Math.abs(a.start! - b.start!) < long / 40).map((g) => <CommentPin key={g[0].m.id} list={g} size={24} className="top-3.5" style={{ left: `${(g[0].at.start! / long) * 100}%` }} />)}
        </div>
        <div className="mt-1.5 flex justify-between text-xs text-white/60 tabular-nums">
          <span>{timeText(now)}</span>
          <span>{timeText(long)}</span>
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center">
          <span />
          <div className="flex items-center gap-4">
            <button className={cn(roundButton, button)} title={tr('audio.back-15')} aria-label={tr('audio.back-15')} onClick={() => go(now - 15)}>
              <RotateCcw className="size-6" />
            </button>
            <button className={cn(roundButton, 'size-14', button)} disabled={!src} title={on ? tr('common.pause') : tr('common.play')} aria-label={on ? tr('common.pause') : tr('common.play')} onClick={() => (on ? audio.current?.pause() : void audio.current?.play())}>
              {on ? <Pause filled className="size-10" /> : <Play filled className="size-10" />}
            </button>
            <button className={cn(roundButton, button)} title={tr('audio.forward-15')} aria-label={tr('audio.forward-15')} onClick={() => go(now + 15)}>
              <RotateCw className="size-6" />
            </button>
          </div>
          <button
            className={cn('h-9 w-14 justify-self-end rounded-full text-sm font-medium tabular-nums', button)}
            title={tr('audio.speed')}
            onClick={() => {
              const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length]
              setRate(next)
              if (audio.current) audio.current.playbackRate = next
            }}
          >
            {rate.toLocaleString(locale)}×
          </button>
        </div>
      </div>
    </div>
  )
}
