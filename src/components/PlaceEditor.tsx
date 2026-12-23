import { ExternalLink, Loader2, MapPin, Move, Plus, Trash2, Undo2, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { approxKey, commentKey, hasParts } from '@/model/address'
import { createEvent, eventOf, newestFirst } from '@/model/events'
import { ORG_FIELDS, type FieldDef } from '@/model/fields'
import { geoEntry, useGeoVersion } from '@/model/geoCache'
import { spotTarget, type LngLat } from '@/model/geoData'
import { isLoadingPlace, loadPlaces } from '@/model/geoFetch'
import { placeSpot } from '@/model/geoPeople'
import { MAP_SERVICES, placeQuery } from '@/model/mapLinks'
import { addProp, createThing, findOrCreateOrg, getThing, kindOf, propsOf, removeProp, setProp, setVal, softDeleteThing, val, whoName } from '@/model/ops'
import { addPlaceCategory, entryPeriod, formatGeo, linkTo, parseGeo, personLabels, placeAddress, placeEmoji, placeInfo, placesAt, placesByCategory, placeVisitors, setSpot, type PlaceCategoryEntry, type PlaceInfo } from '@/model/places'
import { KIND, type YThing } from '@/model/schema'
import { splitFullName } from '@/model/vcardImport'
import { useUi } from '@/state/ui'
import { cn } from '@/lib/utils'
import { byPerson, PersonRow } from './AddressPeople'
import { AddressRow, DateRow } from './AddressRow'
import { NotesGroup } from './EventEditor'
import { EventRow } from './EventRow'
import { fmtTime } from './Fields'
import { AddRow, addRowClass, fieldBox, Group } from './Grouped'
import { MapLink } from './MapLinks'
import { noCallout } from './PersonActions'
import { LoadMenu, useLoading } from './PlacePanel'
import { PersonPicker } from './PersonPicker'
import { CategoryPicker, EmojiTile, PlaceRow } from './PlaceParts'
import { ListGroup } from './ThingEditor'

const SpotMap = lazy(() => import('./SpotMap'))

const ADDRESS: FieldDef = { key: 'adr', label: 'Adresse', input: 'text', labels: [], ownLabelsOnly: true, optionalLabel: true, placeholder: 'Straße, PLZ Ort' }

/** One category at the top of a place; a tap says from when to when, and leads to all places that have it. */
function CategoryBadge({ thing, entry }: { thing: YThing; entry: PlaceCategoryEntry }) {
  const { doc, user, select } = useApp()
  const [open, setOpen] = useState(false)
  const { prop, propId } = entry
  const get = (k: string) => String(prop.get(k) ?? '')
  const set = (k: string) => (v: string) => setProp(doc, user, thing, propId, k, v)
  const period = entryPeriod(entry), [span] = period.split(' · ')
  const n = placesByCategory(doc).get(entry.id)?.length ?? 0
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn('flex max-w-full flex-col items-center rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring/40', entry.past && 'opacity-60')} title={`${entry.label} bearbeiten`}>
        <span className="flex h-8 max-w-full items-center gap-1.5 rounded-full bg-background px-3 text-sm shadow-xs ring-1 ring-black/5 transition hover:brightness-95 dark:ring-white/10">
          <span className="text-base leading-none">{entry.emoji}</span>
          <span className="truncate">{entry.label}</span>
        </span>
        {span && <span className="mt-1 text-[11px] leading-none text-muted-foreground tabular-nums">{span}</span>}
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-1.5rem)] gap-0 p-0">
        <p className="flex items-center gap-2 px-3 pt-3 pb-1 font-medium">
          <span className="text-lg leading-none">{entry.emoji}</span> {entry.label}
        </p>
        <div className="grid gap-1 px-3 py-2">
          {(['start', 'end'] as const).map((k) => (
            <DateRow
              key={k}
              label={k === 'start' ? 'Von' : 'Bis'}
              value={get(k)}
              placeholder={k === 'end' && get('start') ? 'heute' : 'JJJJ'}
              onChange={set(k)}
              comment={get(commentKey(k))}
              onComment={set(commentKey(k))}
              approx={get(approxKey(k))}
              onApprox={set(approxKey(k))}
            />
          ))}
          {period && <p className="pl-10 text-xs text-muted-foreground">{period}</p>}
        </div>
        <div className="flex items-center justify-between gap-2 border-t p-1.5">
          <Button size="sm" variant="ghost" onClick={() => select({ kind: 'placeCategory', id: entry.id })}>
            {n === 1 ? 'Alle Orte (1)' : `Alle Orte (${n})`}
          </Button>
          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => removeProp(doc, user, thing, propId)}>
            Entfernen
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** The map of the place; its pin can be moved to the exact spot. */
function PlaceSpot({ place }: { place: PlaceInfo }) {
  const { doc, user, openMap } = useApp()
  const [moving, setMoving] = useState(false)
  const [moved, setMoved] = useState<LngLat | null>(null)
  const version = useGeoVersion()
  const { center, kind, target } = placeSpot(place)
  const key = target?.key
  // where the house is known: everything around that spot, not only the houses next to it
  const around = center && kind === 'house' ? spotTarget(center) : target
  const loadingPlace = useLoading(key), loadingAround = useLoading(around?.key)
  const loading = loadingPlace || loadingAround
  const lastSeen = useUi((s) => s.mapCamera)
  // the map around it is fetched the first time somebody looks at the place
  useEffect(() => {
    if (target && !geoEntry(target.key) && !isLoadingPlace(target.key) && navigator.onLine) void loadPlaces([target], place.geo ? { around: false } : {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (!center && !moving)
    return (
      <div className="mx-3 mb-4 flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl bg-background p-3 text-sm text-muted-foreground shadow-xs ring-1 ring-black/5 dark:ring-white/10">
        {loading ? (
          <span className="flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" /> Karte wird geladen …
          </span>
        ) : (
          <>
            {target && geoEntry(target.key)?.missing && 'OpenStreetMap kennt diese Adresse nicht.'}
            <span className="flex flex-wrap justify-center gap-2">
              {target && !geoEntry(target.key) && <LoadMenu target={target} label="Karte laden" variant="secondary" />}
              <Button size="sm" variant="secondary" onClick={() => setMoving(true)}>
                <MapPin /> Standort wählen
              </Button>
            </span>
          </>
        )}
      </div>
    )
  // nothing known yet: start where the big map was
  const at: LngLat = moved ?? center ?? lastSeen?.center ?? [10, 51]
  const stop = () => {
    setMoving(false)
    setMoved(null)
  }
  const save = () => {
    if (moved) setSpot(doc, user, place.t, formatGeo(moved))
    stop()
  }
  const focus = !place.geo && target && geoEntry(target.key) && version >= 0 ? target.key : undefined
  return (
    <div className="mx-3 mb-4">
      <div className={cn('relative overflow-hidden rounded-2xl bg-[#f3f1ec] shadow-xs ring-1 ring-black/5 transition-[height] duration-300 dark:bg-[#2b2c30] dark:ring-white/10', moving ? 'h-80' : 'h-44')}>
        <Suspense>
          <SpotMap center={at} kind={center ? kind : lastSeen && lastSeen.zoom > 9 ? 'area' : 'country'} focus={focus} emoji={placeEmoji(place)} moving={moving} onMove={setMoved} />
        </Suspense>
        {!moving && <button className="absolute inset-0 cursor-pointer" title="Auf der Karte zeigen" aria-label="Auf der Karte zeigen" onClick={() => openMap({ center: at, zoom: 16.5 })} />}
        {loading && (
          <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-background/85 py-1.5 text-xs backdrop-blur">
            <Loader2 className="size-3.5 animate-spin" /> Wird geladen …
          </span>
        )}
        {!moving && (
          <div className="absolute top-2 right-2 flex gap-2">
            {!loading && around && <LoadMenu target={around} label="Karte laden" variant="secondary" />}
            <Button size="sm" variant="secondary" className="shadow-sm" onClick={() => setMoving(true)}>
              <Move /> Verschieben
            </Button>
          </div>
        )}
      </div>
      {place.rough && !moving && (
        <div className="mt-2 flex items-center gap-2">
          <p className="min-w-0 flex-1 px-1 text-xs text-muted-foreground">Standort ungefähr</p>
          <Button size="sm" variant="ghost" onClick={() => place.geo && setSpot(doc, user, place.t, formatGeo(place.geo))}>
            Stimmt so
          </Button>
        </div>
      )}
      {moving && (
        <div className="mt-2 flex items-center gap-2">
          <p className="min-w-0 flex-1 px-1 text-xs text-muted-foreground">Punkt ziehen oder auf die Stelle tippen.</p>
          <Button size="sm" variant="ghost" onClick={stop}>
            Abbrechen
          </Button>
          <Button size="sm" onClick={save} disabled={!moved}>
            Speichern
          </Button>
        </div>
      )}
    </div>
  )
}

/** "50.73743, 7.09820" typed or pasted from another map; saved when the field is left. */
function GeoRow({ place }: { place: PlaceInfo }) {
  const { doc, user } = useApp()
  const saved = place.geo ? formatGeo(place.geo).replace(',', ', ') : ''
  const [text, setText] = useState(saved)
  const [known, setKnown] = useState(saved)
  if (known !== saved) {
    setKnown(saved)
    setText(saved)
  }
  const bad = !!text.trim() && !parseGeo(text)
  const save = () => {
    const geo = parseGeo(text)
    if (geo && formatGeo(geo) !== val(place.t, 'geo')) setSpot(doc, user, place.t, formatGeo(geo))
    else setText(saved)
  }
  return (
    <div className="px-3 py-2">
      <div className="flex items-center gap-3">
        <span className="shrink-0 text-sm text-muted-foreground">Standort</span>
        <input
          className={cn(fieldBox, 'h-8 min-w-0 flex-1 px-2 text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring/40')}
          aria-label="Standort in Koordinaten"
          placeholder={hasParts(place.parts) ? 'aus der Adresse' : '50.73743, 7.09820'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        {place.geo && hasParts(place.parts) && (
          <button className="shrink-0 text-muted-foreground hover:text-foreground" title="Wieder den Standort der Adresse nehmen" aria-label="Wieder den Standort der Adresse nehmen" onClick={() => setSpot(doc, user, place.t, '')}>
            <X className="size-4" />
          </button>
        )}
      </div>
      {bad && <p className="mt-1 text-xs text-destructive">Breite und Länge, zum Beispiel 50.73743, 7.09820</p>}
    </div>
  )
}

/** How many events are listed until all are asked for. */
const FIRST_EVENTS = 5

/** A place in the sheet: what it is (its categories), where, and who has it among their addresses. */
export function PlaceEditor({ id }: { id: string }) {
  const { doc, user, select } = useApp()
  const [added, setAdded] = useState<string | null>(null)
  const [allEvents, setAllEvents] = useState(false)
  const t = getThing(doc, id)
  if (!t) return <p className="p-4 text-sm text-muted-foreground">Nicht gefunden.</p>
  const place = placeInfo(doc, id, t)
  const deleted = !!t.get('deletedAt')
  const adr = propsOf(t, 'adr')[0]
  const here = placeVisitors(doc).get(id) ?? []
  const of = (kind: string) => here.filter((v) => kindOf(v.t) === kind)
  const people = byPerson(of(KIND.person)), orgs = byPerson(of(KIND.org))
  const events = of(KIND.event).map((v) => eventOf(v.id, v.t)).sort(newestFirst)
  const neighbours = placesAt(doc, place.parts).filter((p) => p.id !== id)
  const sub = placeAddress(place) || (place.geo ? 'Ohne Adresse' : '')
  const query = placeQuery(place)
  /** gives a person, an organisation or an event this place as an address */
  const addTo = (other: string, label?: string) => {
    const { value, ...extra } = linkTo(place)
    addProp(doc, user, getThing(doc, other)!, 'adr', { value, label, extra })
  }
  const visited = () => personLabels(doc).find((l) => l.type === 'visit')?.label
  return (
    <div className="pb-8">
      <div className="flex flex-col items-center gap-1 px-4 pt-2 pb-4 text-center">
        <EmojiTile emoji={placeEmoji(place)} size={80} className="bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10" />
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">{place.name}</h2>
        {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
        {query && (
          <MapLink query={query} className={cn('flex items-center gap-1.5 rounded-md px-2 py-0.5 text-sm font-medium text-primary transition hover:bg-black/5 dark:hover:bg-white/10', noCallout)}>
            <ExternalLink className="size-3.5" /> {MAP_SERVICES[0].name}
          </MapLink>
        )}
        <div className="mt-3 flex max-w-full flex-wrap items-start justify-center gap-2">
          {place.categories.map((c) => (
            <CategoryBadge key={c.propId} thing={t} entry={c} />
          ))}
          <CategoryPicker
            // one it had before can come back: only what it is now is taken
            exclude={place.categories.filter((c) => !c.past).map((c) => c.id)}
            onPick={(c) => addPlaceCategory(doc, user, t, c)}
            className={cn('flex h-8 items-center gap-1 rounded-full text-sm text-primary hover:bg-black/5 dark:hover:bg-white/10', place.categories.length ? 'w-8 justify-center' : 'px-3')}
          >
            <Plus className="size-4" aria-label="Kategorie hinzufügen" />
            {!place.categories.length && 'Kategorie hinzufügen'}
          </CategoryPicker>
        </div>
      </div>
      {deleted && <p className="mx-3 mb-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">Gelöscht (von {whoName(doc, t.get('deletedBy'))}).</p>}
      <PlaceSpot place={place} />
      <Group title="Name">
        <div className="px-3 py-2">
          <input
            className={cn(fieldBox, 'h-9 w-full px-2 text-sm font-medium outline-none focus:ring-2 focus:ring-ring/40')}
            aria-label="Name"
            placeholder="Name, z. B. Café Mokka"
            autoFocus={!val(t, 'name')}
            value={val(t, 'name')}
            onChange={(e) => setVal(doc, user, t, 'name', e.target.value)}
          />
        </div>
      </Group>
      <Group title="Wo">
        {adr ? <AddressRow key={adr[0]} thingId={id} thing={t} def={ADDRESS} propId={adr[0]} prop={adr[1]} removable autoFocus={adr[0] === added} place /> : <AddRow label="Adresse hinzufügen" onClick={() => setAdded(addProp(doc, user, t, 'adr'))} />}
        <GeoRow place={place} />
      </Group>
      {propsOf(t, 'url').length ? (
        <ListGroup id={id} thing={t} def={ORG_FIELDS.url} always={false} lastAdded={added} onAdd={setAdded} />
      ) : (
        <Group>
          <AddRow label="Webseite hinzufügen" onClick={() => setAdded(addProp(doc, user, t, 'url', { label: 'Webseite' }))} />
        </Group>
      )}
      <NotesGroup thing={t} placeholder="Notiz" />
      {neighbours.length > 0 && (
        <Group title="Im selben Haus">
          {neighbours.map((p) => (
            <PlaceRow key={p.id} place={p} line="" />
          ))}
        </Group>
      )}
      <Group title={people.length ? `Personen (${people.length})` : 'Personen'}>
        {people.map((ms) => (
          <PersonRow key={ms[0].id} matches={ms} onOpen={() => select({ kind: 'things', ids: [ms[0].id] })} />
        ))}
        <PersonPicker label="Person hinzufügen" exclude={[]} kinds={[KIND.person]} onPick={(p) => addTo(p, visited())} onCreate={(name) => addTo(createThing(doc, user, KIND.person, splitFullName(name)), visited())} />
      </Group>
      <Group title={orgs.length ? `Organisationen (${orgs.length})` : 'Organisationen'}>
        {orgs.map((ms) => (
          <PersonRow key={ms[0].id} matches={ms} onOpen={() => select({ kind: 'things', ids: [ms[0].id] })} />
        ))}
        <PersonPicker label="Organisation hinzufügen" exclude={orgs.map((ms) => ms[0].id)} kinds={[KIND.org]} onPick={(o) => addTo(o)} onCreate={(name) => addTo(findOrCreateOrg(doc, user, name))} />
      </Group>
      <Group title={events.length ? `Termine (${events.length})` : 'Termine'}>
        {(allEvents ? events : events.slice(0, FIRST_EVENTS)).map((e) => (
          <EventRow key={e.id} event={e} />
        ))}
        {!allEvents && events.length > FIRST_EVENTS && (
          <button className={cn(addRowClass, 'text-primary')} onClick={() => setAllEvents(true)}>
            Alle {events.length} anzeigen
          </button>
        )}
        <AddRow
          label="Termin hinzufügen"
          onClick={() => {
            const event = createEvent(doc, user)
            addTo(event)
            select({ kind: 'event', id: event })
          }}
        />
      </Group>
      <Group>
        <button
          className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50', !deleted && 'text-destructive')}
          onClick={() => {
            softDeleteThing(doc, user, id, !deleted)
            if (!deleted) select({ kind: 'none' })
          }}
        >
          {deleted ? <Undo2 className="size-4" /> : <Trash2 className="size-4" />}
          {deleted ? 'Wiederherstellen' : 'Ort löschen'}
        </button>
      </Group>
      <p className="px-6 text-center text-xs text-muted-foreground">
        Angelegt {fmtTime(t.get('createdAt'))} von {whoName(doc, t.get('createdBy'))}
        <br />
        Geändert {fmtTime(t.get('updatedAt'))} von {whoName(doc, t.get('updatedBy'))}
      </p>
    </div>
  )
}
