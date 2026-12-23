import { countryName } from './address'
import { geoEntry, saveGeo } from './geoCache'
import {
  buildEntry,
  fromGeoJson,
  missingEntry,
  overpassAreas,
  overpassGroups,
  overpassLines,
  ringArea,
  spotCenter,
  type GeoEntry,
  type GeoTarget,
  type LngLat,
  type OverpassElement,
  type RawFeature,
} from './geoData'

/*
 * Fetches the map data of a place from OpenStreetMap (through the worker, see worker/geo.ts:
 * cached there, spaced out, one identifiable client), turns it into a small entry in the browser
 * (simplifying is done here, not on the server) and stores it for everyone (geoCache.ts).
 *
 *   outline / position: Nominatim (`/api/geo/place`, with a simplified outline)
 *   surroundings, streets, buildings: Overpass (`/api/geo/overpass`)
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

let accessKey = ''
export const setGeoFetchKey = (key: string) => {
  accessKey = key
}

async function getJson<T>(path: string, params: Record<string, string>): Promise<T> {
  const q = new URLSearchParams(params)
  q.set('key', accessKey)
  const res = await fetch(`${path}?${q}`)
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
/** south, west, north, east (Overpass order) around a centre, at most `maxKm` across. */
function bboxAround(h: NominatimHit, maxKm: number): string {
  const [lon, lat] = centerOf(h)
  const dLat = maxKm / 2 / 111
  const dLon = dLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180))
  let [s, n, w, e] = h.boundingbox?.map(Number) ?? [lat, lat, lon, lon]
  s = Math.max(s, lat - dLat)
  n = Math.min(n, lat + dLat)
  w = Math.max(w, lon - dLon)
  e = Math.min(e, lon + dLon)
  const f = (x: number) => x.toFixed(5)
  return `${f(s)},${f(w)},${f(n)},${f(e)}`
}

const roadClass = (el: OverpassElement) => {
  const h = el.tags?.highway ?? ''
  const base = h.replace(/_link$/, '')
  return ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].includes(base) ? base : 'minor'
}
const STREETS = '^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian)$'

// ---------------------------------------------------------------- per kind

async function fetchCountry(t: GeoTarget): Promise<GeoEntry> {
  const cc = t.parts.country!.toLowerCase()
  const hits = await place({ countrycodes: cc, featureType: 'country', country: cc, polygon_threshold: '0.01' })
  const h = hits[0]
  if (!h) return missingEntry(t)
  return buildEntry(t, fromGeoJson(h.geojson, 'border'), { center: centerOf(h), around: false, osm: osmId(h), name: countryName(cc.toUpperCase()) })
}

async function fetchRegion(t: GeoTarget): Promise<GeoEntry> {
  const hits = await place({ state: t.parts.region!, countrycodes: t.parts.country!.toLowerCase(), polygon_threshold: '0.003' })
  const h = hits[0]
  if (!h) return missingEntry(t)
  return buildEntry(t, fromGeoJson(h.geojson, 'border'), { center: centerOf(h), around: false, osm: osmId(h) })
}

/** Rivers, lakes, big parks and forests, main roads within a box (a city or an area). */
async function surroundings(bbox: string, big: boolean): Promise<RawFeature[]> {
  const roads = big ? '^(motorway|trunk|primary)$' : '^(motorway|trunk|primary|secondary|tertiary)$'
  const q =
    `[out:json][timeout:90][bbox:${bbox}];` +
    `way[waterway~"^(river|canal)$"];out tags geom;out count;` +
    `(way[natural=water];relation[natural=water];way[landuse=reservoir];);out tags geom;out count;` +
    `(way[leisure=park][name];relation[leisure=park][name];way[leisure=garden][name];);out tags geom;out count;` +
    `(way[landuse=forest][name];relation[landuse=forest];way[natural=wood][name];relation[natural=wood];);out tags geom;out count;` +
    `way[highway~"${roads}"];out tags geom;`
  const [rivers = [], water = [], parks = [], forests = [], roadEls = []] = overpassGroups(await overpass(q))
  // only what is big enough to matter at the zoom the place is seen at
  const minWater = big ? 60_000 : 5_000
  const minPark = big ? 80_000 : 3_000
  const minForest = big ? 300_000 : 20_000
  return [
    ...overpassAreas(water, 'water', minWater),
    ...overpassAreas(forests, 'forest', minForest),
    ...overpassAreas(parks, 'park', minPark),
    ...overpassLines(rivers, 'river', (el) => el.tags?.waterway),
    ...overpassLines(roadEls, 'road', roadClass),
  ]
}

/** Adds the surroundings; false if Overpass is unreachable (the outline is kept, surroundings can come later). */
async function withSurroundings(raw: RawFeature[], get: () => Promise<RawFeature[]>) {
  try {
    raw.push(...(await get()))
    return true
  } catch (e) {
    if (e instanceof Busy) throw e
    return false
  }
}

async function fetchCity(t: GeoTarget, around: boolean): Promise<GeoEntry> {
  const params: Record<string, string> = { city: t.parts.locality!, countrycodes: t.parts.country!.toLowerCase(), featureType: 'settlement', polygon_threshold: '0.0004' }
  if (t.parts.region) params.state = t.parts.region
  let hits = await place(params)
  if (!hits.length && params.state) {
    delete params.state
    hits = await place(params)
  }
  const h = hits[0]
  if (!h) return missingEntry(t)
  const raw = fromGeoJson(h.geojson, 'outline')
  if (around) around = await withSurroundings(raw, () => surroundings(bboxAround(h, 40), true))
  return buildEntry(t, raw, { center: centerOf(h), around, osm: osmId(h), name: h.name })
}

async function fetchArea(t: GeoTarget, around: boolean): Promise<GeoEntry> {
  const name = t.parts.neighbourhood ?? t.parts.sublocality ?? t.parts.cityDistrict ?? t.parts.county ?? ''
  const hits = t.parts.county && !t.parts.locality
    ? await place({ county: name, countrycodes: t.parts.country!.toLowerCase(), polygon_threshold: '0.001' })
    : await place({ q: `${name}, ${t.parts.locality}`, countrycodes: t.parts.country!.toLowerCase(), polygon_threshold: '0.0001' })
  // a named area, not a shop or club of the same name
  const h = hits.find((x) => x.category === 'boundary' || x.category === 'place' || x.category === 'landuse') ?? hits[0]
  if (!h) return missingEntry(t)
  const raw = fromGeoJson(h.geojson, 'outline')
  if (around) around = await withSurroundings(raw, () => surroundings(bboxAround(h, 8), false))
  return buildEntry(t, raw, { center: centerOf(h), around, osm: osmId(h), name: h.name })
}

async function fetchStreet(t: GeoTarget, around: boolean): Promise<GeoEntry> {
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
  // the whole street (OSM splits it into many ways), and with surroundings the streets next to it
  const q =
    `[out:json][timeout:40];way[highway][name="${name}"](around:1500,${lat},${lon})->.s;.s out tags geom;out count;` +
    (around ? `(way(around.s:150)[highway~"${STREETS}"][name];- .s;);out tags geom;out count;(way(around.s:150)[leisure=park];way(around.s:150)[natural=water];);out tags geom;` : '')
  let raw: RawFeature[]
  let full = around
  try {
    const [street = [], next = [], green = []] = overpassGroups(await overpass(q))
    raw = [
      ...overpassAreas(green.filter((e) => e.tags?.natural === 'water'), 'water', 500),
      ...overpassAreas(green.filter((e) => e.tags?.leisure === 'park'), 'park', 1000),
      ...overpassLines(next, 'street', roadClass),
      ...overpassLines(street, 'street', roadClass, true),
    ]
    if (!street.length) raw.push(...fromGeoJson(h.geojson, 'street'))
  } catch (e) {
    if (e instanceof Busy) throw e
    // Overpass unreachable: the part of the street Nominatim knows (surroundings can come later)
    raw = fromGeoJson(h.geojson, 'street')
    full = false
  }
  for (const r of raw) if (r.main) r.n = h.name || t.parts.street
  return buildEntry(t, raw, { center: [lon, lat], around: full, osm: osmId(h) })
}

async function fetchHouse(t: GeoTarget, around: boolean): Promise<GeoEntry> {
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
  const [lon, lat] = centerOf(h)
  const raw: RawFeature[] = []
  const own = h.geojson?.type === 'Polygon' || h.geojson?.type === 'MultiPolygon' ? fromGeoJson(h.geojson, 'building') : []
  raw.push(...own)
  const q =
    `[out:json][timeout:25];way[building](around:${around ? 45 : 15},${lat},${lon});out tags geom;out count;` +
    (around ? `way[highway~"${STREETS}"][name](around:70,${lat},${lon});out tags geom;` : '')
  try {
    const [buildings = [], streets = []] = overpassGroups(await overpass(q))
    const polys = overpassAreas(buildings, 'building').filter((b) => ringArea(b.g[0]) < 50_000)
    const dist = (b: RawFeature) => {
      const ring = b.g[0]
      const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length
      return Math.hypot((cx - lon) * Math.cos((lat * Math.PI) / 180), cy - lat)
    }
    polys.sort((a, b) => dist(a) - dist(b))
    // the building itself, if Nominatim only knew a point: the closest one
    if (!own.length && polys[0] && dist(polys[0]) < 0.0003) raw.push({ ...polys.shift()!, main: true })
    else if (own.length) polys.shift()
    if (around) {
      // two or three houses on each side
      raw.unshift(...polys.slice(0, 6))
      raw.unshift(...overpassLines(streets, 'street', roadClass))
    }
  } catch (e) {
    if (e instanceof Busy) throw e
    // Overpass unreachable: the position is enough for now (surroundings can come later)
    around = false
  }
  const name = [t.parts.street, t.parts.houseNumber].join(' ')
  return buildEntry(t, raw, { center: [lon, lat], around, osm: osmId(h), name })
}

/** Around a bare position: buildings, streets and paths, water and green; `around`: further out. */
async function fetchSpot(t: GeoTarget, [lon, lat]: LngLat, around: boolean): Promise<GeoEntry> {
  const near = (m: number) => `(around:${around ? m * 2 : m},${lat},${lon})`
  const q =
    `[out:json][timeout:25];way[building]${near(130)};out tags geom;out count;` +
    `way[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|footway|path|cycleway)$"]${near(250)};out tags geom;out count;` +
    `(way[natural=water]${near(250)};relation[natural=water]${near(250)};);out tags geom;out count;` +
    `(way[leisure=park]${near(250)};way[leisure=garden][name]${near(250)};way[landuse=forest]${near(250)};way[natural=wood]${near(250)};);out tags geom;`
  const [buildings = [], streets = [], water = [], green = []] = overpassGroups(await overpass(q))
  const raw: RawFeature[] = [
    ...overpassAreas(water, 'water', 200),
    ...overpassAreas(green, 'park', 500),
    ...overpassAreas(buildings, 'building').filter((b) => ringArea(b.g[0]) < 50_000),
    ...overpassLines(streets, 'street', roadClass),
  ]
  return buildEntry(t, raw, { center: [lon, lat], around })
}

const osmId = (h: NominatimHit) => (h.osm_type && h.osm_id ? `${h.osm_type[0].toUpperCase()}${h.osm_id}` : undefined)

/** Fetches one place (no queue, no retries). */
export async function fetchPlace(t: GeoTarget, around: boolean): Promise<GeoEntry> {
  const spot = spotCenter(t)
  if (spot) return fetchSpot(t, spot, around)
  switch (t.kind) {
    case 'country':
      return fetchCountry(t)
    case 'region':
      return fetchRegion(t)
    case 'city':
      return fetchCity(t, around)
    case 'area':
      return fetchArea(t, around)
    case 'street':
      return fetchStreet(t, around)
    case 'house':
      return fetchHouse(t, around)
  }
}

// ---------------------------------------------------------------- queue

/** Countries never get surroundings; everything else by default does. */
export const defaultAround = (t: GeoTarget) => t.kind !== 'country' && t.kind !== 'region'

/** Already there (with surroundings, if they are wanted)? */
export function hasPlace(t: GeoTarget, around = defaultAround(t)) {
  const e = geoEntry(t.key)
  return !!e && (e.missing || !around || !!e.around || t.kind === 'country' || t.kind === 'region')
}

type Job = { t: GeoTarget; around: boolean; force: boolean; resolve: (e: GeoEntry | null) => void }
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
      if (!job.force && hasPlace(job.t, job.around)) result = geoEntry(job.t.key) ?? null
      else
        for (let attempt = 0; attempt < 6 && !result; attempt++) {
          if (!navigator.onLine) break
          try {
            result = await fetchPlace(job.t, job.around)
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
export function loadPlaces(targets: GeoTarget[], opts: { around?: boolean; force?: boolean } = {}): Promise<(GeoEntry | null)[]> {
  const fresh = targets.filter((t) => !queue.some((j) => j.t.key === t.key))
  const promises = fresh.map(
    (t) => new Promise<GeoEntry | null>((resolve) => queue.push({ t, around: opts.around ?? defaultAround(t), force: !!opts.force, resolve })),
  )
  progress = { ...progress, total: progress.total + fresh.length }
  report()
  void run()
  return Promise.all(promises)
}

/** Stops what is still waiting (what is loaded stays). */
export function cancelGeoLoading() {
  const dropped = queue.splice(0)
  for (const j of dropped) j.resolve(null)
  progress = { ...progress, total: progress.total - dropped.length }
  report()
}
