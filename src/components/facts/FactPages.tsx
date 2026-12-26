import { useMemo, useState } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { askFacts, createFact, factsOf, isQuestion, liveFacts, STANCE_GROUPS, topics, type Fact } from '@/model/facts'
import { displayName, getThing, val } from '@/model/ops'
import { Group } from '../Grouped'
import { titleClass } from '../Columns'
import { FactInput } from './FactInput'
import { Chip, FactRow } from './parts'

const PAGE = 50

/** All facts: writing one down, asking, and the things they are about. */
export function FactsView() {
  const { doc, user, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 300 })
  const [asked, setAsked] = useState('')
  const [typed, setTyped] = useState('')
  const [count, setCount] = useState(PAGE)
  // a question in the upper field is answered while it is typed
  const ask = isQuestion(typed) ? typed : asked || filter.query
  const answer = useMemo(
    () => (ask.trim() ? askFacts(doc, ask, user) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, ask, user, version],
  )
  const facts = answer?.facts ?? liveFacts(doc)
  const things = topics(doc)
  return (
    <div className="absolute inset-0 bg-(--ground) pl-(--pane-l)">
      <div className="h-full overflow-y-auto overscroll-contain" style={{ paddingTop: 'calc(var(--toolbar-top) + 0.75rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}>
        <div className="mx-auto max-w-2xl">
          <Group>
            <FactInput placeholder="Fakt oder Frage, @ für Namen" onText={(text) => {
                setTyped(text)
                if (text) setAsked('')
              }}
              onSubmit={(text, picked) => (isQuestion(text) ? setAsked(text) : createFact(doc, user, { text, picked }))} />
          </Group>
          {answer && answer.people.length > 0 && (
            <Group title="Personen">
              <div className="flex flex-wrap gap-1.5 p-3">
                {answer.people.map((p) => <Chip key={p} id={p} />)}
              </div>
            </Group>
          )}
          {!answer && things.length > 0 && (
            <Group title="Dinge">
              <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto p-3">
                {things.map((t) => (
                  <Chip key={t.id} id={t.id}>
                    {t.count > 1 && <span className="text-xs text-muted-foreground tabular-nums">{t.count}</span>}
                  </Chip>
                ))}
              </div>
            </Group>
          )}
          {(facts.length > 0 || answer) && (
            <Group title={asked || (answer ? 'Gefunden' : 'Fakten')}>
              {facts.slice(0, count).map((f) => <FactRow key={f.id} fact={f} />)}
              {!facts.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">Nichts gefunden</p>}
              {facts.length > count && (
                <button className="w-full px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted/50" onClick={() => setCount(count + PAGE)}>
                  Mehr zeigen
                </button>
              )}
            </Group>
          )}
        </div>
      </div>
    </div>
  )
}

/** One thing: who thinks what of it. */
export function TopicPage({ id }: { id: string }) {
  const { doc, user } = useApp()
  useDocVersion(doc, { throttleMs: 150 })
  const t = getThing(doc, id)
  const facts = factsOf(doc, id)
  const broader = val(t, 'broader')
  const stanceIn = (f: Fact) => f.mentions.find((m) => m.id === id)?.stance || f.stance
  return (
    <div className="pb-8">
      <div className="flex flex-col items-center gap-2 px-4 pt-4 pb-5 text-center">
        <h2 className={titleClass}>{displayName(t)}</h2>
        {broader && <Chip id={broader} />}
      </div>
      {STANCE_GROUPS.map(({ key, label }) => {
        const who = [...new Set(facts.filter((f) => stanceIn(f) === key).flatMap((f) => f.about))]
        return (
          who.length > 0 && (
            <Group key={key} title={label}>
              <div className="flex flex-wrap gap-1.5 p-3">
                {who.map((w) => <Chip key={w} id={w} />)}
              </div>
            </Group>
          )
        )
      })}
      <Group title="Fakten">
        {facts.map((f) => <FactRow key={f.id} fact={f} />)}
        <FactInput placeholder="Fakt hinzufügen" onSubmit={(text, picked) => createFact(doc, user, { text, about: [id], picked })} />
      </Group>
    </div>
  )
}
