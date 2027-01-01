import { ThingSign } from '@/components/AreaPicker'
import { tr } from '@/i18n'
import { IconButton } from '@/components/IconButton'
import { Check, Plus, Search, X } from '@/components/icons'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { likelyFor } from '@/model/factOrder'
import { draftOf, linkWords, moveDraft, readDraft, saveFact, suggestionsOf, type Draft, type Fact } from '@/model/facts'
import { numbersOf } from '@/model/factNumbers'
import { getThing, kindOf, nextTo } from '@/model/ops'
import { KIND } from '@/model/schema'
import { appleGreen } from '../Grouped'
import { createNamed } from '../photo/things'
import type { EditorHandle } from './FactEditor'
import { findLinks, LinkPicker } from './LinkPicker'
import { atEndOf, factTextClass, isAsked, linksIn, lookOf, lookOfWhen, nameOf, notHeld, signOf, usePics, type MarkLink } from './marks'
import { MentionIcon } from './parts'

const load = () => import('./FactEditor')
const FactEditor = lazy(() => load().then((m) => ({ default: m.FactEditor })))
/** Fetched in the background, so that the first one opens without a wait. */
export const loadFactEditor = () => void load()

/** The fact that is open for changes; `focus`: its text at once (else only its connections were asked for); `apart`: in a window of its own (FactWindow). */
export const useFactEdit = create<{ id: string; focus: boolean; apart: boolean }>(() => ({ id: '', focus: false, apart: false }))
export const editFact = (id: string, focus = false, apart = false) => useFactEdit.setState({ id, focus, apart })

/** Somebody or something to choose. */
function Choice({ id, on, onClick }: { id: string; on?: boolean; onClick: () => void }) {
  const { doc } = useApp()
  return (
    <button aria-pressed={!!on} className={cn('flex max-w-full items-center gap-1.5 rounded-full py-1 pr-3 pl-1 text-sm transition-colors', on ? 'bg-foreground text-background' : 'bg-muted hover:bg-muted-foreground/20')} onClick={onClick}>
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
      <PopoverTrigger className={cn('flex h-[30px] items-center justify-center gap-1.5 rounded-full bg-muted text-sm text-muted-foreground hover:bg-muted-foreground/20', label ? 'px-3' : 'w-[30px]')} aria-label={label ?? tr('common.search')}>
        <Search className="size-3.5" /> {label}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-0 p-0">
        {children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  )
}

const Ask = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
  <div className="py-2 pr-3 pl-(--fact-l,0.75rem)">
    <p className="pb-1.5 text-xs text-muted-foreground">{title}</p>
    <div className="flex flex-wrap gap-1.5">{children}</div>
  </div>
)

type Popup = { from: number; to: number; /** a name typed after an @ */ typed?: string }

/** A fact while it is changed: the sentence at the same place as before, below it who and what is meant. */
export function FactEdit({ fact, focus, aside, onClose }: { fact: Fact; focus: boolean; /** as in `FactRow` */ aside?: ReactNode; onClose: () => void }) {
  const { doc, user } = useApp()
  const [draft, setDraft] = useState<Draft>(() => draftOf(doc, fact))
  const [popup, setPopup] = useState<Popup | null>(null)
  const editor = useRef<EditorHandle>(null), row = useRef<HTMLDivElement>(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reading = useMemo(() => readDraft(doc, fact.by, draft, fact), [doc, draft, fact.id])
  const links = useMemo(() => linksIn(reading), [reading])
  // asked for here: they stay, so that what was chosen can be seen and changed
  const [asked, setAsked] = useState<string[]>([])
  const asks = links.filter((l) => isAsked(l) || asked.includes(l.words))
  const news = asks.filter((l) => !asked.includes(l.words)).map((l) => l.words)
  if (news.length) setAsked([...asked, ...news])
  const pic = usePics(doc, links)
  // the numbers it had when it was opened, so that nothing moves
  const [numbers] = useState(() => numbersOf(fact, suggestionsOf(doc, fact)))
  useEffect(() => void row.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), [])

  const spanOf = (l: MarkLink) => ({ from: l.at, to: l.at + l.words.length })
  const when = reading.when && !links.some((l) => l.at < reading.when!.to && l.at + l.words.length > reading.when!.from) ? reading.when : undefined
  const set = (span: { from: number; to: number }, ids: string[], many?: boolean, ask?: boolean) => {
    if (ids.length || !ask) setDraft((d) => linkWords(d, span, ids, { ...(many ? { many } : {}), ...(ask ? { ask } : {}) }))
    // nobody chosen is a question again
    else setDraft((d) => ({ ...d, fixed: d.fixed.filter((f) => f.from !== span.from) }))
  }
  /** The fact becomes the source of what is added for it. */
  const made = (id: string) => setDraft((d) => ({ ...d, made: [...(d.made ?? []), id] }))
  const toggle = (l: MarkLink, id: string) => {
    // the likely ones were only a proposal
    const now = l.guess && !l.many ? [] : l.ids
    set(spanOf(l), l.many ? (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]) : [id], l.many, true)
  }
  const named = links.flatMap((l) => (l.guess ? [] : l.ids)).filter((id) => getThing(doc, id))
  const linked = links.some((l) => l.ids.length || l.thing) || draft.on.length > 0
  const at = popup && links.find((l) => l.at < popup.to && l.at + l.words.length > popup.from)
  const save = () => {
    if (!draft.text.trim()) return
    saveFact(doc, user, fact, draft)
    onClose()
  }
  const take = (ids: string[], done: boolean) => {
    if (!popup) return
    if (popup.typed !== undefined) {
      const id = ids.at(-1)!, words = nameOf(doc, id), from = popup.from
      editor.current?.replace(from, popup.to, `${words} `)
      setDraft((d) => linkWords(d, { from, to: from + words.length }, [id]))
      setPopup(null)
      return
    }
    const people = ids.some((id) => kindOf(getThing(doc, id)) === KIND.person)
    set(popup, ids, (at?.many || ids.length > 1) && people, !!at && isAsked(at))
    if (done) setPopup(null)
  }
  const enter = () => {
    const first = popup?.typed ? findLinks(doc, user, popup.typed)[0] : undefined
    if (first) take([first], true)
    else save()
  }
  const text = <p className={factTextClass}>{draft.text}</p>
  return (
    <div ref={row} className="scroll-m-24" data-fact-edit>
      <div className="flex items-start gap-3 pt-2.5 pr-2 pl-(--fact-l,0.75rem)">
        <div className={cn('min-w-0 flex-1', factTextClass)}>
          <Suspense fallback={text}>
            <FactEditor
              ref={editor}
              initial={draft.text}
              autoFocus={focus}
              marks={[...links.map((l) => ({ ...spanOf(l), look: lookOf(doc, l, pic), sign: signOf(l, numbers.ofLink(l)) })), ...(when ? [{ from: when.from, to: when.to, look: lookOfWhen(when, draft.text.slice(when.from, when.to)) }] : [])]}
              onChange={(next, move, caret) => {
                setDraft((d) => moveDraft(d, next, move))
                const typed = /(?:^|\s)@((?:[\p{L}\p{N}][\p{L}\p{N} -]{0,30})?)$/u.exec(next.slice(0, caret))?.[1]
                setPopup(typed !== undefined ? { from: caret - typed.length - 1, to: caret, typed } : null)
              }}
              onSelect={setPopup}
              onMark={(from) => {
                const l = links.find((x) => x.at === from)
                if (l) setPopup(spanOf(l))
              }}
              onEnter={enter}
              onEscape={() => (popup ? setPopup(null) : onClose())}
            />
          </Suspense>
        </div>
        {/* the same sign as in the row, so that the sentence keeps its width */}
        {aside}
        <span className={atEndOf(aside)}>
          <ThingSign thing={fact.t} />
          <IconButton size="sm" className={notHeld} title={tr('common.cancel')} onClick={onClose}>
            <X className="size-4" />
          </IconButton>
        </span>
      </div>
      <Popover open={!!popup} onOpenChange={(open) => !open && setPopup(null)}>
        <PopoverContent align="start" side="bottom" sideOffset={6} initialFocus={false} finalFocus={false} className="w-72 gap-0 p-0" anchor={popup ? { getBoundingClientRect: () => editor.current?.rect(popup.from, popup.to) ?? new DOMRect() } : undefined}>
          {popup && (
            <LinkPicker
              key={popup.typed === undefined ? `${popup.from}-${popup.to}` : 'typed'}
              words={popup.typed ?? (at ? at.words : draft.text.slice(popup.from, popup.to))}
              typed={popup.typed}
              ids={at?.guess ? [] : (at?.ids ?? [])}
              many={at?.many}
              likely={() => (popup.typed === '' ? likelyFor(doc, user, '', reading) : at && isAsked(at) ? likelyFor(doc, user, at.words, reading) : [])}
              linked={!!at && popup.typed === undefined}
              onChange={take}
              onCreate={made}
              people={named}
              onRemove={() => {
                setDraft((d) => linkWords(d, at ? spanOf(at) : popup, []))
                setPopup(null)
              }}
            />
          )}
        </PopoverContent>
      </Popover>
      <div className="max-w-2xl pt-1 pb-2">
        {asks.map((l) => {
          const likely = [...new Set([...l.ids, ...likelyFor(doc, user, l.words, reading)])].slice(0, Math.max(5, l.ids.length))
          return (
            <Ask key={l.at} title={<>{l.many ? tr('factEdit.who-are') : l.kind && l.kind !== 'person' ? tr('factEdit.what-is') : tr('factEdit.who-is')} „{l.words}“?</>}>
              {l.kind && l.name && (
                <button
                  className="flex h-[30px] items-center gap-1.5 rounded-full bg-muted px-3 text-sm hover:bg-muted-foreground/20"
                  onClick={() => {
                    const id = nextTo(doc, [fact.id], () => createNamed(doc, user, l.kind!, l.name!))
                    made(id)
                    toggle(l, id)
                  }}
                >
                  <Plus className="size-3.5" /> {{ person: tr('common.person-new'), org: tr('common.org-new'), place: tr('common.place-new') }[l.kind]}
                </button>
              )}
              {likely.map((id) => <Choice key={id} id={id} on={!l.guess && l.ids.includes(id)} onClick={() => toggle(l, id)} />)}
              <SearchChip>
                {(close) => (
                  <LinkPicker
                    words={l.words}
                    ids={l.guess ? [] : l.ids}
                    many={l.many}
                    likely={() => []}
                    onCreate={made}
              people={named}
                    linked
                    onChange={(ids, done) => {
                      set(spanOf(l), ids, l.many, true)
                      if (done) close()
                    }}
                    onRemove={() => {
                      setAsked(asked.filter((w) => w !== l.words))
                      setDraft((d) => linkWords(d, spanOf(l), []))
                      close()
                    }}
                  />
                )}
              </SearchChip>
            </Ask>
          )
        })}
        <Ask title={linked || asks.length ? tr('factEdit.also-linked') : tr('factEdit.about-whom')}>
          {draft.on.map((id) => (
            <span key={id} className="flex max-w-full items-center gap-1.5 rounded-full bg-muted py-1 pr-1 pl-1 text-sm">
              <MentionIcon id={id} size={22} />
              <span className="truncate">{nameOf(doc, id)}</span>
              <IconButton size="sm" title={tr('common.remove-named', { name: nameOf(doc, id) })} onClick={() => setDraft({ ...draft, on: draft.on.filter((x) => x !== id) })}>
                <X className="size-3.5" />
              </IconButton>
            </span>
          ))}
          {!linked && !asks.length && likelyFor(doc, user, '', reading).map((id) => <Choice key={id} id={id} onClick={() => setDraft({ ...draft, on: [id] })} />)}
          <SearchChip label={tr('common.connect')}>
            {(close) => (
              <LinkPicker
                words=""
                ids={[]}
                likely={() => likelyFor(doc, user, '', reading)}
                linked={false}
                onRemove={close}
                onCreate={made}
              people={named}
                onChange={([id]) => {
                  setDraft((d) => ({ ...d, on: [...new Set([...d.on, id])] }))
                  close()
                }}
              />
            )}
          </SearchChip>
        </Ask>
        <div className="flex justify-end gap-2 px-3 pt-1">
          {/* where it does not stand next to the sentence */}
          <button className="hidden h-8 items-center rounded-full bg-muted px-3.5 text-sm font-medium pointer-coarse:[&:not([data-slot=dialog-content]_*)]:flex" onClick={onClose}>
            {tr('common.cancel')}
          </button>
          <button className={cn('flex h-8 items-center gap-1.5 rounded-full pr-3.5 pl-3 text-sm font-medium', appleGreen, !draft.text.trim() && 'opacity-30')} onClick={save}>
            <Check className="size-4" bold /> {tr('common.done')}
          </button>
        </div>
      </div>
    </div>
  )
}
