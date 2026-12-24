import { useState } from 'react'
import { useApp } from '@/context'
import { useMediaVersion } from '@/model/mediaStore'
import { displayName, getThing, personSubInfoParts } from '@/model/ops'
import { relevantPeople, togetherText } from '@/model/together'
import { cn } from '@/lib/utils'
import { addRowClass, Group } from './Grouped'
import { ThingAvatar } from './ThingAvatar'

/** How many are listed until all are asked for: a big organisation has hundreds. */
const FIRST = 10

/** People on the same photos, in the same organisations or at the same events who are not among the connections. */
export function RelevantPeople({ id }: { id: string }) {
  const { doc, clickThing } = useApp()
  const [all, setAll] = useState(false)
  useMediaVersion()
  const people = relevantPeople(doc, id)
  if (!people.length) return null
  const shown = all ? people : people.slice(0, FIRST)
  return (
    <Group title={`Relevante Personen (${people.length})`}>
      {shown.map(({ id: other, together }) => {
        const t = getThing(doc, other)
        // the organisation they share stands in the line below already
        const shared = together.orgs.length === 1 ? displayName(getThing(doc, together.orgs[0])) : ''
        const sub = personSubInfoParts(doc, other, t).filter((x) => x !== shared).join(' • ')
        return (
          <button key={other} data-person-menu={other} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/50" onClick={() => clickThing(other, false)}>
            <ThingAvatar thing={t} size={36} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{displayName(t)}</span>
              {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
              <span className="block text-xs text-muted-foreground">{togetherText(doc, together)}</span>
            </span>
          </button>
        )
      })}
      {shown.length < people.length && (
        <button className={cn(addRowClass, 'text-primary')} onClick={() => setAll(true)}>
          Alle {people.length} anzeigen
        </button>
      )}
    </Group>
  )
}
