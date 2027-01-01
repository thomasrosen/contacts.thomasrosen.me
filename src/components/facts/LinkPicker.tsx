import { tr } from '@/i18n'
import { IconButton } from '@/components/IconButton'
import { ArrowLeft, Building, CalendarDays, Check, Lightbulb, MapPin, Plus, Unlink, User } from '@/components/icons'
import { useMemo, useState } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { createEvent } from '@/model/events'
import { findDates, onSameDay, plainDate, typedDate } from '@/model/factDates'
import { docTitle } from '@/model/documents'
import { mediaPage } from '@/model/facts'
import { library, want } from '@/model/mediaStore'
import { asPlace, factPlaceList } from '@/model/factPlaces'
import { nameRank, namesOf } from '@/model/fuzzy'
import { getThing, kindOf, liveThings, resolveWho, setVal } from '@/model/ops'
import { KIND } from '@/model/schema'
import { topicNames } from '@/model/topics'
import { matters } from '@/model/matters'
import { CalendarBelow, DateInput } from '../DateInput'
import { Button } from '../ui/button'
import { createNamed, type TagKind } from '../photo/things'
import { nameOf, subOf } from './marks'
import { MentionIcon } from './parts'

const LINKED: string[] = [KIND.person, KIND.org, KIND.place, KIND.event, KIND.task, KIND.topic]
const NEW: { kind: TagKind; label: string; icon: typeof MapPin }[] = [
  { kind: KIND.person, label: tr('common.person'), icon: User },
  { kind: KIND.org, label: tr('common.org'), icon: Building },
  { kind: KIND.place, label: tr('common.place'), icon: MapPin },
  { kind: KIND.topic, label: tr('common.thing'), icon: Lightbulb },
]

/** Everything a fact can be connected with, by name; of those that fit the same the most relevant first. */
export function findLinks(doc: Y.Doc, user: string, query: string, max = 8): string[] {
  if (!query.trim()) return []
  // older photos by their title
  if (query.trim().length > 2) want({ words: [query.trim()] }, 'link')
  const { of } = matters(doc, resolveWho(doc, user))
  const things = liveThings(doc)
    .flatMap(([id, t]) => {
      const kind = kindOf(t)
      // a thing that is only the name of a place is that place
      if (!LINKED.includes(kind) || asPlace(doc, id) !== id) return []
      const rank = nameRank(kind === KIND.topic ? topicNames(t) : kind === KIND.place ? [nameOf(doc, id)] : namesOf(t), query)
      return rank === null ? [] : [{ id, rank }]
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 40)
    .map((x) => ({ ...x, n: of(x.id) }))
  // files, by their title
  const media = [...library().live].flatMap((m) => {
    const rank = nameRank([docTitle(m)], query)
    return rank === null ? [] : [{ id: mediaPage(m.id), rank, n: of(m.id) }]
  })
  const places = factPlaceList(doc).flatMap((p) => {
    const rank = nameRank([p.name], query)
    return rank === null ? [] : [{ id: p.id, rank, n: p.uses }]
  })
  const best = <T extends { rank: number; n: number }>(all: T[]) => all.sort((a, b) => a.rank - b.rank || b.n - a.n)
  const all = best([...things, ...places, ...media]), first = all.slice(0, max)
  // the best files are always among them, however many people go by that name
  const left = max > 3 ? best(media).slice(0, 2).filter((x) => !first.includes(x)) : []
  return [...first.slice(0, max - left.length), ...left].map((x) => x.id)
}

const chip = 'flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-sm hover:bg-muted-foreground/20'

/** A day or a stretch of time: as it is, as somebody's date or an event of that day, or (`name`) for a new event. */
function DateChoice({ name, people, onPick, onEvent, onBack }: { name?: string; people: string[]; onPick: (id: string) => void; onEvent: (start: string, end: string) => void; onBack: () => void }) {
  const { doc } = useApp()
  const [start, setStart] = useState(''), [end, setEnd] = useState('')
  const there = start ? onSameDay(doc, start) : name === undefined ? findDates(doc, '', people, 6).map((d) => d.id) : []
  const wrong = !!end && end < start
  return (
    <div className="flex max-h-[min(22rem,var(--available-height))] flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b pr-3 pl-1">
        <IconButton title={tr('common.back')} onClick={onBack}>
          <ArrowLeft className="size-4" />
        </IconButton>
        <p className="min-w-0 truncate text-sm font-medium">{name === undefined ? tr('common.date') : tr('linkPicker.event-named', { name })}</p>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-3">
        <div className="grid grid-cols-[2.5rem_1fr] items-center gap-y-2.5 text-sm">
          <CalendarBelow className="contents">
            <span className="text-muted-foreground">{tr('linkPicker.on')}</span>
            <DateInput value={start} onChange={setStart} />
          </CalendarBelow>
          <CalendarBelow className="contents">
            <span className="text-muted-foreground">{tr('common.to')}</span>
            <DateInput value={end} onChange={setEnd} />
          </CalendarBelow>
        </div>
        <Button className="mt-3 w-full rounded-full" disabled={!start || wrong} onClick={() => (name === undefined ? onPick(plainDate(start, end)) : onEvent(start, end))}>
          {name === undefined ? tr('common.connect') : tr('linkPicker.event-create')}
        </Button>
        {there.length > 0 && <p className="pt-3 pb-1 text-xs text-muted-foreground">{start ? tr('linkPicker.on-this-day') : tr('linkPicker.known-dates')}</p>}
        {there.map((id) => (
          <button key={id} className="-mx-1 flex w-full items-center gap-2.5 rounded-lg px-1 py-1.5 text-left hover:bg-muted" onClick={() => onPick(id)}>
            <MentionIcon id={id} size={28} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{nameOf(doc, id)}</span>
              <span className="block truncate text-xs text-muted-foreground">{subOf(doc, id)}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Choosing who or what words mean: search, the most likely ones, or something new. */
export function LinkPicker({ words, ids, many, likely, people = [], linked, typed, onChange, onRemove, onCreate }: {
  words: string
  ids: string[]
  many?: boolean
  likely: () => string[]
  /** who is named in the fact: their dates come first */
  people?: string[]
  /** it is connected with something, which can be taken away */
  linked: boolean
  /** a name that is being typed in the sentence itself: no field for it here */
  typed?: string
  /** `done`: nothing more is chosen */
  onChange: (ids: string[], done: boolean) => void
  onRemove: () => void
  /** something new was added for it */
  onCreate?: (id: string) => void
}) {
  const { doc, user } = useApp()
  const [query, setQuery] = useState('')
  const q = typed ?? query
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const first = useMemo(() => [...new Set([...ids, ...(words ? findDates(doc, words, people).map((d) => d.id) : []), ...findLinks(doc, user, words, 4), ...likely()])].slice(0, 7), [words])
  const [dating, setDating] = useState<'date' | 'event' | ''>('')
  const day = typed === undefined ? typedDate(q) : undefined
  const list = !q.trim() ? first : typed !== undefined ? findLinks(doc, user, q) : [...new Set([...(day ? [day.id, ...onSameDay(doc, day.start)] : []), ...findLinks(doc, user, q), ...findDates(doc, q, people).map((d) => d.id)])]
  const pick = (id: string, more: boolean) => (more ? onChange(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id], false) : onChange([id], true))
  const name = (q || words).trim()
  const create = (kind: TagKind) => {
    const id = createNamed(doc, user, kind, name)
    onCreate?.(id)
    pick(id, !!many)
  }
  if (dating)
    return (
      <DateChoice
        name={dating === 'event' ? name : undefined}
        people={people}
        onBack={() => setDating('')}
        onPick={(id) => pick(id, false)}
        onEvent={(start, end) => {
          const id = createEvent(doc, user, undefined, { start, end })
          setVal(doc, user, getThing(doc, id)!, 'title', name)
          onCreate?.(id)
          pick(id, false)
        }}
      />
    )
  return (
    <div className="flex max-h-[min(22rem,var(--available-height))] flex-col">
      {typed === undefined && (
        <input
          className="h-11 shrink-0 border-b bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground md:text-sm"
          placeholder={words ? tr('linkPicker.link-words', { words }) : tr('common.connect')}
          aria-label={tr('common.search')}
          enterKeyHint="done"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && list[0] && q.trim() && pick(list[0], !!many)}
        />
      )}
      <div className="min-h-0 overflow-y-auto overscroll-contain p-1">
        {list.map((id, i) => {
          const on = ids.includes(id), sub = subOf(doc, id)
          return (
            <div key={id} className={cn('flex items-center rounded-lg hover:bg-muted', typed !== undefined && i === 0 && 'bg-muted')}>
              <button className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left" onMouseDown={(e) => typed !== undefined && e.preventDefault()} onClick={() => pick(id, !!many)}>
                <MentionIcon id={id} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{nameOf(doc, id)}</span>
                  {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
                </span>
                {on && <Check className="size-4 shrink-0" />}
              </button>
              {/* somebody else as well, where words that sound like one mean several */}
              {!many && !on && ids.length > 0 && kindOf(getThing(doc, id)) === KIND.person && (
                <IconButton className="mr-1" title={tr('linkPicker.also-link')} onClick={() => pick(id, true)}>
                  <Plus className="size-4" />
                </IconButton>
              )}
            </div>
          )
        })}
        {/* typed in the sentence: only for names nobody has yet */}
        {(typed === undefined || (!!name && !list.length)) && (
          <div className="px-2 pt-2 pb-1.5">
            {name && <p className="truncate pb-1.5 text-xs text-muted-foreground">{tr('common.create-named', { name })}</p>}
            <div className="flex flex-wrap gap-1.5">
              {name && NEW.map(({ kind, label, icon: Icon }) => (
                <button key={kind} className={chip} onClick={() => create(kind)}>
                  <Icon className="size-3.5 text-muted-foreground" /> {label}
                </button>
              ))}
              {name && (
                <button className={chip} onClick={() => setDating('event')}>
                  <CalendarDays className="size-3.5 text-muted-foreground" /> {tr('common.event')}
                </button>
              )}
              <button className={chip} onClick={() => setDating('date')}>
                <CalendarDays className="size-3.5 text-muted-foreground" /> {tr('common.date')}
              </button>
            </div>
          </div>
        )}
      </div>
      {linked && (
        <button className="flex shrink-0 items-center gap-2.5 border-t px-3 py-2.5 text-left text-sm hover:bg-muted" onClick={onRemove}>
          <Unlink className="size-4 text-muted-foreground" /> {tr('linkPicker.do-not-link')}
        </button>
      )}
    </div>
  )
}
