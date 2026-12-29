import { tr } from '@/i18n'
import { Notice } from '@/components/Notice'
import { placeIdOf } from '@/model/factPlaces'
import { FactsSection } from './facts/FactsGroup'
import { Loader, MapPin, Move, Trash, Undo, X } from '@/components/icons'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useWide } from '@/hooks/useEditing'
import { addressLines, FACET_TITLE, hasParts, linesToText, partsOf, type AddressParts } from '@/model/address'
import { kmBetween } from '@/model/eventArea'
import { createEvent, eventOf, newestFirst } from '@/model/events'
import type { FieldDef } from '@/model/fields'
import { geoEntry, useGeoVersion } from '@/model/geoCache'
import type { LngLat } from '@/model/geoData'
import { isLoadingPlace, loadPlaces } from '@/model/geoFetch'
import { placeSpot } from '@/model/geoPeople'
import { boxOf } from '@/model/mediaMany'
import { hasPicture } from '@/model/media'
import { library, mediaWith, photosOn, useMediaVersion, want } from '@/model/mediaStore'
import { placeQuery } from '@/model/mapLinks'
import { addProp, createThing, endedBy, findOrCreateOrg, getThing, kindOf, propsOf, softDeleteThing, whoName } from '@/model/ops'
import { aboutThing } from '@/model/listFind'
import { addAddress, addressesAt, categoriesOf, createPlace, formatGeo, linkTo, orgMark, parseGeo, partsText, labelChoices, placeInfo, placesAt, setSpot, type AddressEntry, type PlaceInfo } from '@/model/places'
import { KIND } from '@/model/schema'
import { splitFullName } from '@/model/vcardImport'
import { straight } from '@/model/sheetDraw'
import { fromWorld } from '@/model/sheetFit'
import type { Laid } from '@/model/sheetLaid'
import { useUi } from '@/state/ui'
import { cn } from '@/lib/utils'
import { BackTo, byPerson, PersonRow } from './AddressPeople'
import { AddressRow } from './AddressRow'
import { Column, Columns, Hero, wideTitleClass } from './Columns'
import { Notes } from './Notes'
import { EventRow } from './EventRow'
import { AddRow, addRowClass, fieldBox, Group } from './Grouped'
import { FindGroup } from './ListFind'
import { Mark } from './Mark'
import { MapButtons } from './MapLinks'
import { SearchAgain, useLoading } from './PlacePanel'
import { PersonPicker } from './PersonPicker'
import { PhotoRows } from './photo/PhotoRows'
import { PhotoStrip } from './photo/PhotoStrip'
import { DocumentsGroup } from './doc/DocumentsGroup'
import { UsageFooter } from './Usage'

const SpotMap = lazy(() => import('./SpotMap'))

const ADDRESS: FieldDef = { key: 'adr', label: tr('common.address'), input: 'text', labels: [], ownLabelsOnly: true, optionalLabel: true, placeholder: tr('common.address-example') }

/** A place: a house, or a spot somebody set. Without an id nobody has set anything about it yet; `set` makes it a thing then. */
type Spot = Pick<PlaceInfo, 'parts' | 'geo' | 'name' | 'rough'> & { id?: string }
type SetGeo = (geo: string) => void

/** The map of the place; its pin can be moved to the exact spot. */
export function PlaceSpot({ place, mark, onGeo, fixed, sheet, onSheet }: { place: Spot; mark: string; onGeo: SetGeo; /** only to be looked at */ fixed?: boolean; /** a picture of a map, to be seen on it as well */ sheet?: Laid; onSheet?: (l: Laid) => void }) {
  const { openMap } = useApp(), wide = useWide()
  const [moving, setMoving] = useState(false)
  const [moved, setMoved] = useState<LngLat | null>(null)
  const version = useGeoVersion()
  const { center, kind, target } = placeSpot(place)
  const key = target?.key
  const loading = useLoading(key)
  const lastSeen = useUi((s) => s.mapCamera)
  // where it is is looked up the first time somebody opens the place
  useEffect(() => {
    if (target && !geoEntry(target.key) && !isLoadingPlace(target.key) && navigator.onLine) void loadPlaces([target])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (!center && !moving && !sheet)
    return (
      <div className="mx-3 mb-4 flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl bg-background p-3 text-sm text-muted-foreground shadow-xs ring-1 ring-black/5 dark:ring-white/10">
        {loading ? (
          <span className="flex items-center gap-2">
            <Loader className="size-4 animate-spin" /> {tr('placePage.searching')}
          </span>
        ) : (
          <>
            {target && geoEntry(target.key)?.missing && tr('placePage.osm-unknown')}
            <span className="flex flex-wrap justify-center gap-2">
              {target && geoEntry(target.key)?.missing && <SearchAgain target={target} />}
              <Button size="sm" variant="secondary" onClick={() => setMoving(true)}>
                <MapPin /> {tr('placePage.pick-spot')}
              </Button>
            </span>
          </>
        )}
      </div>
    )
  // nothing known yet: start where the big map was
  const at: LngLat = moved ?? center ?? (sheet ? fromWorld(straight(sheet.fit).middle) : (lastSeen?.center ?? [10, 51]))
  const stop = () => {
    setMoving(false)
    setMoved(null)
  }
  const save = () => {
    if (moved) onGeo(formatGeo(moved))
    stop()
  }
  const focus = !place.geo && target && geoEntry(target.key) && version >= 0 ? target.key : undefined
  return (
    <div className="mx-3 mb-4">
      <div className={cn('relative overflow-hidden rounded-2xl bg-[#f3f1ec] shadow-xs ring-1 ring-black/5 transition-[height] duration-300 dark:bg-[#2b2c30] dark:ring-white/10', wide ? 'h-[clamp(16rem,55dvh,36rem)]' : moving ? 'h-80' : 'h-44')}>
        <Suspense>
          <SpotMap center={at} kind={center ? kind : sheet || (lastSeen && lastSeen.zoom > 9) ? 'area' : 'country'} focus={focus} mark={mark} moving={moving} onMove={setMoved} sheet={sheet} pin={moving || !!center} />
        </Suspense>
        {!moving && <button className="absolute inset-0 cursor-pointer" title={tr('common.show-on-map')} aria-label={tr('common.show-on-map')} onClick={() => (sheet && onSheet ? onSheet(sheet) : openMap({ center: at, zoom: kind === 'country' ? 4 : kind === 'city' ? 11 : 16.5 }))} />}
        {loading && (
          <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-background/85 py-1.5 text-xs backdrop-blur">
            <Loader className="size-3.5 animate-spin" /> {tr('common.loading')}
          </span>
        )}
        {!moving && !fixed && (
          <div className="absolute top-2 right-2 flex gap-2">
            <Button size="sm" variant="secondary" className="shadow-sm" onClick={() => setMoving(true)}>
              {center ? <Move /> : <MapPin />} {center ? tr('placePage.move') : tr('placePage.pick-spot')}
            </Button>
          </div>
        )}
      </div>
      {place.rough && !moving && (
        <div className="mt-2 flex items-center gap-2">
          <p className="min-w-0 flex-1 px-1 text-xs text-muted-foreground">{tr('common.location-approx')}</p>
          <Button size="sm" variant="ghost" onClick={() => place.geo && onGeo(formatGeo(place.geo))}>
            {tr('placePage.correct')}
          </Button>
        </div>
      )}
      {moving && (
        <div className="mt-2 flex items-center gap-2">
          <p className="min-w-0 flex-1 px-1 text-xs text-muted-foreground">{tr('placePage.move-hint')}</p>
          <Button size="sm" variant="ghost" onClick={stop}>
            {tr('common.cancel')}
          </Button>
          <Button size="sm" onClick={save} disabled={!moved}>
            {tr('common.save')}
          </Button>
        </div>
      )}
    </div>
  )
}

/** "50.73743, 7.09820" typed or pasted from another map; saved when the field is left. */
export function GeoRow({ place, onGeo }: { place: Spot; onGeo: SetGeo }) {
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
    if (geo) onGeo(formatGeo(geo))
    else setText(saved)
  }
  return (
    <div className="px-3 py-2">
      <div className="flex items-center gap-3">
        <span className="shrink-0 text-sm text-muted-foreground">{tr('common.location')}</span>
        <input
          className={cn(fieldBox, 'h-8 min-w-0 flex-1 px-2 text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring/40')}
          aria-label={tr('placePage.coordinates')}
          placeholder={hasParts(place.parts) ? tr('placePage.from-address') : '50.73743, 7.09820'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        {place.geo && hasParts(place.parts) && (
          <button className="shrink-0 text-muted-foreground hover:text-foreground" title={tr('placePage.use-address')} aria-label={tr('placePage.use-address')} onClick={() => onGeo('')}>
            <X className="size-4" />
          </button>
        )}
      </div>
      {bad && <p className="mt-1 text-xs text-destructive">{tr('placePage.coordinates-example')}</p>}
    </div>
  )
}

/** Kilometres around a spot in which a photo was taken there. */
const NEAR = 0.12
/** How many events are listed until all are asked for. */
const FIRST_EVENTS = 5

/** What is there says what the place is: the categories of its organisations, only to read. */
function InheritedCategories({ orgs }: { orgs: AddressEntry[] }) {
  const { doc, select } = useApp()
  const now = orgs.filter((o) => !endedBy(String(o.prop.get('end') ?? ''))).flatMap((o) => categoriesOf(doc, o.t).filter((c) => !c.past))
  const all = [...new Map(now.map((c) => [c.id, c])).values()]
  if (!all.length) return null
  return (
    <div className="mt-2 flex max-w-full flex-wrap justify-center gap-1.5">
      {all.map((c) => (
        <button key={c.id} className="flex h-7 max-w-full items-center gap-1.5 rounded-full bg-black/5 px-2.5 text-xs transition hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15" onClick={() => select({ kind: 'orgCategory', id: c.id })}>
          <Mark mark={c.mark} className="text-sm leading-none" />
          <span className="truncate">{c.label}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * A place in the sheet: where it is, and everything with this address. Opened by its id, or by the
 * address of a house, which becomes a thing only when something is set about it.
 */
export function PlacePage({ id, parts: house, from }: { id?: string; parts?: AddressParts; from?: string }) {
  const { doc, user, select, clickThing } = useApp(), wide = useWide()
  useMediaVersion()
  const [editName, setEditName] = useState(false)
  const [allEvents, setAllEvents] = useState(false)
  const known = id ? getThing(doc, id) : undefined
  if (id && !known) return <p className="p-4 text-sm text-muted-foreground">{tr('common.not-found')}</p>
  const info = known ? placeInfo(doc, id!, known) : placesAt(doc, house ?? {})[0]
  const t = info?.t
  const here = addressesAt(doc, { id: info?.id, parts: info?.parts ?? house ?? {} })
  // as much of the address as anybody there knows (country, part of town)
  const fullest = here.map((e) => partsOf(e.prop)).sort((a, b) => Object.values(b).filter(Boolean).length - Object.values(a).filter(Boolean).length)[0]
  const { extended: _, ...bare } = { ...(fullest ?? {}), ...house }
  const place: Spot = info ?? { name: '', parts: bare }
  /** the thing of this place, made now if there is none */
  const thing = () => t ?? getThing(doc, createPlace(doc, user, { parts: place.parts }))!
  const setGeo: SetGeo = (geo) => doc.transact(() => setSpot(doc, user, thing(), geo))
  const deleted = !!t?.get('deletedAt')
  const adr = propsOf(t, 'adr')[0]
  const of = (kind: string) => here.filter((v) => kindOf(v.t) === kind)
  const people = byPerson(of(KIND.person)), orgs = byPerson(of(KIND.org))
  const events = [...new Set(of(KIND.event).map((v) => v.id))].map((e) => eventOf(e, getThing(doc, e)!)).sort(newestFirst)
  // big: also what was only taken there
  const spot = placeSpot(place), near = wide && spot.kind === 'house' ? spot.center : undefined
  if (near) want({ box: boxOf(near, NEAR * 1000) })
  if (wide && info) want(photosOn(doc, info.id))
  const linked = new Set(wide && info ? mediaWith(doc, info.id) : [])
  const photos = wide ? library().live.filter((m) => {
    const at = near && m.props.geo ? parseGeo(m.props.geo) : undefined
    return hasPicture(m) && (linked.has(m) || (!!at && kmBetween(near!, at) < NEAR))
  }) : []
  const query = placeQuery(place)
  // named: the whole address below; else street and number large, the rest below
  const [first, ...rest] = addressLines(place.parts)
  const below = place.name ? partsText(place.parts) : linesToText(rest)
  /** gives a person, an organisation or an event this place as an address */
  const addTo = (other: string, label?: string) => addAddress(doc, user, other, linkTo(place), label)
  const open = (ms: AddressEntry[]) => () => clickThing(ms[0].id, false)
  const about = (ms: AddressEntry[]) => aboutThing(doc, ms[0].id)
  const rows = (list: AddressEntry[][]) => list.map((ms) => <PersonRow key={ms[0].id} matches={ms} where={false} onOpen={open(ms)} />)
  const icons = [...new Set(orgs.map((ms) => orgMark(ms[0].t)).filter(Boolean))]
  return (
    <div className="pb-8">
      <Hero
        picture={
          <span className={cn('flex items-center justify-center rounded-full bg-background text-muted-foreground shadow-xs ring-1 ring-black/5 dark:ring-white/10', wide ? 'size-24' : 'size-16')}>
            <MapPin className={wide ? 'size-10' : 'size-7'} />
          </span>
        }
        below={
          <>
            {!wide && info && <PhotoStrip id={info.id} className="mt-3" />}
            <BackTo from={from} />
          </>
        }
      >
        <p className="mt-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{hasParts(place.parts) ? FACET_TITLE.streetAddress : tr('common.place')}</p>
        <h2 className={wide ? wideTitleClass : 'text-2xl font-semibold tracking-tight'}>{place.name || (first ? linesToText([first]) : tr('common.place-no-name'))}</h2>
        {below && <p className="text-sm text-muted-foreground">{below}</p>}
        {query && <MapButtons query={query} className="mt-2" />}
        <InheritedCategories orgs={of(KIND.org)} />
      </Hero>
      {deleted && <Notice tone="danger" className="mx-3 mb-4">{tr('common.deleted-by', { t: whoName(doc, t?.get('deletedBy')) })}</Notice>}
      <Columns>
      <Column>
      <PlaceSpot place={place} mark={icons.length === 1 ? icons[0] : ''} onGeo={setGeo} />
      {wide && photos.length > 0 && (
        <div className="mx-3 mb-4">
          <PhotoRows photos={photos} all={photos} />
        </div>
      )}
      </Column>
      <Column>
      <Group title={tr('common.where')}>
        {t && adr ? (
          <AddressRow key={`${adr[0]}${editName}`} thingId={info!.id} thing={t} def={ADDRESS} propId={adr[0]} prop={adr[1]} removable={!!place.geo} autoFocus={editName} place />
        ) : (
          <AddRow
            label={hasParts(place.parts) ? tr('placePage.name-add') : tr('placePage.name-or-address-add')}
            onClick={() => {
              const it = thing()
              if (!propsOf(it, 'adr').length) addProp(doc, user, it, 'adr')
              setEditName(true)
            }}
          />
        )}
        <GeoRow place={place} onGeo={setGeo} />
      </Group>
      {!deleted && (info || house) && <FactsSection on={[info?.id ?? placeIdOf('streetAddress', house!)]} />}
      <Notes thing={t} make={thing} />
      <FindGroup title={orgs.length ? tr('placePage.orgs-n', { n: orgs.length }) : tr('common.orgs')} items={orgs} about={about} rows={rows}>
        <PersonPicker label={tr('common.org-add')} exclude={orgs.map((ms) => ms[0].id)} kinds={[KIND.org]} onPick={(o) => addTo(o)} onCreate={(name) => addTo(findOrCreateOrg(doc, user, name))} />
      </FindGroup>
      <FindGroup title={people.length ? tr('placePage.persons-n', { n: people.length }) : tr('common.persons')} items={people} about={about} rows={rows}>
        <PersonPicker label={tr('common.person-add')} exclude={[]} kinds={[KIND.person]} choices={labelChoices(doc)} onPick={addTo} onCreate={(name, label) => addTo(createThing(doc, user, KIND.person, splitFullName(name)), label)} />
      </FindGroup>
      <Group title={events.length ? tr('common.events-n', { n: events.length }) : tr('common.events')}>
        {(allEvents ? events : events.slice(0, FIRST_EVENTS)).map((e) => (
          <EventRow key={e.id} event={e} />
        ))}
        {!allEvents && events.length > FIRST_EVENTS && (
          <button className={cn(addRowClass, 'text-primary')} onClick={() => setAllEvents(true)}>
            {tr('common.show-all-n', { n: events.length })}
          </button>
        )}
        <AddRow
          label={tr('common.event-add')}
          onClick={() => {
            const event = createEvent(doc, user)
            addTo(event)
            select({ kind: 'event', id: event })
          }}
        />
      </Group>
      </Column>
      </Columns>
      {t && (
        <>
          {/* a house stays as long as somebody has the address: deleting only takes away what was set about it */}
          <Group>
            <button
              className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50', !deleted && 'text-destructive')}
              onClick={() => {
                softDeleteThing(doc, user, info!.id, !deleted)
                if (!deleted) select({ kind: 'none' })
              }}
            >
              {deleted ? <Undo className="size-4" /> : <Trash className="size-4" />}
              {deleted ? tr('common.restore') : tr('placePage.delete')}
            </button>
          </Group>
          <DocumentsGroup id={info!.id} />
          <UsageFooter id={info!.id} stamps={t} />
        </>
      )}
    </div>
  )
}
