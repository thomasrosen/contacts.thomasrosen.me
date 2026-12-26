import { IconButton } from '@/components/IconButton'
import { Building, Check, Lightbulb, MapPin, Plus, Unlink, User } from '@/components/icons'
import { useMemo, useState } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { nameRank, namesOf } from '@/model/fuzzy'
import { getThing, kindOf, liveThings } from '@/model/ops'
import { KIND } from '@/model/schema'
import { topicNames } from '@/model/topics'
import { relevance } from '@/model/usage'
import { createNamed, thingSub, type TagKind } from '../photo/things'
import { nameOf } from './marks'
import { MentionIcon } from './parts'

const LINKED: string[] = [KIND.person, KIND.org, KIND.place, KIND.event, KIND.topic]
const NEW: { kind: TagKind; label: string; icon: typeof MapPin }[] = [
  { kind: KIND.person, label: 'Person', icon: User },
  { kind: KIND.org, label: 'Organisation', icon: Building },
  { kind: KIND.place, label: 'Ort', icon: MapPin },
  { kind: KIND.topic, label: 'Ding', icon: Lightbulb },
]

/** Everything a fact can be connected with, by name; of those that fit the same the most relevant first. */
export function findLinks(doc: Y.Doc, user: string, query: string, max = 8): string[] {
  if (!query.trim()) return []
  return liveThings(doc)
    .flatMap(([id, t]) => {
      const kind = kindOf(t)
      if (!LINKED.includes(kind)) return []
      const rank = nameRank(kind === KIND.topic ? topicNames(t) : kind === KIND.place ? [nameOf(doc, id)] : namesOf(t), query)
      return rank === null ? [] : [{ id, rank }]
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 40)
    .map((x) => ({ ...x, n: relevance(doc, x.id, user) }))
    .sort((a, b) => a.rank - b.rank || b.n - a.n)
    .slice(0, max)
    .map((x) => x.id)
}

/** Choosing who or what words mean: search, the most likely ones, or something new. */
export function LinkPicker({ words, ids, many, likely, linked, typed, onChange, onRemove, onCreate }: {
  words: string
  ids: string[]
  many?: boolean
  likely: () => string[]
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
  const first = useMemo(() => [...new Set([...ids, ...findLinks(doc, user, words, 4), ...likely()])].slice(0, 7), [words])
  const list = q.trim() ? findLinks(doc, user, q) : first
  const pick = (id: string, more: boolean) => (more ? onChange(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id], false) : onChange([id], true))
  const name = (q || words).trim()
  const create = (kind: TagKind) => {
    const id = createNamed(doc, user, kind, name)
    onCreate?.(id)
    pick(id, !!many)
  }
  return (
    <div className="flex max-h-[min(22rem,var(--available-height))] flex-col">
      {typed === undefined && (
        <input
          className="h-11 shrink-0 border-b bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground md:text-sm"
          placeholder={words ? `„${words}“ verknüpfen` : 'Verknüpfen'}
          aria-label="Suchen"
          enterKeyHint="done"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && list[0] && q.trim() && pick(list[0], !!many)}
        />
      )}
      <div className="min-h-0 overflow-y-auto overscroll-contain p-1">
        {list.map((id, i) => {
          const on = ids.includes(id), sub = thingSub(doc, id)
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
                <IconButton className="mr-1" title="Auch verknüpfen" onClick={() => pick(id, true)}>
                  <Plus className="size-4" />
                </IconButton>
              )}
            </div>
          )
        })}
        {name && typed === undefined && (
          <div className="px-2 pt-2 pb-1.5">
            <p className="truncate pb-1.5 text-xs text-muted-foreground">„{name}“ neu anlegen</p>
            <div className="flex flex-wrap gap-1.5">
              {NEW.map(({ kind, label, icon: Icon }) => (
                <button key={kind} className="flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-sm hover:bg-muted-foreground/20" onClick={() => create(kind)}>
                  <Icon className="size-3.5 text-muted-foreground" /> {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {linked && (
        <button className="flex shrink-0 items-center gap-2.5 border-t px-3 py-2.5 text-left text-sm hover:bg-muted" onClick={onRemove}>
          <Unlink className="size-4 text-muted-foreground" /> Nicht verknüpfen
        </button>
      )}
    </div>
  )
}
