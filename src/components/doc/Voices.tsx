import { tr } from '@/i18n'
import { Check, CircleOff, Ellipsis, Loader, X } from '@/components/icons'
import { useEffect, useMemo, type CSSProperties } from 'react'
import { useApp } from '@/context'
import { useCanvas } from '@/hooks/useCanvas'
import { cn } from '@/lib/utils'
import type { Media } from '@/model/media'
import { useMediaVersion } from '@/model/mediaStore'
import { KIND } from '@/model/schema'
import { SOUND_EMOJI, type Noise } from '@/model/soundKinds'
import { nameVoice, voiceName, voiceNumber } from '@/model/voiceNames'
import { likelyVoices, useVoicePrints } from '@/model/voicePrints'
import { canHear, useHearing, wantHeard } from '@/model/voiceScan'
import { heardOpen, type Voice } from '@/model/voices'
import { grouped } from '../comments/spots'
import { appleGreen, Group } from '../Grouped'
import { RowText } from '../ListRow'
import { PersonPicker } from '../PersonPicker'
import { createNamed, ThingIcon, thingTitle } from '../photo/things'
import { timeText } from './format'
import { soundName, useVoices } from './heard'
import { areasOfFile } from '@/model/media'

/*
 * Who speaks in a recording or video, and what else is to be heard in it: a bar in their colour for
 * everybody, one below the other, so that one sees where they speak at the same time; and who they are.
 */

/** One line for everybody. `slim`: all of them together only as high as one. */
export function VoiceLanes({ voices, long, slim, className }: { voices: Voice[]; /** seconds */ long: number; slim?: boolean; className?: string }) {
  const lane = slim ? Math.max(1.5, 9 / Math.max(1, voices.length)) : 7, gap = slim ? (voices.length > 3 ? 0.5 : 1) : 3
  const ref = useCanvas((c, w) => {
    voices.forEach((v, row) => {
      const y = row * (lane + gap)
      c.fillStyle = `${v.color}2e`
      c.fillRect(0, y + lane / 2 - 0.5, w, 1)
      c.fillStyle = v.color
      for (const s of v.spans) {
        const x = (s.from / long) * w, wide = Math.max(1.5, ((s.to - s.from) / long) * w)
        c.beginPath()
        c.roundRect(x, y, wide, lane, Math.min(wide, lane) / 2)
        c.fill()
      }
    })
  })
  if (!voices.length || !long) return null
  return <canvas ref={ref} aria-hidden data-voices className={cn('block w-full', className)} style={{ height: voices.length * (lane + gap) }} />
}

/** What else is to be heard, at its time; a tap goes there. */
export function SoundMarks({ sounds, long, onGo, className, style }: { sounds: Noise[]; long: number; onGo: (seconds: number) => void; className?: string; style?: CSSProperties }) {
  if (!sounds.length || !long) return null
  return (
    <div className={cn('relative mt-1 h-6', className)} style={style}>
      {grouped(sounds, (a, b) => Math.abs(a.from - b.from) < long / 22).map((g) => {
        const words = g.map((n) => `${soundName(n)} ${timeText(n.from)}`).join(', ')
        return (
          <button key={`${g[0].from}-${g[0].kind}`} className="absolute top-0 flex h-6 min-w-6 -translate-x-1/2 items-center justify-center rounded-full bg-white/20 text-sm leading-none hover:scale-125" style={{ left: `${Math.min(98, Math.max(2, (g[0].from / long) * 100))}%` }} title={words} aria-label={words} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => (e.stopPropagation(), onGo(g[0].from))}>
            {SOUND_EMOJI[g[0].kind]}
          </button>
        )
      })}
    </div>
  )
}

const round = 'flex size-8 shrink-0 items-center justify-center rounded-full transition-colors'
/** Everybody who speaks, with how long; whom an unknown voice sounds like is only asked. A tap goes to the next time they speak. */
export function VoiceList({ m, now = 0, onGo }: { m: Media; now?: number; onGo: (seconds: number) => void }) {
  const { doc, user } = useApp()
  useMediaVersion()
  const { voices, sounds } = useVoices(m), prints = useVoicePrints()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const likely = useMemo(() => likelyVoices(doc, m, voices), [doc, m, voices, prints])
  const { id, part } = useHearing(), open = heardOpen(m)
  useEffect(() => wantHeard(m.id), [m.id])
  if (open && !voices.length && !sounds.length) {
    if (id !== m.id || !canHear(m)) return null
    return (
      <p className="mb-4 flex h-9 items-center justify-center gap-2 text-sm text-muted-foreground tabular-nums">
        <Loader className="size-4 animate-spin" /> {tr('voices.listening', { part: Math.round(part * 100) })}
      </p>
    )
  }
  const all = voices.reduce((n, v) => n + v.seconds, 0), others = voices.flatMap((v) => v.who || [])
  return (
    <>
      {voices.length > 0 && (
        <Group help="recordings" title={tr('voices.title')}>
          {voices.map((v) => {
            const [maybe] = likely.get(v) ?? [], speaking = v.spans.some((s) => now >= s.from && now < s.to)
            const name = maybe ? tr('voices.maybe', { name: thingTitle(doc, maybe) }) : voiceName(doc, v), say = (who: string | null) => void nameVoice(doc, user, m, v, who)
            return (
              <div key={v.n[0]} data-voice className={cn('flex items-center gap-2 px-3 py-2 transition-colors', speaking && now > 0 && 'bg-foreground/4')}>
                <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => onGo((v.spans.find((s) => s.from > now + 0.5) ?? v.spans[0]).from)}>
                  <span className="relative shrink-0">
                    {v.who || maybe ? <ThingIcon id={v.who || maybe} size={32} /> : <span className="flex size-8 items-center justify-center rounded-full bg-muted text-sm font-medium">{v.n[0] + 1}</span>}
                    <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full ring-2 ring-background" style={{ background: v.color }} />
                  </span>
                  <RowText title={name} sub={tr('voices.share', { time: timeText(v.seconds), part: Math.round((v.seconds / (all || 1)) * 100) })} />
                </button>
                {maybe && (
                  <button className={cn(round, appleGreen)} title={tr('voices.is', { name: thingTitle(doc, maybe) })} aria-label={tr('voices.is', { name: thingTitle(doc, maybe) })} onClick={() => say(maybe)}>
                    <Check className="size-4" />
                  </button>
                )}
                <PersonPicker
                  label={v.who === undefined && !maybe ? tr('audio.who-is', { s: voiceNumber(v) }) : tr('voices.change')}
                  kinds={[KIND.person]}
                  exclude={v.who ? [v.who] : []}
                  first={() => [...(likely.get(v) ?? []), ...others.filter((x) => x !== v.who), ...m.links.map((l) => l.thing)]}
                  triggerClass={v.who === undefined && !maybe ? 'h-8 shrink-0 rounded-full bg-muted px-3 text-sm font-medium hover:bg-foreground/10' : cn(round, '-mr-1.5 text-muted-foreground hover:bg-muted')}
                  trigger={v.who === undefined && !maybe ? tr('voices.who') : <Ellipsis className="size-4.5" />}
                  onPick={say}
                  onCreate={(n) => say(createNamed(doc, user, KIND.person, n, areasOfFile(m)))}
                  action={v.who === undefined ? { label: tr('voices.nobody'), icon: <CircleOff />, run: () => say('') } : { label: tr('voices.name-remove'), icon: <X />, run: () => say(null) }}
                />
              </div>
            )
          })}
        </Group>
      )}
      {sounds.length > 0 && (
        <Group title={tr('voices.sounds')}>
          <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto p-3">
            {sounds.map((n) => (
              <button key={`${n.kind}-${n.from}`} className="flex h-8 items-center gap-1.5 rounded-full bg-muted px-3 text-sm hover:bg-foreground/10" onClick={() => onGo(n.from)}>
                <span aria-hidden>{SOUND_EMOJI[n.kind]}</span> {soundName(n)}
                <span className="text-xs text-muted-foreground tabular-nums">{timeText(n.from)}</span>
              </button>
            ))}
          </div>
        </Group>
      )}
    </>
  )
}
