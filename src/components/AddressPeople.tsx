import { MapPin } from 'lucide-react'
import { useApp } from '@/context'
import { addressPeriod, facetLabel, FACET_TITLE, type AddressParts, type AdrFacet } from '@/model/address'
import { addressMatches, matchText, type AddressMatch } from '@/model/addressSearch'
import { displayName, getThing, kindOf, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { Group } from './Grouped'
import { PlacePanel } from './PlacePanel'
import { ThingAvatar } from './ThingAvatar'

function MatchRow({ m, onOpen }: { m: AddressMatch; onOpen: () => void }) {
  const label = (m.prop.get('label') as string) ?? ''
  const period = addressPeriod(m.prop)
  return (
    <button className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/50" onClick={onOpen}>
      <ThingAvatar thing={m.t} size={36} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{displayName(m.t)}</span>
        <span className="block truncate text-xs text-muted-foreground">{[label, period].filter(Boolean).join(' · ')}</span>
        <span className="block truncate text-xs text-muted-foreground">{matchText(m)}</span>
      </span>
    </button>
  )
}

/** Everyone with an address that shares one part (street, street + number, town, postcode …). */
export function AddressPeople({ facet, parts, from }: { facet: AdrFacet; parts: AddressParts; from?: string }) {
  const { doc, select, clickThing } = useApp()
  const { exact, text } = addressMatches(doc, facet, parts)
  const fromThing = getThing(doc, from)
  const fromName = fromThing ? (kindOf(fromThing) === KIND.person && val(fromThing, 'givenName')) || displayName(fromThing) : ''
  const people = new Set(exact.map((m) => m.id)).size
  return (
    <div className="pb-8">
      <div className="flex flex-col items-center gap-1 px-4 pt-2 pb-4 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-background text-muted-foreground shadow-xs ring-1 ring-black/5">
          <MapPin className="size-7" />
        </span>
        <p className="mt-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{FACET_TITLE[facet]}</p>
        <h2 className="text-2xl font-semibold tracking-tight">{facetLabel(facet, parts)}</h2>
        {fromThing && (
          <button className="mt-1 rounded-md px-2 py-0.5 text-sm font-medium text-primary transition hover:bg-black/5" onClick={() => select({ kind: 'things', ids: [from!] })}>
            ← Zurück zu {fromName}
          </button>
        )}
      </div>
      <PlacePanel facet={facet} parts={parts} />
      <Group title={`${people} ${people === 1 ? 'Person' : 'Personen'}`}>
        {exact.map((m) => (
          <MatchRow key={m.propId} m={m} onOpen={() => clickThing(m.id, false)} />
        ))}
        {!exact.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">Niemand.</p>}
      </Group>
      {text.length > 0 && (
        <Group title="Nur im Adresstext erwähnt">
          {text.map((m) => (
            <MatchRow key={m.propId} m={m} onOpen={() => clickThing(m.id, false)} />
          ))}
        </Group>
      )}
    </div>
  )
}
