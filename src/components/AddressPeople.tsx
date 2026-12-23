import { ExternalLink, MapPin } from 'lucide-react'
import { useState } from 'react'
import { useApp, type Selection } from '@/context'
import { facetLabel, FACET_TITLE, partsOf, type AddressParts, type AdrFacet } from '@/model/address'
import { addressMatches, matchText, type AddressMatch } from '@/model/addressSearch'
import { adrPeriod, displayName, getThing, kindOf, personSubInfo, propValue, val } from '@/model/ops'
import { facetQuery, MAP_SERVICES } from '@/model/mapLinks'
import { comparePeriods, periodSortKey, totalSpan } from '@/model/period'
import { eventOf, newestFirst } from '@/model/events'
import { createPlace, placesWith } from '@/model/places'
import { KIND } from '@/model/schema'
import { EventRow } from './EventRow'
import { AddRow, addRowClass, Group } from './Grouped'
import { PlaceRow } from './PlaceParts'
import { MapLink } from './MapLinks'
import { PlacePanel } from './PlacePanel'
import { ThingAvatar } from './ThingAvatar'
import { noCallout, PersonContextMenu } from './PersonActions'
import { cn } from '@/lib/utils'
import { selectionKey } from '@/state/ui'

const lineClass = 'block truncate text-xs text-muted-foreground'

/** What one address says besides the place: label ("Lived"), period, the address itself. */
function MatchLines({ m }: { m: AddressMatch }) {
  const { doc } = useApp()
  const label = (m.prop.get('label') as string) ?? ''
  const period = adrPeriod(doc, m.prop)
  return (
    <>
      {(label || period) && <span className={lineClass}>{[label, period].filter(Boolean).join(' · ')}</span>}
      <span className={lineClass}>{matchText(m)}</span>
    </>
  )
}

const periodOf = (m: AddressMatch) => periodSortKey((m.prop.get('start') as string) ?? '', (m.prop.get('end') as string) ?? '')

/**
 * One row per person or organisation. Several addresses at this place (lived there twice, home and
 * work) are shown under the name as a small timeline, newest first, like organisations in Experience.
 */
export function PersonRow({ matches, onOpen }: { matches: AddressMatch[]; onOpen: () => void }) {
  const { doc } = useApp()
  const t = matches[0].t
  // a line under the name, so people saved with a first name only can be told apart
  const sub = personSubInfo(doc, matches[0].id, t)
  const span = matches.length > 1 ? totalSpan(matches.map((m) => ({ start: (m.prop.get('start') as string) ?? '', end: (m.prop.get('end') as string) ?? '' }))) : ''
  return (
    <PersonContextMenu ids={[matches[0].id]} render={<button className={cn('flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-muted/50', noCallout)} onClick={onOpen} />}>
      <ThingAvatar thing={t} size={36} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{displayName(t)}</span>
        {sub && <span className={lineClass}>{sub}</span>}
        {matches.length === 1 ? (
          <MatchLines m={matches[0]} />
        ) : (
          <>
            {span && <span className={lineClass}>{span}</span>}
            <ol className="mt-1.5">
              {matches.map((m, i) => (
                <li key={m.propId} className="relative pb-2 pl-5 last:pb-0">
                  <span className="absolute top-1 left-0.5 size-2 rounded-full bg-muted-foreground/40" />
                  {i < matches.length - 1 && <span className="absolute top-3.5 bottom-0 left-[6.5px] w-px bg-border" />}
                  <MatchLines m={m} />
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
    .sort((a, b) => comparePeriods(periodOf(a[0]), periodOf(b[0])) || displayName(a[0].t).localeCompare(displayName(b[0].t), 'de'))
}

/** How many places of a street or town are listed until all are asked for. */
const FIRST = 5

/** The places in this house (street, town …). A house can get one here, with the address it has anyway. */
function PlacesHere({ facet, parts, from }: { facet: AdrFacet; parts: AddressParts; from?: string }) {
  const { doc, user, select } = useApp()
  const [all, setAll] = useState(false)
  const places = placesWith(doc, facet, parts)
  const isHouse = facet === 'streetAddress' && !!parts.houseNumber
  if (!places.length && !isHouse) return null
  const shown = all ? places : places.slice(0, FIRST)
  const add = () => {
    // everything known about this house, and the name somebody gave it
    const known = addressMatches(doc, facet, parts).exact.sort((a, b) => Number(b.id === from) - Number(a.id === from))
    const name = known.map((m) => propValue(m.prop).trim()).find(Boolean)
    const { extended: _, ...house } = known[0] ? partsOf(known[0].prop) : parts
    select({ kind: 'place', id: createPlace(doc, user, { name, parts: house }) })
  }
  return (
    <Group title={places.length ? (places.length === 1 ? '1 Ort' : `${places.length} Orte`) : undefined}>
      {shown.map((p) => (
        <PlaceRow key={p.id} place={p} line={isHouse ? '' : undefined} />
      ))}
      {shown.length < places.length && (
        <button className={cn(addRowClass, 'text-primary')} onClick={() => setAll(true)}>
          Alle {places.length} anzeigen
        </button>
      )}
      {isHouse && <AddRow label="Ort hinzufügen" onClick={add} />}
    </Group>
  )
}

/** Everyone with an address that shares one part (street, street + number, town, postcode …). */
export function AddressPeople({ facet, parts, from }: { facet: AdrFacet; parts: AddressParts; from?: string }) {
  const { doc, select, clickThing, history } = useApp()
  const { exact, text } = addressMatches(doc, facet, parts)
  const there = addressMatches(doc, facet, parts, [KIND.event])
  const events = [...new Map([...there.exact, ...there.text].map((m) => [m.id, eventOf(m.id, m.t)])).values()].sort(newestFirst)
  const fromThing = getThing(doc, from)
  const fromName = fromThing ? (kindOf(fromThing) === KIND.person && val(fromThing, 'givenName')) || displayName(fromThing) : ''
  const prev = history[history.length - 2]
  const origin: Selection = kindOf(fromThing) === KIND.event ? { kind: 'event', id: from! } : { kind: 'things', ids: [from!] }
  const all = byPerson(exact)
  const isOrg = (ms: AddressMatch[]) => kindOf(ms[0].t) === KIND.org
  const people = all.filter((ms) => !isOrg(ms)), orgs = all.filter(isOrg)
  // someone already listed above is not repeated below
  const textOnly = byPerson(text.filter((m) => !all.some((g) => g[0].id === m.id)))
  return (
    <div className="pb-8">
      <div className="flex flex-col items-center gap-1 px-4 pt-2 pb-4 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-background text-muted-foreground shadow-xs ring-1 ring-black/5 dark:ring-white/10">
          <MapPin className="size-7" />
        </span>
        <p className="mt-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{FACET_TITLE[facet]}</p>
        <h2 className="text-2xl font-semibold tracking-tight">{facetLabel(facet, parts)}</h2>
        <MapLink query={facetQuery(facet, parts)} className={cn('mt-1 flex items-center gap-1.5 rounded-md px-2 py-0.5 text-sm font-medium text-primary transition hover:bg-black/5 dark:hover:bg-white/10', noCallout)}>
          <ExternalLink className="size-3.5" /> {MAP_SERVICES[0].name}
        </MapLink>
        {/* only when the sheet's back button does not already lead there */}
        {fromThing && !(prev && selectionKey(prev) === selectionKey(origin)) && (
          <button className="mt-1 rounded-md px-2 py-0.5 text-sm font-medium text-primary transition hover:bg-black/5 dark:hover:bg-white/10" onClick={() => select(origin)}>
            ← Zurück zu {fromName}
          </button>
        )}
      </div>
      <PlacePanel facet={facet} parts={parts} />
      <PlacesHere key={selectionKey({ kind: 'adr', facet, parts })} facet={facet} parts={parts} from={from} />
      {orgs.length > 0 && (
        <Group title={`${orgs.length} ${orgs.length === 1 ? 'Organisation' : 'Organisationen'}`}>
          {orgs.map((ms) => (
            <PersonRow key={ms[0].id} matches={ms} onOpen={() => clickThing(ms[0].id, false)} />
          ))}
        </Group>
      )}
      {(people.length > 0 || (!orgs.length && !events.length)) && (
        <Group title={`${people.length} ${people.length === 1 ? 'Person' : 'Personen'}`}>
          {people.map((ms) => (
            <PersonRow key={ms[0].id} matches={ms} onOpen={() => clickThing(ms[0].id, false)} />
          ))}
          {!people.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">Niemand.</p>}
        </Group>
      )}
      {events.length > 0 && (
        <Group title={`${events.length} ${events.length === 1 ? 'Termin' : 'Termine'}`}>
          {events.map((e) => (
            <EventRow key={e.id} event={e} />
          ))}
        </Group>
      )}
      {textOnly.length > 0 && (
        <Group title="Nur im Adresstext erwähnt">
          {textOnly.map((ms) => (
            <PersonRow key={ms[0].id} matches={ms} onOpen={() => clickThing(ms[0].id, false)} />
          ))}
        </Group>
      )}
    </div>
  )
}
