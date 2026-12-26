import { useMemo, useState } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { sortFacts } from '@/model/factOrder'
import { askFacts, isOpen, liveFacts, narrowFacts } from '@/model/facts'
import { useUsageLoaded } from '@/model/usage'
import { useUi, type FactShow } from '@/state/ui'
import { Segmented } from '../calendar/segmented'
import { Group } from '../Grouped'
import { FactSortButton } from '../SortButton'
import { useFactEdit } from './FactEdit'
import { FactInput } from './FactInput'
import { FactsOffer } from './FactsOffer'
import { Chip, FactRow, useNewFact } from './parts'

const PAGE = 50

/** All facts: writing one down, asking, and which are still to be connected. The things in them have a view of their own (TopicsView). */
export function FactsView() {
  const { doc, user, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 300 }), usage = useUsageLoaded()
  const [count, setCount] = useState(PAGE)
  const sort = useUi((u) => u.factOrder), show = useUi((u) => u.factShow), edited = useFactEdit((s) => s.id)
  const { add, onTop } = useNewFact()
  // the upper field only adds; searching and asking is what the search is for
  const ask = filter.query
  // what was just added can be seen, whatever the list is narrowed down to; until that is changed
  const place = JSON.stringify([ask, filter.tokens, show])
  const [sent, setSent] = useState({ id: '', place: '' })
  const answer = useMemo(
    () => (ask.trim() ? askFacts(doc, ask, user) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, ask, user, version],
  )
  const found = useMemo(() => {
    const all = narrowFacts(doc, answer?.facts ?? liveFacts(doc), filter.tokens)
    // narrowed down to somebody, it is the same order as on their page
    const page = filter.tokens.length === 1 && filter.tokens[0].k === 'thing' ? filter.tokens[0].id : ''
    return sortFacts(doc, all, sort, user, page)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, answer, filter.tokens, sort, user, version, usage])
  const open = found.filter(isOpen)
  // the one that is being connected does not leave while one is at it
  const listed = onTop(show === 'all' ? found : found.filter((f) => f.id === edited || isOpen(f) === (show === 'open')))
  const added = sent.place === place && !listed.some((f) => f.id === sent.id) ? liveFacts(doc).filter((f) => f.id === sent.id) : []
  const facts = [...added, ...listed]
  const tabs: { value: FactShow; label: string }[] = [
    { value: 'all', label: `Alle ${found.length}` },
    { value: 'linked', label: `Verknüpft ${found.length - open.length}` },
    { value: 'open', label: `Offen ${open.length}` },
  ]
  return (
    <div className="absolute inset-0 bg-(--ground) pl-(--pane-l)">
      <div className="h-full overflow-y-auto overscroll-contain" style={{ paddingTop: 'calc(var(--toolbar-top) + 0.75rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}>
        <div className="mx-auto max-w-2xl">
          <h3 className="mx-6 mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">Fakt hinzufügen</h3>
          <FactInput placeholder="Neuer Fakt, @ für Namen" onSubmit={(draft) => setSent({ id: add(draft), place })} />
          <FactsOffer />
          {answer && answer.people.length > 0 && (
            <Group title="Personen">
              <div className="flex flex-wrap gap-1.5 p-3">
                {answer.people.map((p) => <Chip key={p} id={p} />)}
              </div>
            </Group>
          )}
          {found.length > 0 && (
            <div className="mx-3 mb-4">
              <Segmented label="Welche Fakten" value={show} options={tabs} onChange={(factShow) => useUi.getState().set({ factShow })} className="bg-foreground/[0.06]" />
            </div>
          )}
          {(facts.length > 0 || found.length > 0 || answer) && (
            <Group title={answer ? 'Gefunden' : 'Fakten'} action={<FactSortButton />}>
              {facts.filter((f, i) => i < count || f.id === edited).map((f) => <FactRow key={f.id} fact={f} />)}
              {!facts.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">{found.length && show === 'open' ? 'Alles verknüpft' : 'Nichts gefunden'}</p>}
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
