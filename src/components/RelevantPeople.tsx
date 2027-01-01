import { tr } from '@/i18n'
import { Users } from '@/components/icons'
import { ListRow, MoreRow } from '@/components/ListRow'
import { useState } from 'react'
import { useApp } from '@/context'
import { useAlsoOn } from '@/model/mediaMany'
import { firstOf } from '@/model/closest'
import { aboutName, aboutThing } from '@/model/listFind'
import { mediaWith, useMediaVersion } from '@/model/mediaStore'
import { displayName, getThing, personSubInfoParts, resolveWho, shortName } from '@/model/ops'
import { matters } from '@/model/matters'
import { relevantPeople, sortPeople, togetherText } from '@/model/together'
import { useUi } from '@/state/ui'
import { FindGroup } from './ListFind'
import { PeopleSortButton } from './SortButton'
import { ThingAvatar } from './ThingAvatar'

/** How many are listed until all are asked for: the page stays short, and a big organisation has hundreds. */
const FIRST = 3

/** People on the same photos, in the same organisations or at the same events who are not among the connections. */
export function RelevantPeople({ id }: { id: string }) {
  const { doc, user, clickThing } = useApp()
  const [all, setAll] = useState(false)
  useMediaVersion()
  const sort = useUi((u) => u.relevantSort)
  // those with most in common stand there first, however the whole list is sorted
  const closest = relevantPeople(doc, id, mediaWith(doc, id), useAlsoOn(doc, id), matters(doc, resolveWho(doc, user)).of)
  const people = sortPeople(closest, sort, (p) => displayName(getThing(doc, p.id)))
  if (!people.length) return null
  const about = (p: (typeof people)[number]) => {
    const it = aboutThing(doc, p.id), { orgs, photos, events } = p.together
    const facets = [
      ...orgs.map((org) => ({ ...aboutName(doc, org), of: 'orgs' })),
      ...(photos ? [{ of: 'together', key: 'photos', label: tr('common.photos') }] : []),
      ...(events ? [{ of: 'together', key: 'events', label: tr('common.events') }] : []),
      ...it.facets,
    ]
    return { text: `${it.text}\n${togetherText(doc, id, p.id, p.together)}`, facets }
  }
  return (
    <FindGroup title={tr('relevantPeople.title-n', { n: people.length })} sort={(all || people.length <= FIRST + 1) && people.length > 1 && <PeopleSortButton list="relevantSort" />} items={people} about={about} rows={(found, finding) => (<>
      {(all || finding ? found : firstOf(closest, FIRST)).map(({ id: other, together }) => {
        const t = getThing(doc, other)
        // the organisation they share stands in the line below already
        const shared = together.orgs.length === 1 ? displayName(getThing(doc, together.orgs[0])) : ''
        const sub = personSubInfoParts(doc, other, t).filter((x) => x !== shared).join(' • ')
        return (
          <ListRow key={other} data-person-menu={other} onClick={() => clickThing(other, false)}>
            <ThingAvatar thing={t} size={36} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{displayName(t)}</span>
              {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
              <span className="block text-xs text-muted-foreground">{togetherText(doc, id, other, together)}</span>
            </span>
          </ListRow>
        )
      })}
      {!all && !finding && people.length > FIRST + 1 && <MoreRow down icon={<Users />} title={tr('common.show-all-n', { n: people.length })} sub={closest.slice(FIRST, FIRST + 8).map((p) => shortName(doc, p.id)).join(', ')} onClick={() => setAll(true)} />}
      {all && !finding && people.length > FIRST + 1 && (
        <button className="w-full px-3 py-2.5 text-center text-sm text-primary hover:bg-muted/50" onClick={() => setAll(false)}>
          {tr('common.show-less')}
        </button>
      )}
    </>)} />
  )
}
