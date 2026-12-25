import { useState } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { eventPeople } from '@/model/events'
import { createFact, factsOf, opinionsOf, STANCE_GROUPS, suggestionsOf, type Opinion } from '@/model/facts'
import { displayName, getThing, kindOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { Group } from '../Grouped'
import { ThingAvatar } from '../ThingAvatar'
import { FactInput } from './FactInput'
import { Chip, FactRow, SuggestionRow } from './parts'

const FIRST = 4

/** What they like, don't like, wish for …: one line per attitude. people: also shows whose it is. */
function Opinions({ list, people }: { list: Opinion[]; people?: boolean }) {
  const { doc } = useApp()
  return STANCE_GROUPS.map(({ key, label }) => {
    const byThing = new Map<string, Set<string>>()
    for (const o of list) if (o.stance === key) byThing.set(o.id, (byThing.get(o.id) ?? new Set()).add(o.who))
    if (!byThing.size) return null
    return (
      <div key={key} className="flex items-start gap-3 px-3 py-2">
        <p className="w-24 shrink-0 py-1.5 text-xs text-muted-foreground">{label}</p>
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {[...byThing].sort((a, b) => b[1].size - a[1].size).map(([id, who]) => (
            <Chip key={id} id={id}>
              {people && (
                <span className="-mr-2 flex -space-x-1.5" title={[...who].map((w) => displayName(getThing(doc, w))).join(', ')}>
                  {[...who].slice(0, 5).map((w) => <ThingAvatar key={w} thing={getThing(doc, w)} size={20} mark={false} />)}
                </span>
              )}
            </Chip>
          ))}
        </div>
      </div>
    )
  })
}

/** The facts about a person, an organisation, a place or an event, and a line for a new one. An event also shows what its guests like and don't. */
export function FactsGroup({ id }: { id: string }) {
  const { doc, user } = useApp()
  useDocVersion(doc, { throttleMs: 150 })
  const [all, setAll] = useState(false)
  const t = getThing(doc, id), kind = kindOf(t)
  const facts = factsOf(doc, id)
  const guests = kind === KIND.event ? [...new Set((['host', 'guest'] as const).flatMap((r) => eventPeople(doc, t!, r).map((p) => p.id)))] : []
  const opinions = kind === KIND.event ? guests.flatMap((g) => opinionsOf(doc, g)).filter((o) => o.stance !== 'can' && o.stance !== 'wish') : opinionsOf(doc, id)
  const suggestions = facts.flatMap((f) => (f.about.includes(id) ? suggestionsOf(doc, f) : []))
  const shown = all ? facts : facts.slice(0, FIRST)
  return (
    <>
      <Group title="Fakten">
        <FactInput placeholder="Fakt hinzufügen" onSubmit={(text, picked) => createFact(doc, user, { text, about: [id], picked })} />
        {kind !== KIND.event && opinions.length > 0 && <Opinions list={opinions} />}
        {suggestions.map((s) => <SuggestionRow key={s.fact.id + s.key} s={s} />)}
        {shown.map((f) => <FactRow key={f.id} fact={f} />)}
        {facts.length > FIRST && (
          <button className="w-full px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted/50" onClick={() => setAll(!all)}>
            {all ? 'Weniger' : `Alle ${facts.length} zeigen`}
          </button>
        )}
      </Group>
      {kind === KIND.event && opinions.length > 0 && (
        <Group title="Vorlieben der Gäste">
          <Opinions list={opinions} people />
        </Group>
      )}
    </>
  )
}
