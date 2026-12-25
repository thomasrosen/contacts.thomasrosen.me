import { CalendarDays, Ellipsis, Lightbulb, MapPin } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp, type Selection } from '@/context'
import { cn } from '@/lib/utils'
import { changeFact, chooseMention, dismissSuggestion, STANCE_GROUPS, whoMaybe, type Fact, type Mention, type Suggestion } from '@/model/facts'
import { displayName, getThing, kindOf, setVal, softDeleteThing, whoName } from '@/model/ops'
import { formatPartialDate, parseDateParts } from '@/model/period'
import { KIND } from '@/model/schema'
import { ThingAvatar } from '../ThingAvatar'
import { Button } from '../ui/button'
import { FactInput } from './FactInput'

/** Where something named in a fact opens. */
export const selectionOf = (kind: string, id: string): Selection =>
  kind === KIND.topic ? { kind: 'topic', id } : kind === KIND.event ? { kind: 'event', id } : kind === KIND.place ? { kind: 'place', id } : { kind: 'things', ids: [id] }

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

const markClass = 'rounded font-medium underline decoration-foreground/25 underline-offset-3 hover:decoration-foreground'

function OpenMention({ fact, mention }: { fact: Fact; mention: Mention }) {
  const { doc, user } = useApp()
  const ids = whoMaybe(doc, mention.words)
  if (!ids.length) return mention.words
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="rounded bg-amber-500/15 px-1 font-medium" title="Wer ist gemeint?">
        {mention.words}?
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        {ids.map((id) => (
          <DropdownMenuItem key={id} onClick={() => chooseMention(doc, user, fact, mention.propId, id)}>
            <MentionIcon id={id} size={24} /> {displayName(getThing(doc, id))}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The sentence, with everything named in it to open. */
export function FactText({ fact }: { fact: Fact }) {
  const { doc, select } = useApp()
  const out: ReactNode[] = []
  let pos = 0
  // in the order of the sentence; the same words twice are found one after the other
  for (const m of fact.mentions) {
    const at = m.words ? fact.text.indexOf(m.words, pos) : -1
    if (at < 0) continue
    out.push(fact.text.slice(pos, at))
    pos = at + m.words.length
    out.push(
      m.id ? (
        <button key={m.propId} className={markClass} title={displayName(getThing(doc, m.id))} onClick={() => select(selectionOf(kindOf(getThing(doc, m.id)), m.id))}>
          {m.words}
        </button>
      ) : (
        <OpenMention key={m.propId} fact={fact} mention={m} />
      ),
    )
  }
  return <>{[...out, fact.text.slice(pos)]}</>
}

const dateText = (s: string) => (s ? formatPartialDate(parseDateParts(s)) : '')
function whenText({ start, end }: Fact) {
  if (start && start === end) return dateText(start)
  return start && end ? `${dateText(start)} – ${dateText(end)}` : start ? `seit ${dateText(start)}` : end ? `bis ${dateText(end)}` : ''
}

export function FactRow({ fact }: { fact: Fact }) {
  const { doc, user } = useApp()
  const [editing, setEditing] = useState(false)
  if (editing)
    return (
      <FactInput
        placeholder="Fakt"
        initial={fact.text}
        autoFocus
        onCancel={() => setEditing(false)}
        onSubmit={(text, picked) => {
          changeFact(doc, user, fact, text, picked)
          setEditing(false)
        }}
      />
    )
  const sub = [whenText(fact), fact.by !== user && whoName(doc, fact.by)].filter(Boolean).join(' · ')
  return (
    <div className="flex items-start gap-2 py-2 pr-2 pl-3">
      <div className="min-w-0 flex-1 text-sm">
        <p className="leading-6 text-pretty">
          <FactText fact={fact} />
        </p>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted" title="Mehr" aria-label="Mehr">
          <Ellipsis className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem onClick={() => setEditing(true)}>Bearbeiten</DropdownMenuItem>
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
