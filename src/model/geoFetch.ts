import { askMain } from './door'
import { countryName } from './address'
import { geoEntry, saveGeo } from './geoCache'
import {
  buildEntry,
  fromGeoJson,
  missingEntry,
  overpassLines,
  type GeoEntry,
  type GeoTarget,
  type LngLat,
  type OverpassElement,
  type RawFeature,
} from './geoData'

/*
 * Fetches the map data of a place from OpenStreetMap (through the worker, see src/server/geo.ts:
 * cached there, spaced out, one identifiable client), turns it into a small entry in the browser
 * (simplifying is done here, not on the server) and stores it for everyone (geoCache.ts).
 *
 *   outline / position: Nominatim (`/api/geo/place`, with a simplified outline)
 *   a whole street: Overpass (`/api/geo/overpass`)
 *
 * What is around a place is not loaded here: that is in the tiles of the map (tiles.ts).
 *
 * One place at a time; a busy server answers 503 and the queue waits and tries again.
 */

type NominatimHit = {
  osm_type?: string
  osm_id?: number
  lat: string
  lon: string
  name?: string
  boundingbox?: [string, string, string, string]
  geojson?: Parameters<typeof fromGeoJson>[0]
  addresstype?: string
  category?: string
  type?: string
}

class Busy extends Error {
  wait: number
  constructor(wait: number) {
    super('busy')
    this.wait = wait
  }
}

async function getJson<T>(path: string, params: Record<string, string>): Promise<T> {
  const q = new URLSearchParams(params)
  const res = await askMain(`${path}?${q}`)
  if (res.status === 503 || res.status === 429) throw new Busy(Math.min(Number(res.headers.get('retry-after') ?? 5), 120) * 1000)
  if (!res.ok) throw new Error(`OSM ${res.status}`)
  return res.json()
}

const place = (params: Record<string, string>) => getJson<NominatimHit[]>('/api/geo/place', params)

async function overpass(query: string): Promise<OverpassElement[]> {
  let data = await getJson<{ elements?: OverpassElement[]; remark?: string }>('/api/geo/overpass', { data: query })
  // a timed out query comes back as an empty answer with a remark (and was cached): ask once more
  if (data.remark && /error|timed out|out of memory/i.test(data.remark)) data = await getJson('/api/geo/overpass', { data: query, fresh: '1' })
  if (data.remark && /error|timed out|out of memory/i.test(data.remark)) throw new Error('Overpass: ' + data.remark)
  return data.elements ?? []
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
const centerOf = (h: NominatimHit): LngLat => [Number(h.lon), Number(h.lat)]
const roadClass = (el: OverpassElement) => {
  const h = el.tags?.highway ?? ''
  const base = h.replace(/_link$/, '')
  return ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].includes(base) ? base : 'minor'
}

// ---------------------------------------------------------------- per kind

async function fetchCountry(t: GeoTarget): Promise<GeoEntry> {
  const cc = t.parts.country!.toLowerCase()
  const hits = await place({ countrycodes: cc, featureType: 'country', country: cc, polygon_threshold: '0.01' })
  const h = hits[0]
  if (!h) return missingEntry(t)
  return buildEntry(t, fromGeoJson(h.geojson, 'border'), { center: centerOf(h), osm: osmId(h), name: countryName(cc.toUpperCase()) })
}

async function fetchRegion(t: GeoTarget): Promise<GeoEntry> {
  const hits = await place({ state: t.parts.region!, countrycodes: t.parts.country!.toLowerCase(), polygon_threshold: '0.003' })
  const h = hits[0]
  if (!h) return missingEntry(t)
  return buildEntry(t, fromGeoJson(h.geojson, 'border'), { center: centerOf(h), osm: osmId(h) })
}

async function fetchCity(t: GeoTarget): Promise<GeoEntry> {
  const params: Record<string, string> = { city: t.parts.locality!, countrycodes: t.parts.country!.toLowerCase(), featureType: 'settlement', polygon_threshold: '0.0004' }
  if (t.parts.region) params.state = t.parts.region
  let hits = await place(params)
  if (!hits.length && params.state) {
    delete params.state
    hits = await place(params)
  }
  const h = hits[0]
  if (!h) return missingEntry(t)
  return buildEntry(t, fromGeoJson(h.geojson, 'outline'), { center: centerOf(h), osm: osmId(h), name: h.name })
}

async function fetchArea(t: GeoTarget): Promise<GeoEntry> {
  const name = t.parts.neighbourhood ?? t.parts.sublocality ?? t.parts.cityDistrict ?? t.parts.county ?? ''
  const hits = t.parts.county && !t.parts.locality
    ? await place({ county: name, countrycodes: t.parts.country!.toLowerCase(), polygon_threshold: '0.001' })
    : await place({ q: `${name}, ${t.parts.locality}`, countrycodes: t.parts.country!.toLowerCase(), polygon_threshold: '0.0001' })
  // a named area, not a shop or club of the same name
  const h = hits.find((x) => x.category === 'boundary' || x.category === 'place' || x.category === 'landuse') ?? hits[0]
  if (!h) return missingEntry(t)
  return buildEntry(t, fromGeoJson(h.geojson, 'outline'), { center: centerOf(h), osm: osmId(h), name: h.name })
}

async function fetchStreet(t: GeoTarget): Promise<GeoEntry> {
  const params: Record<string, string> = { street: t.parts.street!, city: t.parts.locality!, countrycodes: t.parts.country!.toLowerCase(), polygon_threshold: '0' }
  if (t.parts.postalCode) params.postalcode = t.parts.postalCode
  let hits = await place(params)
  if (!hits.length && params.postalcode) {
    delete params.postalcode
    hits = await place(params)
  }
  const h = hits.find((x) => x.category === 'highway') ?? hits[0]
  if (!h) return missingEntry(t)
  const [lon, lat] = centerOf(h)
  const name = esc(h.name || t.parts.street!)
  // the whole street (OSM splits it into many ways)
  let raw: RawFeature[]
  try {
    const street = await overpass(`[out:json][timeout:40];way[highway][name="${name}"](around:1500,${lat},${lon});out tags geom;`)
    raw = overpassLines(street, 'street', roadClass, true)
    if (!street.length) raw.push(...fromGeoJson(h.geojson, 'street'))
  } catch (e) {
    if (e instanceof Busy) throw e
    // Overpass unreachable: the part of the street Nominatim knows
    raw = fromGeoJson(h.geojson, 'street')
  }
  for (const r of raw) if (r.main) r.n = h.name || t.parts.street
  return buildEntry(t, raw, { center: [lon, lat], osm: osmId(h) })
}

async function fetchHouse(t: GeoTarget): Promise<GeoEntry> {
  const params: Record<string, string> = {
    street: `${t.parts.houseNumber} ${t.parts.street}`,
    city: t.parts.locality!,
    countrycodes: t.parts.country!.toLowerCase(),
    polygon_threshold: '0',
  }
  if (t.parts.postalCode) params.postalcode = t.parts.postalCode
  let hits = await place(params)
  if (!hits.length && params.postalcode) {
    delete params.postalcode
    hits = await place(params)
  }
  const h = hits[0]
  if (!h) return missingEntry(t)
  const own = h.geojson?.type === 'Polygon' || h.geojson?.type === 'MultiPolygon' ? fromGeoJson(h.geojson, 'building') : []
  return buildEntry(t, own, { center: centerOf(h), osm: osmId(h), name: [t.parts.street, t.parts.houseNumber].join(' ') })
}

const osmId = (h: NominatimHit) => (h.osm_type && h.osm_id ? `${h.osm_type[0].toUpperCase()}${h.osm_id}` : undefined)

/** Fetches one place (no queue, no retries). */
async function fetchPlace(t: GeoTarget): Promise<GeoEntry> {
  switch (t.kind) {
    case 'country':
      return fetchCountry(t)
    case 'region':
      return fetchRegion(t)
    case 'city':
      return fetchCity(t)
    case 'area':
      return fetchArea(t)
    case 'street':
      return fetchStreet(t)
    case 'house':
      return fetchHouse(t)
  }
}

// ---------------------------------------------------------------- queue

export const hasPlace = (t: GeoTarget) => !!geoEntry(t.key)

type Job = { t: GeoTarget; force: boolean; resolve: (e: GeoEntry | null) => void }
const queue: Job[] = []
let running = false
export type GeoProgress = { done: number; total: number; failed: number; current?: string }
let progress: GeoProgress = { done: 0, total: 0, failed: 0 }
const progressListeners = new Set<(p: GeoProgress) => void>()
const report = () => progressListeners.forEach((f) => f(progress))
export const onGeoProgress = (f: (p: GeoProgress) => void) => {
  progressListeners.add(f)
  f(progress)
  return () => void progressListeners.delete(f)
}
export const geoProgress = () => progress
/** Is this place waiting or being loaded right now? */
export const isLoadingPlace = (key: string) => queue.some((j) => j.t.key === key) || runningKey === key
let runningKey = ''

async function run() {
  if (running) return
  running = true
  try {
    while (queue.length) {
      const job = queue.shift()!
      runningKey = job.t.key
      progress = { ...progress, current: job.t.label }
      report()
      let result: GeoEntry | null = null
      if (!job.force && hasPlace(job.t)) result = geoEntry(job.t.key) ?? null
      else
        for (let attempt = 0; attempt < 6 && !result; attempt++) {
          if (!navigator.onLine) break
          try {
            result = await fetchPlace(job.t)
            await saveGeo(result)
          } catch (e) {
            if (e instanceof Busy) await new Promise((r) => setTimeout(r, e.wait))
            else if (attempt >= 1) break
            else await new Promise((r) => setTimeout(r, 3000))
          }
        }
      progress = { ...progress, done: progress.done + 1, failed: progress.failed + (result ? 0 : 1) }
      report()
      job.resolve(result)
    }
  } finally {
    running = false
    runningKey = ''
    progress = { done: 0, total: 0, failed: 0 }
    report()
  }
}

/** Queues places to be loaded; resolves each with its entry (null if it failed). */
export function loadPlaces(targets: GeoTarget[], opts: { force?: boolean } = {}): Promise<(GeoEntry | null)[]> {
  const fresh = targets.filter((t) => !queue.some((j) => j.t.key === t.key))
  const promises = fresh.map(
    (t) => new Promise<GeoEntry | null>((resolve) => queue.push({ t, force: !!opts.force, resolve })),
  )
  progress = { ...progress, total: progress.total + fresh.length }
  report()
  void run()
  return Promise.all(promises)
}

/** Somebody looks at this place: it comes before all others that wait. */
export function loadPlaceNow(t: GeoTarget) {
  if (runningKey === t.key) return
  if (!queue.some((j) => j.t.key === t.key)) void loadPlaces([t])
  const i = queue.findIndex((j) => j.t.key === t.key)
  if (i > 0) queue.unshift(...queue.splice(i, 1))
}

/** Stops what is still waiting (what is loaded stays). */
export function cancelGeoLoading() {
  const dropped = queue.splice(0)
  for (const j of dropped) j.resolve(null)
  progress = { ...progress, total: progress.total - dropped.length }
  report()
}
