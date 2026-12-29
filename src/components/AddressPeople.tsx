import { wordText } from '@/model/words'
import { locale, tr } from '@/i18n'
import { ListRow } from '@/components/ListRow'
import { useApp, type Selection } from '@/context'
import type { AddressParts, AdrFacet } from '@/model/address'
import { matchText, type AddressMatch } from '@/model/addressSearch'
import { adrPeriod, displayName, getThing, kindOf, personSubInfo, val } from '@/model/ops'
import { comparePeriods, periodSortKey, totalSpan } from '@/model/period'
import { categoriesOf } from '@/model/places'
import { KIND } from '@/model/schema'
import { PlacePage } from './PlacePage'
import { CategoryBadges } from './PlaceParts'
import { ThingAvatar } from './ThingAvatar'
import { noCallout, PersonContextMenu } from './PersonActions'
import { selectionKey } from '@/state/ui'

const lineClass = 'block truncate text-xs text-muted-foreground'

/** What one address says besides the place: label ("Lived"), period, the address itself. */
function MatchLines({ m, where }: { m: AddressMatch; where: boolean }) {
  const { doc } = useApp()
  const label = wordText(doc, (m.prop.get('label') as string) ?? '')
  const period = adrPeriod(doc, m.prop)
  return (
    <>
      {(label || period) && <span className={lineClass}>{[label, period].filter(Boolean).join(' · ')}</span>}
      {where && <span className={lineClass}>{matchText(doc, m)}</span>}
    </>
  )
}

const periodOf = (m: AddressMatch) => periodSortKey((m.prop.get('start') as string) ?? '', (m.prop.get('end') as string) ?? '')

/**
 * One row per person or organisation. Several addresses at this place (lived there twice, home and
 * work) are shown under the name as a small timeline, newest first, like organisations in Experience.
 */
export function PersonRow({ matches, where = true, onOpen }: { matches: AddressMatch[]; /** false: the address is clear from where the row stands */ where?: boolean; onOpen: () => void }) {
  const { doc } = useApp()
  const t = matches[0].t
  // a line under the name, so people saved with a first name only can be told apart
  const sub = personSubInfo(doc, matches[0].id, t)
  const span = matches.length > 1 ? totalSpan(matches.map((m) => ({ start: (m.prop.get('start') as string) ?? '', end: (m.prop.get('end') as string) ?? '' }))) : ''
  return (
    <PersonContextMenu ids={[matches[0].id]} render={<ListRow top className={noCallout} onClick={onOpen} />}>
      <ThingAvatar thing={t} size={36} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{displayName(t)}</span>
        {sub && <span className={lineClass}>{sub}</span>}
        <CategoryBadges categories={categoriesOf(doc, t)} className="my-0.5" />
        {matches.length === 1 ? (
          <MatchLines m={matches[0]} where={where} />
        ) : (
          <>
            {span && <span className={lineClass}>{span}</span>}
            <ol className="mt-1.5">
              {matches.map((m, i) => (
                <li key={m.propId} className="relative pb-2 pl-5 last:pb-0">
                  <span className="absolute top-1 left-0.5 size-2 rounded-full bg-muted-foreground/40" />
                  {i < matches.length - 1 && <span className="absolute top-3.5 bottom-0 left-[6.5px] w-px bg-border" />}
                  <MatchLines m={m} where={where} />
                </li>
              ))}
            </ol>
          </>
        )}
      </span>
    </PersonContextMenu>
  )
}

/** Matches grouped by person, newest address first; people in the order of their newest address, then by name. */
export function byPerson(matches: AddressMatch[]) {
  const groups = new Map<string, AddressMatch[]>()
  for (const m of matches) groups.set(m.id, [...(groups.get(m.id) ?? []), m])
  return [...groups.values()]
    .map((ms) => [...ms].sort((a, b) => comparePeriods(periodOf(a), periodOf(b))))
    .sort((a, b) => comparePeriods(periodOf(a[0]), periodOf(b[0])) || displayName(a[0].t).localeCompare(displayName(b[0].t), locale))
}

/** The way back to whoever the address was opened from, only when the sheet's back button does not already lead there. */
export function BackTo({ from }: { from?: string }) {
  const { doc, select, history } = useApp()
  const t = getThing(doc, from)
  if (!t) return null
  const name = (kindOf(t) === KIND.person && val(t, 'givenName')) || displayName(t)
  const prev = history[history.length - 2]
  const origin: Selection = kindOf(t) === KIND.event ? { kind: 'event', id: from! } : { kind: 'things', ids: [from!] }
  if (prev && selectionKey(prev) === selectionKey(origin)) return null
  return (
    <button className="mt-1 rounded-md px-2 py-0.5 text-sm font-medium text-primary transition hover:bg-black/5 dark:hover:bg-white/10" onClick={() => select(origin)}>
      {tr('common.back-to', { name })}
    </button>
  )
}

/** A part of an address is a place like any other: the house, the street, the town … */
export function AddressPeople(props: { facet: AdrFacet; parts: AddressParts; from?: string }) {
  return <PlacePage key={selectionKey({ kind: 'adr', facet: props.facet, parts: props.parts })} {...props} />
}
