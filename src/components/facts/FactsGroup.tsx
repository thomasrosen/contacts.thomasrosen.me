import { tr } from '@/i18n'
import { ChevronRight } from '@/components/icons'
import { useMemo, useState } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { idsIn, isOpen, suggestionsOf, type Fact } from '@/model/facts'
import { aboutName } from '@/model/listFind'
import { gridSortOf, sortedFactsOf } from '@/model/factOrder'
import { addToken, EMPTY_FILTER } from '@/model/filter'
import { getThing, kindOf } from '@/model/ops'
import { KIND } from '@/model/schema'
import { useUsageLoaded } from '@/model/usage'
import { setLook, useUi } from '@/state/ui'
import { Group, useReadOnly } from '../Grouped'
import { useListFind } from '../ListFind'
import { FactSortButton } from '../SortButton'
import { FactInput } from './FactInput'
import { useFactEdit } from './FactEdit'
import { FactRow, useNewFact } from './parts'
import { HelpButton } from '../Help'

const FIRST = 5
/** What the facts can be narrowed down by, when they name it. */
const NAMED: string[] = [KIND.person, KIND.org, KIND.place, KIND.topic]
const SEARCHED: string[] = [KIND.person, KIND.org, KIND.place, KIND.event, KIND.topic]

/** Writing a fact down on the page of somebody or something, and those that matter most now; the others are in the list of all. */
export function FactsSection({ on }: { /** its id; two of them: what is about both */ on: string[] }) {
  const { doc, user } = useApp(), read = useReadOnly()
  const { add, fresh, onTop } = useNewFact(), edited = useFactEdit((s) => s.id), sort = useUi((u) => u.factOrder)
  const version = useDocVersion(doc, { throttleMs: 150 }), usage = useUsageLoaded()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const facts = useMemo(() => sortedFactsOf(doc, on, sort, user), [doc, on.join(), sort, user, version, usage])
  const [all, setAll] = useState(false)
  const about = (f: Fact) => ({ text: f.text, facets: [{ of: 'state', ...(isOpen(f) ? { key: 'open', label: tr('facts.open') } : { key: 'linked', label: tr('facts.linked') }) }, ...[...new Set(idsIn(f))].filter((id) => !on.includes(id) && NAMED.includes(kindOf(getThing(doc, id)))).map((id) => aboutName(doc, id))] })
  const find = useListFind(onTop(facts), about, 2)
  const first = all || find.finding ? Infinity : FIRST + fresh.length
  const shown = find.shown.filter((f, i) => i < first || f.id === edited || suggestionsOf(doc, f).length > 0)
  return (
    <>
      <div className="mx-6 mb-1 flex items-center justify-between gap-3">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{tr('common.facts')}</h3>
        <span className="flex shrink-0 items-center gap-2">
          {facts.length > 1 && <><FactSortButton />{find.button}</>}
          {!read && <HelpButton id="facts" size="sm" />}
        </span>
      </div>
      {/* one field at a time */}
      {find.open ? <div className="mx-3">{find.field}</div> : <FactInput placeholder={tr('common.fact-add')} onSubmit={(d) => add({ ...d, on })} />}
      {facts.length > 0 && (
        <Group>
          {shown.map((f) => <FactRow key={f.id} fact={f} on={on} />)}
          {find.finding && !shown.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('common.nothing-found')}</p>}
          {!find.finding && facts.length > shown.length && (
            <button
              className="flex w-full items-center px-3 py-2.5 text-left text-sm text-muted-foreground hover:bg-muted/50"
              onClick={() => {
                // the list of all can only be narrowed down to what has a name to search for
                if (on.length > 1 || !SEARCHED.includes(kindOf(getThing(doc, on[0])))) return setAll(true)
                const u = useUi.getState()
                u.set({ factShow: 'all' })
                // in the same order as here
                setLook('facts', { sort: gridSortOf(sort) })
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
