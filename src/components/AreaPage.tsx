import { Ellipsis, ListFilter, MapPin } from 'lucide-react'
import { useMemo } from 'react'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { areaId, metresText, parseArea } from '@/model/area'
import { addToken, sameToken, type Token } from '@/model/filter'
import { useGeoVersion } from '@/model/geoCache'
import { useMediaVersion } from '@/model/mediaStore'
import { collator, displayName, getThing, kindOf, personSubInfo } from '@/model/ops'
import { mapPeople, mapPhotos, mapSheets, mapSpots } from '@/model/onMap'
import { orgSubInfo } from '@/model/orgTree'
import { KIND } from '@/model/schema'
import { useUi } from '@/state/ui'
import { ChoiceRow } from './calendar/setting-row'
import { Group } from './Grouped'
import { MediaCrop } from './photo/MediaView'
import { showPhoto } from './photo/open'
import { EmojiTile, PlaceRow } from './PlaceParts'
import { ThingAvatar } from './ThingAvatar'
import { Button } from './ui/button'

/** Up to four rows of four; the last one leads to all of them. */
const PHOTOS = 16
const RADII = [100, 250, 500, 1000, 2500, 5000, 10_000]

/** The photos view with only what was taken in this circle; everything else that was chosen stays. */
export function useAreaPhotos() {
  const { filter, setView } = useApp()
  return (id: string) => {
    setView('all')
    useUi.getState().go({ view: 'photos', photoPage: 'all', filter: { ...addToken(filter, { k: 'area', id }), query: filter.query } })
  }
}

/** Everything the map shows in one circle: a stack that was opened (mapThings.ts). */
export function AreaPage({ id }: { id: string }) {
  const { doc, filter, setFilter, select } = useApp()
  const show = useUi((u) => u.mapShow)
  const version = useDocVersion(doc, { throttleMs: 500 }), geo = useGeoVersion(), media = useMediaVersion()
  const allPhotos = useAreaPhotos()
  const token: Token = { k: 'area', id }, area = parseArea(id)
  const { photos, people, orgs, places, addresses } = useMemo(() => {
    const inside = { ...addToken(filter, { k: 'area', id }), query: filter.query }
    const { places: at, spots } = mapPeople(doc, inside, show)
    const things = [...new Set([...at.flatMap((p) => p.ids), ...spots.map((s) => s.id)])].sort((a, b) => collator.compare(displayName(getThing(doc, a)), displayName(getThing(doc, b))))
    const places = mapSpots(doc, inside, show)
    return {
      photos: [...mapSheets(doc, inside, show).map((x) => x.l.m), ...mapPhotos(doc, inside, show).map((x) => x.m)],
      people: things.filter((x) => kindOf(getThing(doc, x)) !== KIND.org),
      orgs: things.filter((x) => kindOf(getThing(doc, x)) === KIND.org),
      places: places.map((x) => x.p),
      // where people are; a place somebody set stands above already
      addresses: at.filter((p) => p.target && !places.some((x) => Math.abs(x.at[0] - p.at[0]) < 5e-5 && Math.abs(x.at[1] - p.at[1]) < 5e-5)),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, geo, media, filter, show, id])
  const list = photos.map((m) => m.id)
  const rows = (ids: string[]) =>
    ids.map((x) => {
      const t = getThing(doc, x), sub = kindOf(t) === KIND.org ? orgSubInfo(doc, x, t) : personSubInfo(doc, x, t)
      return (
        <button key={x} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/50" onClick={() => select({ kind: 'things', ids: [x] })}>
          <ThingAvatar thing={t} size={36} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{displayName(t)}</span>
            {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
          </span>
        </button>
      )
    })
  return (
    <div className="pt-2 pb-8">
      <Group>
        <ChoiceRow
          label="Umkreis"
          icon={<MapPin />}
          value={String(area.m)}
          options={[...new Set([area.m, ...RADII])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: metresText(m) }))}
          onChange={(m) => useUi.getState().replace({ kind: 'area', id: areaId({ ...area, m: Number(m) }) })}
        />
      </Group>
      {!filter.tokens.some((t) => sameToken(t, token)) && (
        <div className="mx-3 mb-4 flex justify-center">
          <Button size="sm" variant="secondary" className="rounded-full bg-background shadow-xs" onClick={() => setFilter({ ...addToken(filter, token), query: filter.query })}>
            <ListFilter /> Danach filtern
          </Button>
        </div>
      )}
      {photos.length > 0 && (
        <Group title={`Fotos · ${photos.length.toLocaleString('de')}`}>
          <div className="grid grid-cols-4 gap-1.5 p-2">
            {photos.slice(0, PHOTOS - 1).map((m) => (
              <button key={m.id} data-media={m.id} className="aspect-square overflow-hidden rounded-lg transition hover:scale-[1.03] active:scale-95" title={m.props.title || 'Foto öffnen'} onClick={(e) => showPhoto(m.id, { from: e.currentTarget, list })}>
                <MediaCrop m={m} size={96} className="size-full" />
              </button>
            ))}
            <button className="flex aspect-square items-center justify-center rounded-lg bg-foreground/[0.07] transition hover:bg-foreground/[0.12]" title={`Alle Fotos (${photos.length})`} aria-label={`Alle Fotos (${photos.length})`} onClick={() => allPhotos(id)}>
              <Ellipsis className="size-5" />
            </button>
          </div>
        </Group>
      )}
      {people.length > 0 && <Group title={`Personen · ${people.length}`}>{rows(people)}</Group>}
      {orgs.length > 0 && <Group title={`Organisationen · ${orgs.length}`}>{rows(orgs)}</Group>}
      {places.length + addresses.length > 0 && (
        <Group title={`Orte · ${places.length + addresses.length}`}>
          {places.map((p) => (
            <PlaceRow key={p.id} place={p} />
          ))}
          {addresses.map((p) => (
            <button key={p.key} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/50" onClick={() => select({ kind: 'adr', facet: p.target!.facet, parts: p.target!.parts })}>
              <EmojiTile />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
            </button>
          ))}
        </Group>
      )}
      {!photos.length && !people.length && !orgs.length && !places.length && !addresses.length && <p className="p-4 text-center text-sm text-muted-foreground">Hier ist nichts.</p>}
    </div>
  )
}
