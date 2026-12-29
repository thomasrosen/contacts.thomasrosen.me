import { tr } from '@/i18n'
import { AudioLines, FileText, Loader, Plus, Users } from '@/components/icons'
import { ListRow, RowText } from '@/components/ListRow'
import { useMemo, useRef, useState, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { transcribe } from '@/model/ai'
import { docTitle, documents, transcriptsOf } from '@/model/documents'
import { docKind, isCode, isVideo, type Media } from '@/model/media'
import { linkMedia, mediaFile, patchMedia, useMediaVersion, videoSource } from '@/model/mediaStore'
import { addText, openText, useMediaTexts, writtenText } from '@/model/mediaText'
import { displayName, getThing, uid } from '@/model/ops'
import { KIND } from '@/model/schema'
import { voiceName } from '@/model/voiceNames'
import { heardOpen, meantVoices, NUMBERED, whoSpeaks } from '@/model/voices'
import { saidIn, speakerText, transcriptParts, transcriptText } from '@/model/transcript'
import { HelpButton } from '../Help'
import { Notes } from '../Notes'
import { Markdown } from '../Markdown'
import { PersonPicker } from '../PersonPicker'
import { createNamed } from '../photo/things'
import { DocThumb } from './DocThumb'
import { openDocument } from './Documents'
import { useVoices } from './heard'
import { VoiceList } from './Voices'
import { WavePlayer, type Player } from './WavePlayer'

/** A recording: the player, below it what is said there (a document of its own) and the comments. */
export function AudioView({ m, side }: { m: Media; /** in the side pane, which shows the comments itself */ side?: boolean }) {
  const player = useRef<Player>(null)
  const [now, setNow] = useState(0)
  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <WavePlayer m={m} ref={player} small={side} onTime={setNow} />
      <div className="-mx-3 -mb-4 empty:hidden">
        <VoiceList m={m} now={now} onGo={(s) => player.current?.play(s)} />
      </div>
      <Transcripts m={m} now={now} player={player} />
      {!side && (
        <div className="-mx-3 [--card:var(--background)]">
          <Notes on={m.id} onGo={(at) => at.start !== undefined && player.current?.play(at.start)} />
        </div>
      )}
    </div>
  )
}

/** What is said in a recording or video: its transcripts to read along, and the ways to get one. */
export function Transcripts({ m, now, player }: { m: Media; now?: number; player?: RefObject<Pick<Player, 'play'> | null> }) {
  useMediaVersion()
  const list = transcriptsOf(m.id)
  return (
    <>
      {list.map((t) => (
        <Transcript key={t.id} t={t} m={m} now={now} onPlay={(s) => player?.current?.play(s)} />
      ))}
      {!list.length && <NewTranscript m={m} />}
    </>
  )
}

/** A transcript as the document it is: its title opens it, a time plays from there. */
function Transcript({ t, m, now, onPlay }: { t: Media; m: Media; now?: number; onPlay: (seconds: number) => void }) {
  useMediaTexts()
  const text = writtenText(t.id) ?? '', parts = useMemo(() => transcriptParts(text), [text])
  const { doc } = useApp(), { voices } = useVoices(m)
  /** the colour of whoever a line is by */
  const colors = useMemo(() => {
    const meant = meantVoices(text, voices)
    return new Map([...voices.flatMap((v) => (v.who ? [[voiceName(doc, v), v.color] as const, [v.who, v.color] as const] : [])), ...[...meant].map(([name, v]) => [name, v.color] as const)])
  }, [doc, text, voices])
  const colorOf = (p: { id?: string; name?: string }) => colors.get(p.id ?? '') ?? colors.get(p.name ?? '')
  const here = now ? parts.findLastIndex((p) => p.start !== undefined && p.start <= now) : -1
  return (
    <section data-transcript className="overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-foreground/8">
      <div className="flex items-center border-b pr-2">
        <ListRow className="min-w-0 flex-1 py-3" onClick={() => openDocument(t)}>
          <DocThumb m={t} className="size-9 shrink-0 rounded-md" />
          <RowText title={docTitle(t)} sub={tr('documentPage.document')} />
        </ListRow>
        <HelpButton id="transcripts" />
      </div>
      <Speakers t={t} known={[...colors.keys()]} />
      <div data-doc-text className="grid gap-1 p-3 text-sm leading-relaxed select-text">
        {parts.map((p, i) => (
          <p key={i} className={cn('rounded-lg px-2 py-1 whitespace-pre-wrap wrap-anywhere transition-colors', i === here && 'bg-comment/15')}>
            {p.start !== undefined && (
              <button className="mr-1.5 font-semibold text-blue-600 tabular-nums dark:text-blue-400" onClick={() => onPlay(p.start!)}>
                {colorOf(p) && <span className="mr-1.5 inline-block size-2.5 rounded-full" style={{ background: colorOf(p) }} />}
                {[p.time, p.name].filter(Boolean).join(' · ')}
              </button>
            )}
            {p.start === undefined && p.name && <strong className="mr-1.5 font-semibold">{p.name}</strong>}
            <Markdown text={p.text} />
          </p>
        ))}
        {!parts.length && <p className="px-2 py-1 text-muted-foreground">{tr('audio.nothing-yet')}</p>}
      </div>
    </section>
  )
}

/** Says who the speakers are that the transcript only knows by a number. */
function Speakers({ t, known }: { t: Media; /** those are asked about where the voices are */ known: string[] }) {
  const { doc, user } = useApp()
  const unknown = [...new Set(saidIn(writtenText(t.id) ?? '').flatMap((x) => x.name ?? []))].filter((s) => NUMBERED.test(s) && !known.includes(s))
  if (!unknown.length) return null
  const name = async (speaker: string, id: string) => {
    const o = await openText(t.id), who = displayName(getThing(doc, id))
    o.text.doc!.transact(() => {
      for (const x of saidIn(o.text.toString()).reverse())
        if (x.who && x.name === speaker) {
          o.text.delete(x.who[0], x.who[1] - x.who[0])
          o.text.insert(x.who[0], x.old ? who : speakerText(who, id))
        }
    })
    o.close()
    for (const f of [t.id, t.props.transcriptOf!]) linkMedia(f, user, { id: uid(), thing: id })
  }
  return (
    <div className="flex flex-wrap gap-2 px-3 pt-3">
      {unknown.map((s) => <PersonPicker key={s} label={s} kinds={[KIND.person]} exclude={[]} triggerClass="h-9 rounded-full bg-muted px-3.5 text-sm font-medium" trigger={tr('audio.who-is', { s })} onPick={(id) => void name(s, id)} onCreate={(n) => void name(s, createNamed(doc, user, KIND.person, n))} />)}
    </div>
  )
}

/** Writes the words down here, begins an empty transcript, or takes a text that is there already. */
function NewTranscript({ m }: { m: Media }) {
  const { doc, user } = useApp(), { voices } = useVoices(m)
  const [part, setPart] = useState<number | null>(null), [error, setError] = useState('')
  const texts = documents().filter((x) => docKind(x) === 'text' && !isCode(x) && !x.props.transcriptOf).slice(0, 12)
  const make = (text: string) => addText({ name: 'Transkript.md', text, by: user, props: { transcriptOf: m.id, ...(m.props.madeBy ? { madeBy: m.props.madeBy } : {}), ...(m.props.dates ? { dates: m.props.dates } : {}) }, links: m.links.map((l) => ({ id: uid(), thing: l.thing })) })
  const run = async (speakers: boolean) => {
    setPart(0)
    setError('')
    try {
      const { parts } = await transcribe(isVideo(m) ? await videoSource(m) : await mediaFile(m), { speakers, onProgress: setPart })
      // who speaks is known from the sound already
      const by = (p: { start: number; end: number }) => (voices.length > 1 ? whoSpeaks(voices, p.start, p.end) : undefined)
      await make(transcriptText(parts.map((p) => ({ text: p.text, start: p.start, ...(by(p) ? { speaker: voiceName(doc, by(p)!), id: by(p)!.who || undefined } : p.speaker ? { speaker: tr('audio.speaker', { speaker: p.speaker }).trim() } : {}) }))))
    } catch (err) {
      const { reason } = err as { reason?: string }
      setError(reason === 'offline' ? tr('audio.needs-internet') : reason === 'limit' ? tr('audio.used-up') : tr('audio.failed'))
    }
    setPart(null)
  }
  if (part !== null)
    return (
      <p className="flex h-10 items-center justify-center gap-2 text-sm text-muted-foreground tabular-nums">
        <Loader className="size-4 animate-spin" /> {Math.round(part * 100)} %
      </p>
    )
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex items-center gap-1 pl-9">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="secondary" className="h-10 rounded-full px-4" />}>
            <Plus /> {tr('audio.transcript-add')}
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-72">
            <MenuItem onClick={() => void run(false)}>
              <AudioLines /> {tr('audio.transcribe')}
            </MenuItem>
            {heardOpen(m) && !isVideo(m) && (
              <MenuItem onClick={() => void run(true)}>
                <Users /> {tr('audio.with-speakers')}
              </MenuItem>
            )}
            <MenuItem onClick={() => void make('')}>
              <FileText /> {tr('audio.write-self')}
            </MenuItem>
            {texts.length > 0 && <MenuSeparator />}
            {texts.map((x) => (
              <MenuItem key={x.id} onClick={() => patchMedia(x.id, { by: user, props: { transcriptOf: m.id } })}>
                <DocThumb m={x} className="size-5 shrink-0 rounded-sm" /> <span className="truncate">{docTitle(x)}</span>
              </MenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <HelpButton id="recordings" />
      </div>
      {error && <span className="text-sm text-destructive">{error}</span>}
    </div>
  )
}
