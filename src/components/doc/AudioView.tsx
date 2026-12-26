import { locale, tr } from '@/i18n'
import { AudioLines, Loader, Pause, Play, RotateCcw, RotateCw, Users } from '@/components/icons'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { transcribe } from '@/model/ai'
import type { Media } from '@/model/media'
import { linkMedia, mediaFile, patchMedia } from '@/model/mediaStore'
import { openText, useMediaTexts, writtenText } from '@/model/mediaText'
import { displayName, getThing, uid } from '@/model/ops'
import { KIND } from '@/model/schema'
import { useUi } from '@/state/ui'
import { roundButton } from '../MainViewSwitch'
import { PersonPicker } from '../PersonPicker'
import { createNamed } from '../photo/things'
import { Loading } from './DocumentPage'
import { timeText } from './format'

const TextEditor = lazy(() => import('./TextEditor').then((m) => ({ default: m.TextEditor })))
const RATES = [1, 1.25, 1.5, 2]

/** A recording: the player on top, below it what is said there, to write and change. */
export function AudioView({ m }: { m: Media }) {
  const { user } = useApp()
  const audio = useRef<HTMLAudioElement>(null)
  const [src, setSrc] = useState('')
  const [now, setNow] = useState(0)
  const [on, setOn] = useState(false)
  const [rate, setRate] = useState(1)
  const [failed, setFailed] = useState(false)
  const [long, setLong] = useState(m.props.seconds ?? 0)
  const spot = useUi((u) => (u.docSpot?.media === m.id ? u.docSpot.start : undefined))
  useEffect(() => {
    let url = '', alive = true
    void mediaFile(m).then(
      (f) => {
        if (!alive) return
        url = URL.createObjectURL(f)
        setSrc(url)
      },
      () => alive && setFailed(true),
    )
    return () => {
      alive = false
      URL.revokeObjectURL(url)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, m.ready])
  const seek = (s: number) => {
    const a = audio.current
    if (!a) return
    a.currentTime = Math.max(0, long ? Math.min(s, long) : s)
    setNow(a.currentTime)
  }
  const play = (s: number) => {
    seek(s)
    void audio.current?.play()
  }
  return (
    <div className="mx-auto max-w-3xl">
      <audio
        ref={audio}
        src={src || undefined}
        onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onError={() => src && setFailed(true)}
        onLoadedMetadata={(e) => {
          const { duration } = e.currentTarget
          // recordings of some browsers do not say how long they are
          if (Number.isFinite(duration)) {
            setLong(duration)
            if (!m.props.seconds) patchMedia(m.id, { by: user, props: { seconds: Math.round(duration * 10) / 10 } })
          }
          if (spot !== undefined) seek(spot)
        }}
      />
      <div className="mb-6 rounded-3xl bg-background p-5 shadow-xs">
        {failed ? (
          <p className="py-6 text-center text-muted-foreground">{tr('audio.not-playable')}</p>
        ) : (
          <>
            <input type="range" aria-label={tr('audio.position')} className="w-full accent-blue-500" min={0} max={long || 1} step={0.1} value={Math.min(now, long || 1)} onChange={(e) => seek(Number(e.target.value))} />
            <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
              <span>{timeText(now)}</span>
              <span>{timeText(long)}</span>
            </div>
            <div className="mt-1 grid grid-cols-[1fr_auto_1fr] items-center">
              <span />
              <div className="flex items-center gap-3">
                <button className={cn(roundButton, 'hover:bg-muted')} title={tr('audio.back-15')} aria-label={tr('audio.back-15')} onClick={() => seek(now - 15)}>
                  <RotateCcw className="size-5" />
                </button>
                <button className={cn(roundButton, 'size-14 bg-foreground text-background')} disabled={!src} title={on ? tr('common.pause') : tr('common.play')} aria-label={on ? tr('common.pause') : tr('common.play')} onClick={() => (on ? audio.current?.pause() : void audio.current?.play())}>
                  {on ? <Pause filled className="size-7" /> : <Play filled className="size-7" />}
                </button>
                <button className={cn(roundButton, 'hover:bg-muted')} title={tr('audio.forward-15')} aria-label={tr('audio.forward-15')} onClick={() => seek(now + 15)}>
                  <RotateCw className="size-5" />
                </button>
              </div>
              <button
                className="h-9 w-14 justify-self-end rounded-full text-sm font-medium tabular-nums hover:bg-muted"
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
          </>
        )}
      </div>
      <Transcribe m={m} />
      <Suspense fallback={<Loading />}>
        <TextEditor id={m.id} placeholder={tr('audio.transcript')} onPlay={play} stamp={() => timeText(audio.current?.currentTime ?? 0)} />
      </Suspense>
    </div>
  )
}

const SPEAKER = /^\[(\d+(?::\d\d){1,2}) ([^\]\n]+)\]/gm
const NOBODY = /^Sprecher \d+$/

/** Lets the recording be written down, and says who the speakers are. */
function Transcribe({ m }: { m: Media }) {
  const { doc, user } = useApp()
  useMediaTexts()
  const [part, setPart] = useState<number | null>(null)
  const [error, setError] = useState('')
  const text = writtenText(m.id) ?? ''
  const unknown = [...new Set([...text.matchAll(SPEAKER)].map((x) => x[2]))].filter((s) => NOBODY.test(s))
  const run = async (speakers: boolean) => {
    setPart(0)
    setError('')
    try {
      const { parts } = await transcribe(await mediaFile(m), { speakers, onProgress: setPart })
      const lines: { start: number; speaker?: string; text: string }[] = []
      for (const p of parts) {
        const last = lines.at(-1)
        // a new paragraph when somebody else speaks, or after a while
        if (last && last.speaker === p.speaker && p.start - last.start < 60) last.text += ` ${p.text.trim()}`
        else lines.push({ start: p.start, speaker: p.speaker, text: p.text.trim() })
      }
      const o = await openText(m.id)
      o.text.insert(o.text.length, (o.text.length ? '\n\n' : '') + lines.map((l) => `[${timeText(l.start)}${l.speaker ? tr('audio.speaker', { speaker: l.speaker }) : ''}] ${l.text}`).join('\n\n'))
      o.close()
    } catch (err) {
      setError((err as { reason?: string }).reason === 'offline' ? tr('audio.needs-internet') : (err as { reason?: string }).reason === 'limit' ? tr('audio.used-up') : tr('audio.failed'))
    }
    setPart(null)
  }
  const name = async (speaker: string, id: string) => {
    const o = await openText(m.id), who = displayName(getThing(doc, id))
    o.text.doc!.transact(() => {
      for (const x of [...o.text.toString().matchAll(SPEAKER)].reverse())
        if (x[2] === speaker) {
          const at = x.index + x[1].length + 2
          o.text.delete(at, speaker.length)
          o.text.insert(at, who)
        }
    })
    o.close()
    if (!m.links.some((l) => l.thing === id)) linkMedia(m.id, user, { id: uid(), thing: id })
  }
  if (text.trim() && !unknown.length) return null
  return (
    <div className="mb-4 flex flex-wrap items-center justify-center gap-2">
      {part !== null ? (
        <span className="flex h-10 items-center gap-2 text-sm text-muted-foreground tabular-nums">
          <Loader className="size-4 animate-spin" /> {Math.round(part * 100)} %
        </span>
      ) : !text.trim() ? (
        <>
          <Button variant="secondary" className="h-10 rounded-full px-4" onClick={() => void run(false)}>
            <AudioLines /> {tr('audio.transcribe')}
          </Button>
          <Button variant="secondary" className="h-10 rounded-full px-4" onClick={() => void run(true)}>
            <Users /> {tr('audio.with-speakers')}
          </Button>
        </>
      ) : (
        unknown.map((s) => <PersonPicker key={s} label={s} kinds={[KIND.person]} exclude={[]} triggerClass="h-10 rounded-full bg-background px-4 text-sm font-medium shadow-xs" trigger={tr('audio.who-is', { s })} onPick={(id) => void name(s, id)} onCreate={(n) => void name(s, createNamed(doc, user, KIND.person, n))} />)
      )}
      {error && <span className="text-sm text-destructive">{error}</span>}
    </div>
  )
}
