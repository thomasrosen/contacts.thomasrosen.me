import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, ImagePlus, Image as ImageIcon, Loader, Mic, Pause, Play, Stop, X } from '@/components/icons'
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentMedia } from '@/components/ui/attachment'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { isEmpty, send, setDraft, stopChat, useChat, type Clip, type Picked } from '@/model/chat'
import { uid } from '@/model/ops'
import { findIn } from '@/model/textFind'
import { pickFiles } from '../doc/add'
import { timeText } from '../doc/format'
import { factTextClass, lookOf, touch, usePics, type MarkLink } from '../facts/marks'
import type { EditorHandle } from '../facts/FactEditor'
import { IconButton } from '../IconButton'
import { spokenText, startVoice, stopVoice, useVoice } from './voice'

const FactEditor = lazy(() => import('../facts/FactEditor').then((m) => ({ default: m.FactEditor })))

const addPictures = (files: File[]) => {
  const pictures = files.filter((f) => f.type.startsWith('image/') || /\.hei[cf]$/i.test(f.name)).map((file): Picked => ({ id: uid(), file, url: URL.createObjectURL(file) }))
  if (pictures.length) setDraft({ pictures: [...useChat.getState().draft.pictures, ...pictures] })
}
function without(x: Clip | Picked) {
  const { clips, pictures } = useChat.getState().draft
  URL.revokeObjectURL(x.url)
  setDraft({ clips: clips.filter((c) => c !== x), pictures: pictures.filter((p) => p !== x) })
}

/** Where one writes, speaks and adds pictures: what is in it is only sent with the arrow. */
export function ChatField() {
  const { doc, user } = useApp()
  const draft = useChat((s) => s.draft), doing = useChat((s) => s.doing), voice = useVoice()
  const speaking = voice.state === 'asking' || voice.state === 'on', ending = voice.state === 'ending'
  const nothing = isEmpty(draft) && !speaking, said = spokenText(voice)
  const go = async () => {
    if (speaking) await stopVoice(true)
    if (!useVoice.getState().state) await send(doc, user)
  }
  return (
    <div className="rounded-3xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10">
      {(draft.clips.length > 0 || draft.pictures.length > 0) && (
        <div className="flex flex-wrap gap-2 px-3 pt-3">
          {draft.clips.map((c) => <ClipChip key={c.id} clip={c} onRemove={() => without(c)} />)}
          {draft.pictures.map((p) => <PictureChip key={p.id} picture={p} onRemove={() => without(p)} />)}
        </div>
      )}
      <div className={cn('max-h-[35dvh] min-h-12 overflow-y-auto overscroll-contain px-4 pt-3 pb-1', factTextClass)}>
        {speaking || ending ? (
          <p aria-live="polite">
            {said}
            {(voice.open || !said) && <span className="text-muted-foreground">{said && ' '}{voice.open || tr(ending ? 'chat.writing-down' : 'chat.speak')}</span>}
          </p>
        ) : (
          <Suspense fallback={<span className="text-muted-foreground">{draft.text || tr('chat.placeholder')}</span>}>
            <Words onEnter={() => void go()} />
          </Suspense>
        )}
      </div>
      <div className="flex items-center gap-1.5 p-2">
        {speaking ? (
          <>
            <IconButton size="lg" title={tr('recorder.discard')} onClick={() => void stopVoice(false)}><X className="size-5" /></IconButton>
            <LiveWave wave={voice.wave} />
            <span className="w-11 text-right text-sm text-muted-foreground tabular-nums">{timeText(voice.seconds)}</span>
            <IconButton size="lg" className="bg-foreground/10 text-foreground" title={tr('chat.stop-recording')} disabled={voice.state !== 'on'} onClick={() => void stopVoice(true)}><Stop className="size-5" /></IconButton>
          </>
        ) : (
          <>
            <IconButton size="lg" title={tr('chat.add-photos')} disabled={ending} onClick={() => void pickFiles('image/*').then(addPictures)}><ImagePlus className="size-5" /></IconButton>
            <span className="flex-1" />
            <IconButton size="lg" title={tr('chat.speak-button')} disabled={ending} onClick={() => void startVoice()}>{ending ? <Loader className="size-5 animate-spin" /> : <Mic className="size-5" />}</IconButton>
          </>
        )}
        {doing ? (
          <RoundSend title={tr('timers.stop')} onClick={stopChat}><Stop className="size-5" /></RoundSend>
        ) : (
          <RoundSend title={tr('aiPlayground.send')} disabled={nothing || ending || voice.state === 'asking'} onClick={() => void go()}><ArrowUp className="size-5" bold /></RoundSend>
        )}
      </div>
    </div>
  )
}

const RoundSend = ({ className, title, ...props }: React.ComponentProps<'button'> & { title: string }) => (
  <button type="button" title={title} aria-label={title} className={cn('flex size-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity disabled:opacity-25', className)} {...props} />
)

/** The text itself. Whoever and whatever is recognised in it is marked, as in facts. */
function Words({ onEnter }: { onEnter: () => void }) {
  const { doc } = useApp()
  const text = useChat((s) => s.draft.text), shown = useRef(text), editor = useRef<EditorHandle>(null)
  const [first] = useState(text), read = useDeferredValue(text)
  const links = useMemo(() => findIn(doc, read).filter((f) => f.ids.length).map((f): MarkLink => ({ words: f.words, at: f.from, ids: f.guess ? [] : f.ids, guess: !!f.guess, many: false })), [doc, read])
  const pic = usePics(doc, links)
  // changed from outside: it was sent, or is back because that did not work
  useEffect(() => {
    if (text === shown.current) return
    editor.current?.replace(0, shown.current.length, text)
    shown.current = text
  }, [text])
  return (
    <div className="relative">
      {!text && <span className="pointer-events-none absolute text-muted-foreground">{tr('chat.placeholder')}</span>}
      <FactEditor
        ref={editor}
        label={tr('common.message')}
        initial={first}
        marks={links.filter((l) => l.ids.length).map((l) => ({ from: l.at, to: l.at + l.words.length, look: lookOf(doc, l, pic) }))}
        autoFocus={!touch()}
        onFiles={addPictures}
        onChange={(t) => {
          shown.current = t
          setDraft({ text: t })
        }}
        onSelect={() => {}}
        onMark={() => {}}
        onEnter={onEnter}
        onEscape={() => {}}
      />
    </div>
  )
}

/** What the microphone hears right now, running to the left. */
const LiveWave = ({ wave }: { wave: number[] }) => (
  <span aria-hidden className="flex h-8 min-w-0 flex-1 items-center justify-end gap-0.5 overflow-hidden">
    {wave.map((x, i) => <Bar key={wave.length - i} loud={x} />)}
  </span>
)
const Bar = ({ loud, dim }: { loud: number; dim?: boolean }) => <span className={cn('w-0.75 shrink-0 rounded-full bg-foreground', dim && 'opacity-30')} style={{ height: `${Math.max(12, Math.min(1, loud) * 100)}%` }} />

/** A recording that goes along with what is sent. */
function ClipChip({ clip, onRemove }: { clip: Clip; onRemove: () => void }) {
  const audio = useRef<HTMLAudioElement>(null), [on, setOn] = useState(false), [part, setPart] = useState(0)
  return (
    <Attachment size="sm" className="flex-nowrap bg-muted/60">
      <AttachmentMedia className="w-8 bg-transparent">
        <IconButton title={on ? tr('common.pause') : tr('common.play')} className="text-foreground" onClick={() => (on ? audio.current?.pause() : void audio.current?.play())}>{on ? <Pause className="size-4.5" /> : <Play className="size-4.5" />}</IconButton>
      </AttachmentMedia>
      <span aria-hidden className="flex h-6 items-center gap-0.5">
        {clip.wave.map((x, i) => <Bar key={i} loud={x} dim={on && i / clip.wave.length > part} />)}
      </span>
      <AttachmentContent className="flex-none tabular-nums">{timeText(clip.seconds)}</AttachmentContent>
      <AttachmentActions className="pr-1">
        <AttachmentAction title={tr('common.remove-named', { name: tr('common.recording') })} onClick={onRemove}><X /></AttachmentAction>
      </AttachmentActions>
      <audio ref={audio} src={clip.url} onPlay={() => setOn(true)} onPause={() => setOn(false)} onEnded={() => setPart(0)} onTimeUpdate={(e) => setPart(e.currentTarget.currentTime / clip.seconds)} />
    </Attachment>
  )
}

/** A picture that goes along with what is sent. */
function PictureChip({ picture, onRemove }: { picture: Picked; onRemove: () => void }) {
  const [blank, setBlank] = useState(false)
  return (
    <span className="relative size-16 overflow-hidden rounded-xl bg-muted">
      {blank ? <ImageIcon className="absolute inset-0 m-auto size-6 text-muted-foreground" /> : <img src={picture.url} alt={picture.file.name} className="size-full object-cover" onError={() => setBlank(true)} />}
      <IconButton size="sm" className="absolute top-1 right-1 bg-black/55 text-white hover:bg-black/75 hover:text-white" title={tr('common.remove-named', { name: tr('common.photo') })} onClick={onRemove}><X className="size-4" /></IconButton>
    </span>
  )
}
