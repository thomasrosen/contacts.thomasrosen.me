import { locale, tr } from '@/i18n'
import { ListRow, RowText } from '@/components/ListRow'
import { Ellipsis, ListFilter, MapPin } from '@/components/icons'
import { useMemo, useState } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { areaId, inArea, metresText, parseArea, parseRadius, radiusIdeas } from '@/model/area'
import { addToken, sameToken, type Token } from '@/model/filter'
import { useGeoVersion } from '@/model/geoCache'
import { useManyPhotos } from '@/model/mediaMany'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { collator, displayName, getThing, kindOf, personSubInfo } from '@/model/ops'
import { aboutThing } from '@/model/listFind'
import { eventSpots, placesAsked } from '@/model/eventSpots'
import { mapPeople, mapSheets, mapSpots, showFor } from '@/model/onMap'
import { orgSubInfo } from '@/model/orgTree'
import { KIND } from '@/model/schema'
import { useUi } from '@/state/ui'
import { SettingRow } from './calendar/setting-row'
import { EventRow } from './EventRow'
import { Group } from './Grouped'
import { addressTarget } from './lifeTarget'
import { FindGroup } from './ListFind'
import { MediaCrop } from './photo/MediaView'
import { showPhoto } from './photo/open'
import { PlaceRow } from './PlaceParts'
import { PlaceSign } from './PlaceSign'
import { TextSuggest } from './TextSuggest'
import { ThingAvatar } from './ThingAvatar'
import { Button } from './ui/button'

/** Up to four rows of four; the last one leads to all of them. */
const PHOTOS = 16

/** The photos view with only what was taken in this circle; everything else that was chosen stays. */
export function useAreaPhotos() {
  const { filter, setView } = useApp()
  return (id: string) => {
    setView('all')
    useUi.getState().go({ view: 'photos', photoPage: 'all', filter: { ...addToken(filter, { k: 'area', id }), query: filter.query } })
  }
}

/** How far around: any number in m or km, with a few to choose from. Counts once it is chosen or typed to the end. */
function RadiusRow({ m, onChange }: { m: number; onChange: (m: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  const done = (text: string) => {
    const far = parseRadius(text, m)
    setTyped(null)
    if (far && far !== m) onChange(far)
  }
  return (
    <SettingRow label={tr('common.radius')} icon={<MapPin />}>
      <span
        className="min-w-0 flex-1"
        onFocus={(e) => e.target instanceof HTMLInputElement && e.target.select()}
        // with a suggestion marked, Enter takes that one
        onKeyDown={(e) => e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.target.getAttribute('aria-activedescendant') && e.target.blur()}
      >
        <TextSuggest
          title={tr('area.radius-hint')}
          className="[&>button]:opacity-100"
          inputClassName="text-right text-muted-foreground tabular-nums focus:text-foreground"
          value={typed ?? metresText(m)}
          suggestions={radiusIdeas(typed ?? '', m)}
          onChange={setTyped}
          onPick={done}
          onBlur={done}
        />
      </span>
    </SettingRow>
  )
}

/** Everything the map shows in one circle: a stack that was opened (mapThings.ts). */
export function AreaPage({ id }: { id: string }) {
  const { doc, filter, setFilter, select } = useApp()
  const shown = useUi((u) => u.mapShow), show = useMemo(() => showFor(filter, shown), [filter, shown])
  const version = useDocVersion(doc, { throttleMs: 500 }), geo = useGeoVersion(), media = useMediaVersion()
  const allPhotos = useAreaPhotos()
  const token: Token = { k: 'area', id }, area = parseArea(id)
  const inside = useMemo(() => ({ ...addToken(filter, { k: 'area', id }), query: filter.query }), [filter, id])
  const { list: taken } = useManyPhotos(doc, show.photos ? inside : null, false, version, true)
  const { sheets, people, orgs, places, addresses, here } = useMemo(() => {
    const { places: at, spots } = mapPeople(doc, inside, show)
    const things = [...new Set([...at.flatMap((p) => p.ids), ...spots.map((s) => s.id)])].sort((a, b) => collator.compare(displayName(getThing(doc, a)), displayName(getThing(doc, b))))
    const places = mapSpots(doc, inside, show), event = placesAsked(inside)
    return {
      // only where one event took place is on the map
      here: event ? eventSpots(doc, event).spots.filter((s) => inArea(area, s.at)) : [],
      sheets: mapSheets(doc, inside, show).map((x) => x.l.m),
      people: things.filter((x) => kindOf(getThing(doc, x)) !== KIND.org),
      orgs: things.filter((x) => kindOf(getThing(doc, x)) === KIND.org),
      places: places.map((x) => x.p),
      // where people are; a place somebody set stands above already
      addresses: at.filter((p) => p.target && !places.some((x) => Math.abs(x.at[0] - p.at[0]) < 5e-5 && Math.abs(x.at[1] - p.at[1]) < 5e-5)),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, geo, media, inside, show])
  const setRadius = (m: number) => {
    const next = areaId({ ...area, m })
    useUi.getState().replace({ kind: 'area', id: next })
    // when it is the filter already, that goes along
    if (filter.tokens.some((t) => sameToken(t, token))) setFilter({ ...addToken(filter, { k: 'area', id: next }), query: filter.query })
  }
  const photos = [...sheets, ...taken], list = photos.map((m) => m.id)
  const rows = (ids: string[]) =>
    ids.map((x) => {
      const t = getThing(doc, x), sub = kindOf(t) === KIND.org ? orgSubInfo(doc, x, t) : personSubInfo(doc, x, t)
      return (
        <ListRow key={x} onClick={() => select({ kind: 'things', ids: [x] })}>
          <ThingAvatar thing={t} size={36} />
          <RowText title={displayName(t)} sub={sub} />
        </ListRow>
      )
    })
  return (
    <div className="pt-2 pb-8">
      <Group>
        <RadiusRow m={area.m} onChange={setRadius} />
      </Group>
      {!filter.tokens.some((t) => sameToken(t, token)) && (
        <div className="mx-3 mb-4 flex justify-center">
          <Button size="sm" variant="secondary" className="rounded-full bg-background shadow-xs" onClick={() => setFilter({ ...addToken(filter, token), query: filter.query })}>
            <ListFilter /> {tr('common.filter-by-this')}
          </Button>
        </div>
      )}
      {photos.length > 0 && (
        <Group title={tr('area.photos-n', { n: photos.length.toLocaleString(locale) })}>
          <div className="grid grid-cols-4 gap-1.5 p-2">
            {photos.slice(0, PHOTOS - 1).map(({ id }) => {
              const m = mediaOf(id)
              return (
                <button key={id} data-media={id} className="aspect-square overflow-hidden rounded-lg bg-foreground/5 transition hover:scale-[1.03] active:scale-95" title={m?.props.title || tr('common.photo-open')} onClick={(e) => showPhoto(id, { from: e.currentTarget, list })}>
                  {m && <MediaCrop m={m} size={96} className="size-full" />}
                </button>
              )
            })}
            <button className="flex aspect-square items-center justify-center rounded-lg bg-foreground/[0.07] transition hover:bg-foreground/[0.12]" title={tr('common.all-photos', { n: photos.length })} aria-label={tr('common.all-photos', { n: photos.length })} onClick={() => allPhotos(id)}>
              <Ellipsis className="size-5" />
            </button>
          </div>
        </Group>
      )}
      {people.length > 0 && <FindGroup title={tr('area.persons-n', { n: people.length })} items={people} about={(x) => aboutThing(doc, x)} rows={rows} />}
      {orgs.length > 0 && <FindGroup title={tr('area.orgs-n', { n: orgs.length })} items={orgs} about={(x) => aboutThing(doc, x)} rows={rows} />}
      {here.length > 0 && (
        <Group title={tr('area.places-n', { x: here.length })}>
          {here.map(({ key, e, mark, name, prop, of }) =>
            e ? (
              <EventRow key={key} event={e} />
            ) : (
              <ListRow key={key} onClick={() => select(addressTarget(doc, prop, of) ?? { kind: 'event', id: placesAsked(filter)! })}>
                <PlaceSign mark={mark} />
                <RowText title={name} />
              </ListRow>
            ),
          )}
        </Group>
      )}
      {places.length + addresses.length > 0 && (
        <Group title={tr('area.places-n', { x: places.length + addresses.length })}>
          {places.map((p) => (
            <PlaceRow key={p.id} place={p} />
          ))}
          {addresses.map((p) => (
            <ListRow key={p.key} onClick={() => select({ kind: 'adr', facet: p.target!.facet, parts: p.target!.parts })}>
              <PlaceSign />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
            </ListRow>
          ))}
        </Group>
      )}
      {!photos.length && !people.length && !orgs.length && !places.length && !addresses.length && !here.length && <p className="p-4 text-center text-sm text-muted-foreground">{tr('area.nothing-here')}</p>}
    </div>
  )
}
