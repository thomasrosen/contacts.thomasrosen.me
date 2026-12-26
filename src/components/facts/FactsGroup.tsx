import { tr } from '@/i18n'
import { ChevronRight } from '@/components/icons'
import { useMemo, useState } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { suggestionsOf } from '@/model/facts'
import { sortedFactsOf } from '@/model/factOrder'
import { addToken, EMPTY_FILTER } from '@/model/filter'
import { getThing, kindOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { useUsageLoaded } from '@/model/usage'
import { useUi } from '@/state/ui'
import { Group } from '../Grouped'
import { FactSortButton } from '../SortButton'
import { FactInput } from './FactInput'
import { useFactEdit } from './FactEdit'
import { FactRow, useNewFact } from './parts'

const FIRST = 5
const SEARCHED: string[] = [KIND.person, KIND.org, KIND.place, KIND.event, KIND.topic]

/** Writing a fact down on the page of somebody or something, and those that matter most now; the others are in the list of all. */
export function FactsSection({ on }: { /** its id; two of them: what is about both */ on: string[] }) {
  const { doc, user } = useApp()
  const { add, fresh, onTop } = useNewFact(), edited = useFactEdit((s) => s.id), sort = useUi((u) => u.factOrder)
  const version = useDocVersion(doc, { throttleMs: 150 }), usage = useUsageLoaded()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const facts = useMemo(() => sortedFactsOf(doc, on, sort, user), [doc, on.join(), sort, user, version, usage])
  const [all, setAll] = useState(false)
  const first = all ? Infinity : FIRST + fresh.length
  const shown = onTop(facts).filter((f, i) => i < first || f.id === edited || suggestionsOf(doc, f).length > 0)
  return (
    <>
      <div className="mx-6 mb-1 flex items-center justify-between gap-3">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{tr('common.facts')}</h3>
        {facts.length > 1 && <FactSortButton />}
      </div>
      <FactInput placeholder={tr('common.fact-add')} onSubmit={(d) => add({ ...d, on })} />
      {facts.length > 0 && (
        <Group>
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
              <span className="flex-1">{tr('common.show-all-n-short', { n: facts.length })}</span>
              <ChevronRight className="size-4" />
            </button>
          )}
        </Group>
      )}
    </>
  )
}
