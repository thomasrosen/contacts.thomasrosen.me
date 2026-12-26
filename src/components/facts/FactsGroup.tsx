import { ChevronRight } from '@/components/icons'
import { useMemo, useState, type ReactNode } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { factsOf, opinionsOf, STANCE_GROUPS, suggestionsOf, type Opinion } from '@/model/facts'
import { sortedFactsOf } from '@/model/factOrder'
import { addToken, EMPTY_FILTER } from '@/model/filter'
import { displayName, getThing, kindOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { useUsageLoaded } from '@/model/usage'
import { useUi } from '@/state/ui'
import { Group } from '../Grouped'
import { FactSortButton } from '../SortButton'
import { ThingAvatar } from '../ThingAvatar'
import { FactInput } from './FactInput'
import { useFactEdit } from './FactEdit'
import { Chip, FactRow, SuggestionRow, useNewFact } from './parts'

const FIRST = 5
const SEARCHED: string[] = [KIND.person, KIND.org, KIND.place, KIND.event, KIND.topic]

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

/** Writing a fact down on the page of somebody or something, and those that matter most now; the others are in the list of all. */
export function FactsSection({ on, children }: { /** its id; two of them: what is about both */ on: string[]; /** above the facts */ children?: ReactNode }) {
  const { doc, user } = useApp()
  const { add, fresh, onTop } = useNewFact(), edited = useFactEdit((s) => s.id), sort = useUi((u) => u.factOrder)
  const version = useDocVersion(doc, { throttleMs: 150 }), usage = useUsageLoaded()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const facts = useMemo(() => sortedFactsOf(doc, on, sort, user), [doc, on.join(), sort, user, version, usage])
  const [all, setAll] = useState(false)
  const first = all ? Infinity : FIRST + fresh.length
  const shown = onTop(facts).filter((f, i) => i < first || f.id === edited)
  return (
    <>
      <div className="mx-6 mb-1 flex items-center justify-between gap-3">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Fakten</h3>
        {facts.length > 1 && <FactSortButton />}
      </div>
      <FactInput placeholder="Fakt hinzufügen" onSubmit={(d) => add({ ...d, on })} />
      {(facts.length > 0 || children) && (
        <Group>
          {children}
          {shown.map((f) => <FactRow key={f.id} fact={f} on={on} />)}
          {facts.length > shown.length && (
            <button
              className="flex w-full items-center px-3 py-2.5 text-left text-sm text-muted-foreground hover:bg-muted/50"
              onClick={() => {
                // the list of all can only be narrowed down to what has a name to search for
                if (on.length > 1 || !SEARCHED.includes(kindOf(getThing(doc, on[0])))) return setAll(true)
                const u = useUi.getState()
                u.set({ factShow: 'all' })
                u.go({ view: 'facts', filter: addToken(EMPTY_FILTER, { k: 'thing', id: on[0] }) })
              }}
            >
              <span className="flex-1">Alle {facts.length} zeigen</span>
              <ChevronRight className="size-4" />
            </button>
          )}
        </Group>
      )}
    </>
  )
}

/** The facts about a person, an organisation, a place or an event, and a line for a new one. An event also shows what its guests like and don't. */
export function FactsGroup({ id, guests = [] }: { id: string; /** who is at the event */ guests?: string[] }) {
  const { doc } = useApp()
  useDocVersion(doc, { throttleMs: 150 })
  const kind = kindOf(getThing(doc, id))
  const opinions = kind === KIND.event ? [...new Set(guests)].flatMap((g) => opinionsOf(doc, g)).filter((o) => o.stance !== 'can' && o.stance !== 'wish') : opinionsOf(doc, id)
  const suggestions = factsOf(doc, id).flatMap((f) => (f.about.includes(id) ? suggestionsOf(doc, f) : []))
  return (
    <>
      <FactsSection on={[id]}>
        {kind !== KIND.event && opinions.length > 0 && <Opinions list={opinions} />}
        {suggestions.map((s) => <SuggestionRow key={s.fact.id + s.key} s={s} />)}
      </FactsSection>
      {kind === KIND.event && opinions.length > 0 && (
        <Group title="Vorlieben der Gäste">
          <Opinions list={opinions} people />
        </Group>
      )}
    </>
  )
}
