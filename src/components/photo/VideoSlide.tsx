import { ExternalLink, Maximize, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useMediaSrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import type { Media } from '@/model/media'
import { fileUrl, videoSources } from '@/model/mediaStore'
import { floatSurface } from '../MainViewSwitch'
import { time } from './format'
import { MarksLayer } from './marks'
import { FileIcon } from './MediaView'

/** One video in the row: its picture with who is on it, until it plays. Nothing of it is loaded before, and then only what is watched. */
export function VideoSlide({ m, now, w, h, left, show, bare, low }: { m: Media; now: boolean; w: number; h: number; left: number; show: boolean; /** nothing over it */ bare: boolean; /** no row of small pictures over its end */ low: boolean }) {
  const big = useMediaSrc(m, 1600), small = useMediaSrc(m, 400, !big), src = big || small
  const video = useRef<HTMLVideoElement>(null)
  const [sources, setSources] = useState<string[]>([])
  const [at, setAt] = useState(0)
  const [started, setStarted] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [length, setLength] = useState(m.props.video?.seconds ?? 0)
  const [natural, setNatural] = useState(0)
  /** which of the sources; past the last one: none of them plays here */
  const [nth, setNth] = useState(0)
  const failed = sources.length > 0 && nth >= sources.length

  // known before the tap: phones only allow sound right in it
  useEffect(() => {
    if (!now || started) return
    let alive = true
    void videoSources(m).then((list) => {
      if (!alive) return
      setSources((was) => (was.join() === list.join() ? was : list))
      setNth(0)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, started, m.ready, m.props.video?.stream])
  // paged on: from the beginning next time
  const [was, setWas] = useState(now)
  if (was !== now) {
    setWas(now)
    setStarted(false)
    setPlaying(false)
    setAt(0)
  }

  const toggle = () => {
    const el = video.current
    if (!el) return
    if (el.paused) void el.play().catch(() => {})
    else el.pause()
  }
  useEffect(() => {
    if (!now) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.defaultPrevented || (e.target as HTMLElement).closest?.('button,a,textarea,input:not([type=range]),[contenteditable=true],[role=dialog],[role=menu]')) return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [now])

  const full = () => {
    const el = video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null
    // the iPhone only has its own
    if (el?.requestFullscreen) void el.requestFullscreen().catch(() => {})
    else el?.webkitEnterFullscreen?.()
  }

  const ratio = m.w && m.h ? m.w / m.h : natural || 16 / 9
  const fw = Math.min(w, h * ratio)
  const round = 'flex size-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-sidebar-accent [&_svg]:size-4.5'
  return (
    <div className="absolute inset-y-0 flex items-center justify-center" style={{ left, width: w }}>
      <div data-frame data-now={now || undefined} className="relative shrink-0 bg-foreground/5 will-change-transform" style={{ width: fw, height: fw / ratio }}>
        {src ? (
          <img src={src} alt={m.props.title ?? ''} draggable={false} className="pointer-events-none size-full object-contain" />
        ) : (
          <span className="flex size-full items-center justify-center">
            <FileIcon m={m} className="size-20 text-muted-foreground" />
          </span>
        )}
        {now && sources[nth] && (
          <video
            ref={video}
            key={sources[nth]}
            src={sources[nth]}
            // the one before did not work
            autoPlay={nth > 0}
            preload="none"
            playsInline
            muted={muted}
            data-started={started || undefined}
            className={cn('pointer-events-none absolute inset-0 size-full bg-black object-contain', !started && 'opacity-0')}
            onLoadedMetadata={({ currentTarget: v }) => {
              if (Number.isFinite(v.duration)) setLength(v.duration)
              if (v.videoHeight) setNatural(v.videoWidth / v.videoHeight)
            }}
            onPlaying={() => setStarted(true)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
            onSeeked={() => setStarted(true)}
            onError={() => {
              setPlaying(false)
              setNth(nth + 1)
            }}
          />
        )}
        {now && src && !started && <MarksLayer m={m} show={show} />}
        {now && !started && !failed && sources.length > 0 && (
          <button className="absolute top-1/2 left-1/2 flex size-18 -translate-1/2 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition hover:bg-black/65" title="Abspielen" aria-label="Abspielen" onClick={(e) => (e.stopPropagation(), toggle())}>
            <Play className={cn('ml-1 size-8 fill-current', playing && 'animate-pulse')} />
          </button>
        )}
        {failed && (
          <a href={fileUrl(m.id)} target="_blank" rel="noreferrer" className={cn('absolute top-1/2 left-1/2 flex h-11 -translate-1/2 items-center gap-2 rounded-full px-5 text-sm font-medium', floatSurface)}>
            <ExternalLink className="size-4" /> Öffnen
          </a>
        )}
      </div>
      {now && !failed && sources.length > 0 && (
        <div
          data-controls
          className={cn('absolute left-1/2 z-1 flex h-(--ctl) w-[min(30rem,calc(100%-1.5rem))] -translate-x-1/2 items-center gap-1.5 rounded-full px-1.5 text-xs tabular-nums transition-opacity duration-200', low ? 'bottom-3' : 'bottom-[calc(var(--safe-b)+4.25rem)]', floatSurface, bare && 'pointer-events-none opacity-0')}
          onClick={(e) => e.stopPropagation()}
        >
          <button className={round} title={playing ? 'Pause' : 'Abspielen'} aria-label={playing ? 'Pause' : 'Abspielen'} onClick={toggle}>
            {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
          </button>
          <span className="shrink-0">{time(at)}</span>
          <input
            type="range"
            aria-label="Stelle im Video"
            min={0}
            max={length || 1}
            step={0.05}
            value={Math.min(at, length || 1)}
            className="h-9 min-w-0 flex-1 cursor-pointer accent-foreground"
            onChange={(e) => {
              setAt(Number(e.target.value))
              if (video.current) video.current.currentTime = Number(e.target.value)
            }}
          />
          <span className="shrink-0 text-muted-foreground">{time(length)}</span>
          <button className={round} title={muted ? 'Ton an' : 'Ton aus'} aria-label={muted ? 'Ton an' : 'Ton aus'} onClick={() => setMuted(!muted)}>
            {muted ? <VolumeX /> : <Volume2 />}
          </button>
          <button className={cn(round, '-ml-1.5')} title="Vollbild" aria-label="Vollbild" onClick={full}>
            <Maximize />
          </button>
        </div>
      )}
    </div>
  )
}
