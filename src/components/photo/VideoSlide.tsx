import { GlassGroup } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { AddComment, ExternalLink, Loader, Maximize, Pause, Play, Plus, Volume, VolumeX } from '@/components/icons'
import { useEffect, useRef, useState } from 'react'
import { useApp } from '@/context'
import { useAnySrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { canMatch, describeFaces, unseen } from '@/model/faceMatch'
import { facesOpen, lookForFaces, openFaces, useLooking } from '@/model/faces'
import { circleOf, sameMoment, type Circle, type Media, type MediaLink } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { fileUrl, videoSources } from '@/model/mediaPictures'
import { resolveWho } from '@/model/ops'
import { KIND } from '@/model/schema'
import { isUnnamed } from '@/model/unnamed'
import { useUi } from '@/state/ui'
import { CommentFace, CommentLayer, CommentPin } from '../comments/Comments'
import { together, useComments } from '../comments/spots'
import { newComment, showComments } from '../comments/commenting'
import { usePlayed, useVoices } from '../doc/heard'
import { VoiceLanes } from '../doc/Voices'
import { time } from './format'
import { MarksLayer, nameLink, setMarks, setMoment, useMarks } from './marks'
import { FileIcon, MediaCrop } from './MediaView'
import { takeSecond } from './open'
import { StillText } from './PictureText'
import { thingTitle } from './things'

/** how long a comment is shown while its time goes by */
const SHOWN = 5
/** Somebody's data plan. */
const saving = !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData
/** One video in the row: its picture with who is on it, until it plays. Before that only its beginning is loaded, and then only what is watched. */
export function VideoSlide({ m, now, w, h, left, show, bare, foot: under, compact }: { m: Media; now: boolean; w: number; h: number; left: number; show: boolean; /** nothing over it */ bare: boolean; /** how far above the end the controls are */ foot: string; compact: boolean }) {
  const src = useAnySrc(m, 1600)
  const video = useRef<HTMLVideoElement>(null)
  const [sources, setSources] = useState<string[]>([])
  const [at, setAt] = useState(0)
  const [started, setStarted] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [length, setLength] = useState(m.props.video?.seconds ?? 0)
  const { voices } = useVoices(m)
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
  /** the picture that was jumped to, or where it was stopped; undefined: the one that stands for the video */
  // more often than the player says it: the words of its transcript are marked as they are said
  useEffect(() => {
    if (!playing) return
    let id = requestAnimationFrame(function step() {
      const now = video.current?.currentTime ?? 0
      if (Math.abs(now - usePlayed.getState().at) > 0.05) usePlayed.setState({ id: m.id, at: now })
      id = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(id)
  }, [playing, m.id])
  const stopped = started && !playing ? Math.round(at * 100) / 100 : undefined
  const jump = (to: number | undefined) => {
    const el = video.current
    if (!el) return
    el.pause()
    if (to === undefined) {
      el.currentTime = 0
      setStarted(false)
      return setAt(0)
    }
    const go = () => {
      el.currentTime = to
      setAt(to)
    }
    if (el.readyState) return go()
    el.addEventListener('loadedmetadata', go, { once: true })
    el.preload = 'auto'
    el.load()
  }
  // new spots belong to the picture that is shown
  const fps = m.props.video?.fps
  useEffect(() => {
    if (now) setMoment(stopped === undefined ? {} : { at: stopped, ...(fps ? { frame: Math.floor(stopped * fps) } : {}) })
    return () => setMoment({})
  }, [now, stopped, fps])
  // somebody is named or moved whose picture is another one
  const wantedAt = useMarks((s) => (now ? (s.adding?.shape ?? m.links.find((l) => l.id === s.edit)?.shape) : undefined))
  useEffect(() => {
    if (wantedAt && !sameMoment(wantedAt, { at: stopped })) jump(wantedAt.at)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedAt])
  // opened at somebody found in it
  const ready = now && !!sources[nth]
  useEffect(() => {
    const to = ready ? takeSecond(m.id) : undefined
    if (to !== undefined) jump(to)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])
  // paged on: from the beginning next time
  const [was, setWas] = useState(now)
  if (was !== now) {
    setWas(now)
    setStarted(false)
    setPlaying(false)
    setAt(0)
  }

  const commenting = useMarks((s) => s.commenting), timed = useComments(m.id).filter((c) => c.at.start !== undefined)
  /** a comment on the whole picture, while its time goes by */
  const said = playing ? timed.findLast((c) => c.at.x === undefined && at >= c.at.start! && at < c.at.start! + SHOWN) : undefined
  // gone to from the list of comments
  const wanted = useUi((u) => (now && u.docSpot?.media === m.id ? u.docSpot : null)), came = useRef<unknown>(null)
  useEffect(() => {
    if (!ready || !wanted || wanted.start === undefined || came.current === wanted) return
    came.current = wanted
    jump(wanted.start)
    if (wanted.play) void video.current?.play().catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, wanted])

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
  // on a big screen who is in it and the controls stand under the video, on a phone over it
  const foot = compact ? 0 : 124
  const fw = Math.min(w, (h - foot) * ratio)
  const round = 'flex size-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-sidebar-accent [&_svg]:size-4.5'
  return (
    <div className="absolute inset-y-0 flex items-center justify-center max-lg:overflow-x-clip" style={{ left, width: w, paddingBottom: foot }}>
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
            // what a player has to know before it can begin (up to a megabyte): only for the one that is open, then it starts at the tap
            preload={saving ? 'none' : 'metadata'}
            playsInline
            muted={muted}
            data-playing={playing || undefined}
            className={cn('pointer-events-none absolute inset-0 size-full bg-black object-contain', !started && 'opacity-0')}
            onLoadedMetadata={({ currentTarget: v }) => {
              if (Number.isFinite(v.duration)) setLength(v.duration)
              if (v.videoHeight) setNatural(v.videoWidth / v.videoHeight)
            }}
            onPlaying={() => setStarted(true)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => {
              setAt(e.currentTarget.currentTime)
              usePlayed.setState({ id: m.id, at: e.currentTarget.currentTime })
            }}
            onSeeked={() => setStarted(true)}
            onError={() => {
              setPlaying(false)
              setNth(nth + 1)
            }}
          />
        )}
        {now && stopped !== undefined && <StillText m={m} at={stopped} video={video} ratio={ratio} compact={compact} />}
        {now && src && !started && <MarksLayer m={m} show={show} />}
        {now && stopped !== undefined && <MarksLayer m={m} show at={stopped} />}
        {now && <CommentLayer on={m.id} spot={stopped === undefined ? {} : { start: stopped }} adding={commenting} onAdded={() => setMarks({ commenting: false })} filter={(c) => (c.start === undefined ? !started : started && (playing ? at >= c.start && at < c.start + SHOWN : sameMoment({ at: c.start }, { at: stopped })))} />}
        {now && said && (
          <button className="absolute bottom-3 left-1/2 z-2 flex max-w-[80%] -translate-x-1/2 animate-in items-center gap-2 rounded-full bg-black/70 py-1 pr-3 pl-1 text-left text-xs text-white fade-in-0" onClick={(e) => (e.stopPropagation(), showComments([said.m.id], e.currentTarget.getBoundingClientRect()))}>
            <CommentFace by={said.m.createdBy} size={22} />
            <span className="truncate">{said.text}</span>
          </button>
        )}
        {now && !started && !failed && sources.length > 0 && !commenting && (
          <button className="absolute top-1/2 left-1/2 flex size-18 -translate-1/2 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition hover:bg-black/65" title={tr('common.play')} aria-label={tr('common.play')} onClick={(e) => (e.stopPropagation(), toggle())}>
            <Play filled className={cn('size-10', playing && 'animate-pulse')} />
          </button>
        )}
        {failed && (
          <GlassGroup as="a" href={fileUrl(m.id)} target="_blank" rel="noreferrer" className="absolute top-1/2 left-1/2 h-11 -translate-1/2 gap-2 px-5 text-sm font-medium">
            <ExternalLink className="size-4" /> {tr('common.open')}
          </GlassGroup>
        )}
      </div>
      {now && !failed && sources.length > 0 && (
        <div
          data-controls
          className={cn('absolute left-1/2 z-1 flex w-[min(30rem,calc(100%-1.5rem))] -translate-x-1/2 flex-col items-center gap-2 glass-fades', bare && 'glass-gone pointer-events-none')}
          style={{ bottom: under }}
          onClick={(e) => e.stopPropagation()}
        >
        <WhoIsIn m={m} at={stopped} jump={jump} />
        <GlassGroup still className="h-(--ctl) w-full gap-1.5 px-1.5 text-xs tabular-nums">
          <button className={round} title={playing ? tr('common.pause') : tr('common.play')} aria-label={playing ? tr('common.pause') : tr('common.play')} onClick={toggle}>
            {playing ? <Pause filled /> : <Play filled />}
          </button>
          <span className="shrink-0">{time(at)}</span>
          <span className="relative flex min-w-0 flex-1">
          <input
            type="range"
            aria-label={tr('videoSlide.position')}
            min={0}
            max={length || 1}
            step={0.05}
            value={Math.min(at, length || 1)}
            className="h-9 w-full min-w-0 cursor-pointer accent-foreground"
            onChange={(e) => {
              setAt(Number(e.target.value))
              if (video.current) video.current.currentTime = Number(e.target.value)
            }}
          />
          <VoiceLanes voices={voices} long={length} slim className="pointer-events-none absolute inset-x-0 bottom-0" />
          {length > 0 && together(timed, (a, b) => Math.abs(a.start! - b.start!) < length / 25).map((g) => <CommentPin key={g[0].m.id} list={g} size={22} className="-top-1" style={{ left: `${(g[0].at.start! / length) * 100}%` }} />)}
          </span>
          <span className="shrink-0 text-muted-foreground">{time(length)}</span>
          <button
            className={cn(round, 'text-comment')}
            title={tr('comments.add-here')}
            aria-label={tr('comments.add-here')}
            onClick={(e) => {
              video.current?.pause()
              newComment({ on: m.id, start: Math.round(at * 100) / 100 }, e.currentTarget.getBoundingClientRect())
            }}
          >
            <AddComment />
          </button>
          <button className={round} title={muted ? tr('videoSlide.sound-on') : tr('videoSlide.sound-off')} aria-label={muted ? tr('videoSlide.sound-on') : tr('videoSlide.sound-off')} onClick={() => setMuted(!muted)}>
            {muted ? <VolumeX /> : <Volume />}
          </button>
          <button className={cn(round, '-ml-1.5')} title={tr('videoSlide.full-screen')} aria-label={tr('videoSlide.full-screen')} onClick={full}>
            <Maximize />
          </button>
        </GlassGroup>
        </div>
      )}
    </div>
  )
}

/** Everybody found or marked in the video, in the order they are seen: a tap goes to that picture. A plus: nobody said yet who it is. */
function WhoIsIn({ m, at, jump }: { m: Media; at?: number; jump: (to: number | undefined) => void }) {
  const { doc, user } = useApp()
  const { id, part } = useLooking()
  const wanted = m.ready && !m.deletedAt && canMatch() && m.props.video?.stream !== undefined && (facesOpen(m) || unseen(m).length > 0)
  useEffect(() => {
    if (!wanted) return
    // not while one only pages past it
    const timer = setTimeout(async () => {
      if (!facesOpen(m) || (await lookForFaces(m, user))) await describeFaces(mediaOf(m.id) ?? m)
    }, 1000)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, m.id])
  const everybody: { key: string; shape: Circle; link?: MediaLink; face?: number }[] = [
    ...m.links.flatMap((l) => (l.shape?.t === 'circle' ? [{ key: l.id, shape: l.shape, link: l }] : [])),
    ...openFaces(m).map(({ face, i }) => ({ key: `face:${i}`, shape: circleOf(face), face: i })),
  ].sort((a, b) => (a.shape.at ?? -1) - (b.shape.at ?? -1))
  const looking = id === m.id
  if (!everybody.length && !looking) return null
  return (
    <div data-row className="flex max-w-full touch-pan-x gap-2 overflow-x-auto overscroll-contain p-1 [scrollbar-width:none]">
      {everybody.map(({ key, shape, link, face }) => {
        const open = !link || isUnnamed(link), here = sameMoment(shape, { at })
        const name = open ? tr('common.who-is-this') : thingTitle(doc, resolveWho(doc, link.thing))
        return (
          <button
            key={key}
            className={cn('relative size-12 shrink-0 rounded-full shadow-lg transition-shadow', here && 'ring-3 ring-blue-500')}
            title={shape.at === undefined ? name : `${name} · ${time(shape.at)}`}
            aria-label={name}
            onPointerEnter={(e) => e.pointerType === 'mouse' && here && setMarks({ hot: key })}
            onPointerLeave={() => setMarks({ hot: '' })}
            onClick={() => {
              if (!here) return jump(shape.at)
              // there already: who is it
              if (link && open) nameLink(link)
              else if (!link) setMarks({ adding: { kind: KIND.person, shape, key: Date.now(), face } })
            }}
          >
            <MediaCrop m={m} shape={shape} alone size={48} className="size-full rounded-full" />
            {open && (
              <span className="absolute -right-0.5 -bottom-0.5 flex size-4.5 items-center justify-center rounded-full bg-green-500 text-white shadow">
                <Plus className="size-3" bold />
              </span>
            )}
          </button>
        )
      })}
      {looking && (
        <GlassGroup className="size-12 justify-center" title={tr('videoSlide.searching-persons', { Math: Math.round(part * 100) })}>
          <Loader className="size-5 animate-spin text-muted-foreground" />
        </GlassGroup>
      )}
    </div>
  )
}
