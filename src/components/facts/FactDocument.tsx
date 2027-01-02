import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, Plus, Search } from '@/components/icons'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { useFactsBeingRead } from '@/model/factAi'
import { numbersOf } from '@/model/factNumbers'
import { likelyFor } from '@/model/factOrder'
import { draftOf, linkWords, liveFacts, pagesOf, saveFact, sourceFor, suggestionsOf, type Draft, type Fact } from '@/model/facts'
import { factPages, readWritten, writeSource } from '@/model/factText'
import type { Media } from '@/model/media'
import { mayPatch, mediaOf, useMediaVersion } from '@/model/mediaStore'
import { getThing, nextTo } from '@/model/ops'
import { Sources } from '../Sources'
import { FootRow, footChip, LinkedChip, TextFoot, WrittenBy } from '../doc/TextFoot'
import { TextEditor, type TextEditorProps, type TextHandle } from '../doc/TextEditor'
import { useReadOnly } from '../Grouped'
import { createNamed } from '../photo/things'
import { LinkPicker } from './LinkPicker'
import { isAsked, linksIn, lookOf, lookOfWhen, nameOf, signOf, usePics, type MarkLink, type TextMark } from './marks'
import { MentionIcon, SuggestionRow } from './parts'

/*
 * A fact as the document it is: written in like every other text. What the app reads in the sentence
 * stands in it right away, and below it who is meant, what it says that is not in the address book
 * yet, and what else it is linked with.
 *
 * What is written goes into the text of the document (mediaText.ts). The fact in the address book says
 * the same a moment later: this page carries it over by itself (writeSource), so that it also works
 * offline; the server does the same for texts that were written elsewhere (src/server/facts.ts).
 */

/** So long after the last letter the fact is changed: an AI reads every sentence anew. */
const QUIET = 1500

/** Somebody or something to choose. */
function Choice({ id, on, onClick }: { id: string; on?: boolean; onClick: () => void }) {
  const { doc } = useApp()
  return (
    <button aria-pressed={!!on} className={cn(footChip, 'pr-3 pl-1 transition-colors', on ? 'bg-foreground text-background' : 'hover:bg-muted-foreground/20')} onClick={onClick}>
      <MentionIcon id={id} size={22} />
      <span className="truncate">{nameOf(doc, id)}</span>
      {on && <Check className="-mr-1 size-3.5 shrink-0" />}
    </button>
  )
}

function SearchChip({ label, children }: { label?: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn(footChip, 'justify-center text-muted-foreground hover:bg-muted-foreground/20', label ? 'px-3' : 'w-[30px]')} aria-label={label ?? tr('common.search')}>
        {label ? <Plus className="size-3.5" /> : <Search className="size-3.5" />} {label}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-0 p-0">
        {children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  )
}

export function FactDocument({ m, side, ...text }: { m: Media; /** in the side pane */ side?: boolean } & Pick<TextEditorProps, 'onMark' | 'autoFocus' | 'placeholder'>) {
  const { doc, user } = useApp(), may = !useReadOnly() && !m.deletedAt && mayPatch(m)
  useDocVersion(doc, { throttleMs: 150 })
  const media = useMediaVersion(), reading = useFactsBeingRead((s) => s.ids.includes(m.id))
  const factNow = useCallback(() => liveFacts(doc).find((f) => f.id === m.id), [doc, m.id]), fact = factNow()
  const editor = useRef<TextHandle>(null), [source, setSource] = useState<string>()
  // what the text says, and what it said when the fact last said the same
  const now = useRef<string>(undefined), same = useRef<string>(undefined), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const carry = useCallback(() => {
    clearTimeout(timer.current)
    const f = factNow(), said = now.current
    if (!f || said === undefined || said === same.current) return
    if (writeSource(doc, user, f, same.current ?? said, said, factPages(doc, f), mediaOf)) same.current = said
  }, [doc, user, factNow])
  useEffect(() => carry, [carry])
  const onText = (said: string, own: boolean) => {
    // from elsewhere: whoever wrote it carried it over, or the server does
    if (!own && now.current === same.current) same.current = said
    now.current = said
    setSource(said)
    if (!own) return
    clearTimeout(timer.current)
    timer.current = setTimeout(carry, QUIET)
  }
  /** Changes what the fact says besides its words. */
  const settle = (change: (d: Draft, f: Fact) => Draft) => {
    const f = factNow()
    if (f) saveFact(doc, user, f, change(draftOf(doc, f), f), false)
  }

  const read = useMemo(
    () => (fact && source !== undefined ? readWritten(doc, fact, source, mediaOf) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, fact, source, media],
  )
  const links = useMemo(() => (read ? linksIn(read.reading) : []), [read]), pic = usePics(doc, links)
  const suggestions = fact && may ? suggestionsOf(doc, fact) : [], numbers = fact && numbersOf(fact, suggestions)
  // asked for here: they stay, so that what was chosen can be seen and changed
  const [asked, setAsked] = useState<string[]>([])
  const asks = may ? links.filter((l) => isAsked(l) || asked.includes(l.words)) : [], news = asks.filter((l) => !asked.includes(l.words)).map((l) => l.words)
  if (news.length) setAsked([...asked, ...new Set(news)])

  const spanOf = (l: MarkLink) => ({ from: l.at, to: l.at + l.words.length })
  const marks = links.flatMap((l): TextMark[] => {
    const at = read!.place(spanOf(l)), sign = signOf(l, numbers?.ofLink(l))
    if (!at) return []
    // whom a mention means is drawn by the text itself
    if (at.mention) return sign ? [{ ...at, words: l.words, ids: l.ids, sign }] : []
    return [{ ...at, words: l.words, ids: l.ids, look: lookOf(doc, l, pic), sign, asked: may && isAsked(l), many: l.many }]
  })
  const when = read?.reading.when, whenAt = when && !links.some((l) => l.at < when.to && l.at + l.words.length > when.from) ? read.place(when) : undefined
  if (when && whenAt && !whenAt.mention) {
    const words = read.text.slice(when.from, when.to)
    marks.push({ ...whenAt, words, ids: [], look: lookOfWhen(when, words), day: when.start || when.end })
  }

  /** Nobody is meant by these words, as long as they stand there. */
  const nobody = (words: string, near: number) => {
    carry()
    settle((d, f) => {
      const l = f.links.filter((x) => x.words === words).sort((a, b) => Math.abs(a.at - near) - Math.abs(b.at - near))[0]
      return l ? linkWords(d, spanOf(l), []) : d
    })
  }
  const link = (l: MarkLink, ids: string[]) => {
    const at = read?.place(spanOf(l))
    if (!at) return
    carry()
    editor.current?.link(at, ids, l.words)
    if (ids.length) return carry()
    // nobody chosen is a question again
    settle((d) => ({ ...d, fixed: d.fixed.filter((s) => d.text.slice(s.from, s.to) !== l.words || (s.ids.join() !== l.ids.join())) }))
    same.current = now.current
  }
  const toggle = (l: MarkLink, id: string) => {
    // the likely ones were only a proposal
    const ids = l.guess && !l.many ? [] : l.ids
    link(l, l.many ? (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]) : [id])
  }
  const made = (id: string) => sourceFor(doc, user, { fact: m.id }, [id])
  const likely = (words: string) => (read ? likelyFor(doc, user, words, read.reading) : [])
  const named = links.flatMap((l) => (l.guess ? [] : l.ids)).filter((id) => getThing(doc, id))
  const on = fact ? pagesOf(fact) : [], linked = links.some((l) => l.ids.length || l.thing || l.name) || on.length > 0
  const setOn = (ids: string[]) => (carry(), settle((d) => ({ ...d, on: ids })))
  return (
    <>
      <div className={cn(!side && '[--text-min:3rem]')}>
        <TextEditor {...text} ref={editor} id={m.id} plain={side} marks={marks} onText={onText} onMade={made} likelyFor={likely} onLinked={(own) => (own ? nobody(own.words, own.from) : carry())} />
      </div>
      {fact && read && (
        <TextFoot side={side}>
          {asks.map((l) => (
            <FootRow key={`${l.at}:${l.words}`} title={<>{l.many ? tr('factEdit.who-are') : l.kind && l.kind !== 'person' ? tr('factEdit.what-is') : tr('factEdit.who-is')} „{l.words}“?</>}>
              {l.kind && l.name && (
                <button
                  className={cn(footChip, 'px-3 hover:bg-muted-foreground/20')}
                  onClick={() => {
                    const id = nextTo(doc, [fact.id], () => createNamed(doc, user, l.kind!, l.name!))
                    made(id)
                    toggle(l, id)
                  }}
                >
                  <Plus className="size-3.5" /> {{ person: tr('common.person-new'), org: tr('common.org-new'), place: tr('common.place-new') }[l.kind]}
                </button>
              )}
              {[...new Set([...l.ids, ...likely(l.words)])].slice(0, Math.max(5, l.ids.length)).map((id) => <Choice key={id} id={id} on={!l.guess && l.ids.includes(id)} onClick={() => toggle(l, id)} />)}
              <SearchChip>
                {(close) => (
                  <LinkPicker
                    words={l.words}
                    ids={l.guess ? [] : l.ids}
                    many={l.many}
                    likely={() => []}
                    people={named}
                    linked
                    onCreate={made}
                    onChange={(ids, done) => {
                      link(l, ids)
                      if (done) close()
                    }}
                    onRemove={() => {
                      setAsked(asked.filter((w) => w !== l.words))
                      const at = read.place(spanOf(l))
                      if (at?.mention) (editor.current?.link(at, [], l.words), carry())
                      nobody(l.words, l.at)
                      close()
                    }}
                  />
                )}
              </SearchChip>
            </FootRow>
          ))}
          {suggestions.length > 0 && <div className="max-w-2xl space-y-1.5">{suggestions.map((s) => <SuggestionRow key={s.key} s={s} numbers={numbers} />)}</div>}
          {(may || on.length > 0) && (
            <FootRow title={linked || asks.length ? tr('common.belongs-to') : tr('factEdit.about-whom')}>
              {on.map((id) => <LinkedChip key={id} id={id} onRemove={may ? () => setOn(on.filter((x) => x !== id)) : undefined} />)}
              {!linked && !asks.length && likely('').map((id) => <Choice key={id} id={id} onClick={() => setOn([id])} />)}
              {may && (
                <SearchChip label={tr('common.connect')}>
                  {(close) => <LinkPicker words="" ids={[]} likely={() => likely('')} people={named} linked={false} onRemove={close} onCreate={made} onChange={([id]) => (setOn([...new Set([...on, id])]), close())} />}
                </SearchChip>
              )}
            </FootRow>
          )}
          <Sources of={fact.t} />
          <WrittenBy m={m} at={fact.at} by={fact.by} changed={fact.changed} doing={reading ? tr('factParts.reading') : undefined} />
        </TextFoot>
      )}
    </>
  )
}
