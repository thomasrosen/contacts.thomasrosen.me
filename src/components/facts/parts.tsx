import { CalendarDays, Ellipsis, Lightbulb, Link2, MapPin } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { createFact, dismissSuggestion, isOpen, liveFacts, pagesOf, STANCE_GROUPS, type Draft, type Fact, type Suggestion } from '@/model/facts'
import { displayName, getThing, kindOf, setVal, softDeleteThing, whoName } from '@/model/ops'
import { formatPartialDate, parseDateParts } from '@/model/period'
import { KIND } from '@/model/schema'
import { ThingAvatar } from '../ThingAvatar'
import { selectionOf } from '@/state/ui'
import { fmtTime } from '../Fields'
import { Button } from '../ui/button'
import { editFact, FactEdit, loadFactEditor, useFactEdit } from './FactEdit'
import { factTextClass, isAsked, lookOf, nameOf, usePics, type MarkLink } from './marks'

export function MentionIcon({ id, size }: { id: string; size: number }) {
  const { doc } = useApp()
  const t = getThing(doc, id), kind = kindOf(t)
  if (kind === KIND.person || kind === KIND.org) return <ThingAvatar thing={t} size={size} mark={false} />
  const Icon = kind === KIND.event ? CalendarDays : kind === KIND.place ? MapPin : Lightbulb
  return (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground" style={{ width: size, height: size }}>
      <Icon style={{ width: size * 0.55, height: size * 0.55 }} />
    </span>
  )
}

/** Something named in facts, to open it. */
export function Chip({ id, children }: { id: string; /** right of the name */ children?: ReactNode }) {
  const { doc, select } = useApp()
  const t = getThing(doc, id), kind = kindOf(t)
  return (
    <button className="flex max-w-full items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-sm hover:bg-muted-foreground/20" onClick={() => select(selectionOf(kind, id))}>
      {kind !== KIND.topic && <span className="-ml-2 flex"><MentionIcon id={id} size={20} /></span>}
      <span className="truncate">{displayName(t)}</span>
      {children}
    </button>
  )
}

/** Words that are connected: opens whom they mean, or asks who that is. */
function Mark({ fact, link, pic }: { fact: Fact; link: MarkLink; pic: ReturnType<typeof usePics> }) {
  const { doc, select } = useApp()
  const look = lookOf(doc, link, pic)
  const open = (id: string) => select(selectionOf(kindOf(getThing(doc, id)), id))
  // no real button: that would not break over two lines as the words around it do
  const mark = (onClick?: () => void) => (
    <span
      role="button"
      tabIndex={0}
      className={look.className}
      title={look.title}
      style={look.style}
      {...look.data}
      onClick={onClick}
      onKeyDown={onClick && ((e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick()))}
    >
      {link.words}
    </span>
  )
  if (isAsked(link)) return mark(() => editFact(fact.id))
  if (link.ids.length < 2) return mark(() => open(link.ids[0]))
  return (
    <DropdownMenu>
      <DropdownMenuTrigger nativeButton={false} render={mark()} />
      <DropdownMenuContent className="w-60">
        {link.ids.map((id) => (
          <DropdownMenuItem key={id} onClick={() => open(id)}>
            <MentionIcon id={id} size={24} /> {nameOf(doc, id)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The sentence, with everything named in it to open. */
export function FactText({ fact }: { fact: Fact }) {
  const { doc } = useApp()
  const pic = usePics(doc, fact.links)
  const out: ReactNode[] = []
  let pos = 0
  for (const l of fact.links) {
    if (!l.words || l.at < pos) continue
    out.push(fact.text.slice(pos, l.at), <Mark key={l.at} fact={fact} link={l} pic={pic} />)
    pos = l.at + l.words.length
  }
  return <>{[...out, fact.text.slice(pos)]}</>
}

/** Adds a fact; where it is not clear who is meant, it opens to say so. */
export function useNewFact() {
  const { doc, user } = useApp()
  return (draft: Draft) => {
    const id = createFact(doc, user, { draft })
    const fact = liveFacts(doc).find((f) => f.id === id)
    if (fact && isOpen(fact)) editFact(id)
  }
}

const dateText = (s: string) => (s ? formatPartialDate(parseDateParts(s)) : '')
function whenText({ start, end }: Fact) {
  if (start && start === end) return dateText(start)
  return start && end ? `${dateText(start)} – ${dateText(end)}` : start ? `seit ${dateText(start)}` : end ? `bis ${dateText(end)}` : ''
}

/** `on`: the page it is shown on, which needs not be named again. */
export function FactRow({ fact, on }: { fact: Fact; on?: string }) {
  const { doc, user, select } = useApp()
  const editing = useFactEdit((s) => s.id === fact.id), focus = useFactEdit((s) => s.focus)
  useEffect(loadFactEditor, [])
  if (editing) return <FactEdit fact={fact} focus={focus} onClose={() => editFact('')} />
  const pages = pagesOf(fact).filter((id) => id !== on)
  const sub = [whenText(fact), fact.by !== user && whoName(doc, fact.by)].filter(Boolean).join(' · ')
  const loose = !fact.links.some((l) => l.words) && !fact.about.length && !pagesOf(fact).length
  return (
    <div className="flex items-start gap-2 py-2 pr-2 pl-3">
      <div className="min-w-0 flex-1">
        <p className={factTextClass}>
          <FactText fact={fact} />
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {loose && (
            <button className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-800 hover:bg-amber-500/25 dark:text-amber-300" onClick={() => editFact(fact.id)}>
              <Link2 className="size-3" /> Verknüpfen
            </button>
          )}
          {pages.map((id) => (
            <button key={id} className="flex max-w-full items-center gap-1 hover:text-foreground" onClick={() => select(selectionOf(kindOf(getThing(doc, id)), id))}>
              <MentionIcon id={id} size={16} />
              <span className="truncate">{nameOf(doc, id)}</span>
            </button>
          ))}
          {sub && <span>{sub}</span>}
          <time className="text-[10px] tabular-nums opacity-55" dateTime={new Date(fact.at).toISOString()}>
            {fmtTime(fact.at)}
          </time>
        </div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted" title="Mehr" aria-label="Mehr">
          <Ellipsis className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem onClick={() => editFact(fact.id, true)}>Bearbeiten</DropdownMenuItem>
          <DropdownMenuSeparator />
          {STANCE_GROUPS.map((s) => (
            <DropdownMenuCheckboxItem
              key={s.key}
              checked={fact.stance === s.key}
              onCheckedChange={(on) =>
                doc.transact(() => {
                  setVal(doc, user, fact.t, 'stance', on ? s.key : '')
                  setVal(doc, user, fact.t, 'read', 'hand')
                })
              }
            >
              {s.label}
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => softDeleteThing(doc, user, fact.id)}>
            Löschen
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** What a fact would fill in elsewhere, to say yes or no to. */
export function SuggestionRow({ s, className }: { s: Suggestion; className?: string }) {
  const { doc, user, select } = useApp()
  const value = /^[\d-]+$/.test(s.value) ? dateText(s.value) : s.value
  return (
    <div className={cn('flex items-center gap-2 py-2 pr-2 pl-3 text-sm', className)}>
      <p className="min-w-0 flex-1">
        <span className="text-muted-foreground">{s.label}: </span>
        <span className="font-medium">{value}</span>
      </p>
      <Button size="sm" variant="secondary" className="rounded-full" onClick={() => dismissSuggestion(doc, user, s)}>
        Nein
      </Button>
      <Button size="sm" className="rounded-full" onClick={() => (s.pair ? select({ kind: 'pair', a: s.pair[0], b: s.pair[1] }) : s.accept(user))}>
        Ja
      </Button>
    </div>
  )
}
