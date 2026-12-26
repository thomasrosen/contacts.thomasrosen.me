import { ArrowDownWideNarrow } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { askFacts, factRelevance, isOpen, isQuestion, liveFacts, narrowFacts } from '@/model/facts'
import { byRelevance, useUsageLoaded } from '@/model/usage'
import { useUi, type FactShow } from '@/state/ui'
import { Segmented } from '../calendar/segmented'
import { Group } from '../Grouped'
import { useFactEdit } from './FactEdit'
import { FactInput } from './FactInput'
import { FactsOffer } from './FactsOffer'
import { Chip, FactRow, useNewFact } from './parts'

const PAGE = 50
const SORTS = { new: 'Neueste', relevant: 'Relevanz' }

function SortButton() {
  const by = useUi((u) => u.factSort)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="-my-2 -mr-2 flex shrink-0 items-center gap-1 rounded-md p-2 text-xs font-medium text-muted-foreground transition hover:text-foreground" aria-label={`Sortiert nach ${SORTS[by]}`}>
        {SORTS[by]}
        <ArrowDownWideNarrow className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuRadioGroup value={by} onValueChange={(factSort: 'new' | 'relevant') => useUi.getState().set({ factSort })}>
          {(['new', 'relevant'] as const).map((v) => <DropdownMenuRadioItem key={v} value={v}>{SORTS[v]}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** All facts: writing one down, asking, and which are still to be connected. The things in them have a view of their own (TopicsView). */
export function FactsView() {
  const { doc, user, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 300 }), usage = useUsageLoaded()
  const [asked, setAsked] = useState('')
  const [typed, setTyped] = useState('')
  const [count, setCount] = useState(PAGE)
  const sort = useUi((u) => u.factSort), show = useUi((u) => u.factShow), edited = useFactEdit((s) => s.id)
  const add = useNewFact()
  // a question in the upper field is answered while it is typed
  const ask = isQuestion(typed) ? typed : asked || filter.query
  const answer = useMemo(
    () => (ask.trim() ? askFacts(doc, ask, user) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, ask, user, version],
  )
  const found = useMemo(() => {
    const all = narrowFacts(doc, answer?.facts ?? liveFacts(doc), filter.tokens)
    return sort === 'new' ? all : byRelevance(all, (f) => factRelevance(doc, f, user), () => '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, answer, filter.tokens, sort, user, version, usage])
  const open = found.filter(isOpen)
  // the one that is being connected does not leave while one is at it
  const facts = show === 'all' ? found : found.filter((f) => f.id === edited || isOpen(f) === (show === 'open'))
  const tabs: { value: FactShow; label: string }[] = [
    { value: 'all', label: `Alle ${found.length}` },
    { value: 'linked', label: `Verknüpft ${found.length - open.length}` },
    { value: 'open', label: `Offen ${open.length}` },
  ]
  return (
    <div className="absolute inset-0 bg-(--ground) pl-(--pane-l)">
      <div className="h-full overflow-y-auto overscroll-contain" style={{ paddingTop: 'calc(var(--toolbar-top) + 0.75rem)', paddingBottom: 'calc(var(--edge-b) + 5rem)' }}>
        <div className="mx-auto max-w-2xl">
          <Group>
            <FactInput placeholder="Fakt oder Frage, @ für Namen" onText={(text) => {
                setTyped(text)
                if (text) setAsked('')
              }}
              onSubmit={(draft) => (isQuestion(draft.text) ? setAsked(draft.text) : add(draft))} />
          </Group>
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
          {(found.length > 0 || answer) && (
            <Group title={asked || (answer ? 'Gefunden' : 'Fakten')} action={<SortButton />}>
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
