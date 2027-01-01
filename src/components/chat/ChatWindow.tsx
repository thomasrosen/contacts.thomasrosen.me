import { useEffect, useRef } from 'react'
import { AddComment, FileText, Loader, Mic, X } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Button } from '@/components/ui/button'
import { Marker, MarkerContent, MarkerIcon } from '@/components/ui/marker'
import { useApp } from '@/context'
import { tr, type Key } from '@/i18n'
import { cn } from '@/lib/utils'
import { leaveChat, newChat, retryChat, send, useChat, type Doing, type Line } from '@/model/chat'
import type { Plan } from '@/model/chatTools'
import { mediaPage } from '@/model/facts'
import { getThing, kindOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { selectionOf } from '@/state/ui'
import { MentionIcon, KindIcon } from '../facts/parts'
import { nameOf, subOf } from '../facts/marks'
import { appleGreen, Group } from '../Grouped'
import { ListRow, RowLine, RowText } from '../ListRow'
import { Markdown } from '../Markdown'
import { Notice } from '../Notice'
import { showPhoto } from '../photo/open'
import { RoundButton, SheetDialog, SheetHeader } from '../SheetDialog'
import { ChatField } from './ChatField'
import { stopVoice, useVoice } from './voice'

const DOING: Record<Exclude<Doing, ''>, Key> = { storing: 'chat.storing', thinking: 'chat.thinking', looking: 'chat.looking', writing: 'chat.writing' }
const WRONG: Record<(Line & { kind: 'error' })['reason'], Key> = { offline: 'transfer.offline', unavailable: 'chat.unavailable', limit: 'chat.limit', failed: 'chat.failed', refused: 'chat.refused' }

/** Tells it, and it is entered: a small conversation in a window (model/chat.ts). */
export function ChatWindow({ onClose }: { onClose: () => void }) {
  const { compact, selection } = useApp()
  const { lines, doing } = useChat(), voice = useVoice()
  const end = useRef<HTMLDivElement>(null)
  const close = () => {
    void stopVoice(true)
    leaveChat()
    onClose()
  }
  // something in it was opened: it stands behind this window
  const opened = useRef(selection)
  useEffect(() => {
    if (opened.current !== selection) close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection])
  // newer browsers give a promise back, which is no way to end an effect
  useEffect(() => void end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }), [lines, doing])
  return (
    <SheetDialog foot label={tr('chat.title')} className="h-auto max-h-[min(860px,var(--free-h))] sm:max-w-xl" onOpenChange={(open) => !open && close()}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SheetHeader
          help="chat"
          left={<RoundButton title={tr('common.close')} onClick={close}><X /></RoundButton>}
          title={tr('chat.title')}
          right={lines.length > 0 && <RoundButton title={tr('chat.new')} onClick={newChat}><AddComment /></RoundButton>}
        />
        <div className={cn('min-h-0 overflow-y-auto overscroll-contain', compact && 'flex-1')}>
          {!lines.length && <p className="px-7 pt-1 pb-5 text-sm text-muted-foreground">{tr('chat.about')}</p>}
          <div className="grid gap-4 px-4 pb-4 empty:hidden">
            {lines.map((l) => <ChatLine key={l.id} line={l} onClose={close} />)}
            {doing && (
              <Marker role="status" className="px-2">
                <MarkerIcon><Loader className="animate-spin" /></MarkerIcon>
                <MarkerContent>{tr(DOING[doing])}</MarkerContent>
              </Marker>
            )}
          </div>
          <div ref={end} />
        </div>
        <div className="px-3 pb-3">
          {voice.error && <Notice className="mb-2">{tr(voice.error === 'microphone' ? 'docAdd.no-microphone' : 'chat.no-words')}</Notice>}
          <ChatField />
        </div>
      </div>
    </SheetDialog>
  )
}

/** One entry of the conversation. */
export function ChatLine({ line: l, onClose }: { line: Line; /** a photo or recording in it is opened */ onClose: () => void }) {
  const { doc, user, select } = useApp()
  const last = useChat((s) => s.asked && s.lines.at(-1)?.id === l.id)
  const text = (s: string) => <p className="px-2 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap"><Markdown text={s} /></p>
  if (l.kind === 'claude') return text(l.text)
  if (l.kind === 'me') {
    const open = (id: string) => (onClose(), showPhoto(id))
    return (
      <Bubble align="end" variant="outline" className="justify-self-end">
        {(l.clips.length > 0 || l.pictures.length > 0) && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {l.pictures.map((id) => <button key={id} title={tr('common.photo-open')} onClick={() => open(id)}><MentionIcon id={mediaPage(id)} size={56} /></button>)}
            {l.clips.map((id) => <Button key={id} variant="outline" size="sm" onClick={() => open(id)}><Mic /> {tr('common.recording')}</Button>)}
          </div>
        )}
        {l.text && <BubbleContent className="rounded-2xl whitespace-pre-wrap"><Markdown text={l.text} /></BubbleContent>}
      </Bubble>
    )
  }
  if (l.kind === 'plan')
    return (
      <div className="grid gap-3">
        {text(l.plan.text)}
        <PlanCard plan={l.plan} />
        {l.plan.questions?.map((q) => <div key={q}>{text(q)}</div>)}
        {last && <Button size="lg" className={cn('justify-self-start rounded-full px-5', appleGreen)} onClick={() => void send(doc, user, tr('chat.yes'))}>{tr('chat.enter')}</Button>}
      </div>
    )
  if (l.kind === 'done')
    return (
      <div className="-mx-3 -mb-4">
        <Group title={tr('chat.done')}>
          {l.ids.map((id) => (
            <ListRow key={id} onClick={() => select(selectionOf(kindOf(getThing(doc, id)), id))}>
              <MentionIcon id={id} size={32} />
              <RowText title={nameOf(doc, id)} sub={subOf(doc, id)} />
            </ListRow>
          ))}
        </Group>
      </div>
    )
  return (
    <div className="grid justify-items-start gap-2">
      <Notice>{tr(WRONG[l.reason])}</Notice>
      {l.reason !== 'refused' && <Button variant="outline" size="sm" onClick={() => void retryChat()}>{tr('common.retry')}</Button>}
    </div>
  )
}

const KINDS: Record<Plan['items'][number]['kind'], string> = { person: KIND.person, organisation: KIND.org, event: KIND.event, task: KIND.task, place: KIND.place, fact: KIND.fact, thing: KIND.topic, document: '' }
/** What was found and would be entered. */
function PlanCard({ plan }: { plan: Plan }) {
  const { doc } = useApp()
  if (!plan.items.length) return null
  return (
    <div className="-mx-3 -mb-4">
      <Group>
        {plan.items.map((i, n) => {
          const known = i.id && getThing(doc, i.id) ? i.id : ''
          return (
            <div key={n} className="flex items-start gap-3 px-3 py-2">
              {known ? <MentionIcon id={known} size={32} /> : i.kind === 'document' ? <span className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground"><FileText className="size-4.5" /></span> : <KindIcon kind={KINDS[i.kind]} size={32} />}
              <RowText wrap title={i.name}>
                {i.details.map((d) => <RowLine wrap key={d}>{d}</RowLine>)}
              </RowText>
              {!known && <Badge className="mt-0.5 bg-[#34C759]/15 text-[#248A3D] dark:text-[#30D158]">{tr('chat.is-new')}</Badge>}
            </div>
          )
        })}
      </Group>
    </div>
  )
}
