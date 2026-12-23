import { DEFAULT_COUNTRY, countryName, facetLabel, norm, type AddressParts, type AdrFacet } from './address'

/*
 * Map data for the places in the address book (see geoCache.ts for storage, geoFetch.ts for fetching).
 *
 * Not the whole world: only what belongs to addresses that exist, a bit at a time. Every place gets
 * a key built from its address parts, and under that key one small entry with its shape and, if
 * wanted, a little of its surroundings:
 *
 *   country  outline (≈1.5 km accuracy)
 *   region / area (Bundesland, Stadtteil, Kiez …)  outline
 *   city     outline; around: rivers, lakes, big parks and forests, main roads
 *   street   the street; around: the streets next to it
 *   house    the building; around: the two or three buildings on each side and the street in front
 *
 * Coordinates are simplified to what the kind needs and stored as integers (delta-encoded), so
 * entries stay a few hundred bytes (house) up to a few hundred KB (big city with surroundings).
 * Entries are a cache: they are not part of the document and have no history.
 */

export const GEO_VERSION = 1

export type GeoKind = 'country' | 'region' | 'area' | 'city' | 'street' | 'house'
/** What a feature is (decides how it is drawn). */
export type GeoClass = 'border' | 'outline' | 'street' | 'road' | 'river' | 'water' | 'park' | 'forest' | 'building'

export type GeoFeature = {
  c: GeoClass
  /** road class (motorway, trunk, primary, secondary, tertiary, minor), river/canal/stream */
  s?: string
  n?: string
  /** rings (outer first, then holes) instead of lines */
  poly?: 1
  /** part of the place itself (not of its surroundings) */
  main?: 1
  /** lines or rings, each [x0, y0, dx1, dy1, …] in units of 1/precision degrees */
  g: number[][]
}

export type GeoEntry = {
  v: number
  key: string
  kind: GeoKind
  /** what is shown as label ("Berlin", "Kastanienallee 5") */
  name: string
  center: [number, number]
  /** west, south, east, north */
  bbox: [number, number, number, number]
  /** coordinate units per degree */
  p: number
  f: GeoFeature[]
  /** surroundings were loaded too */
  around?: boolean
  /** OpenStreetMap found nothing */
  missing?: boolean
  osm?: string
  at: number
}

/** Something on the map that an address refers to, and how to look it up. */
export type GeoTarget = {
  key: string
  kind: GeoKind
  label: string
  facet: AdrFacet
  /** only the parts that define the place */
  parts: AddressParts
}

// ---------------------------------------------------------------- keys

const lc = (s: string | undefined) => norm(s).replace(/\|/g, ' ')
const countryOf = (parts: AddressParts) => (parts.country || DEFAULT_COUNTRY).toUpperCase()

const FACET_KIND: Partial<Record<AdrFacet, GeoKind>> = {
  country: 'country',
  region: 'region',
  county: 'area',
  cityDistrict: 'area',
  sublocality: 'area',
  neighbourhood: 'area',
  locality: 'city',
  street: 'street',
  streetAddress: 'house',
}

/** The map place of a facet of an address (country, town, street, house …), or null (postcode, missing parts). */
export function targetOf(facet: AdrFacet, raw: AddressParts): GeoTarget | null {
  const kind = FACET_KIND[facet]
  if (!kind) return null
  const country = countryOf(raw)
  const p: AddressParts = { country }
  const need = (...ks: (keyof AddressParts)[]) => ks.every((k) => raw[k]?.trim())
  let key: string
  switch (facet) {
    case 'country':
      key = `country:${country.toLowerCase()}`
      break
    case 'region':
      if (!need('region')) return null
      p.region = raw.region
      key = `region:${country.toLowerCase()}|${lc(raw.region)}`
      break
    case 'county':
      if (!need('county')) return null
      p.county = raw.county
      key = `area:${country.toLowerCase()}||${lc(raw.county)}`
      break
    case 'cityDistrict':
    case 'sublocality':
    case 'neighbourhood':
      if (!need(facet, 'locality')) return null
      p[facet] = raw[facet]
      p.locality = raw.locality
      key = `area:${country.toLowerCase()}|${lc(raw.locality)}|${lc(raw[facet])}`
      break
    case 'locality':
      if (!need('locality')) return null
      p.locality = raw.locality
      if (raw.region) p.region = raw.region
      key = `city:${country.toLowerCase()}|${lc(raw.locality)}`
      break
    case 'street':
      if (!need('street', 'locality')) return null
      p.street = raw.street
      p.locality = raw.locality
      if (raw.postalCode) p.postalCode = raw.postalCode
      key = `street:${country.toLowerCase()}|${lc(raw.locality)}|${lc(raw.street)}`
      break
    case 'streetAddress':
      if (!need('street', 'houseNumber', 'locality')) return null
      p.street = raw.street
      p.houseNumber = raw.houseNumber
      p.locality = raw.locality
      if (raw.postalCode) p.postalCode = raw.postalCode
      key = `house:${country.toLowerCase()}|${lc(raw.locality)}|${lc(raw.street)}|${lc(raw.houseNumber)}`
      break
    default:
      return null
  }
  const label = facet === 'country' ? countryName(country) : facetLabel(facet, p).split(', ')[0]
  return { key, kind, label, facet, parts: p }
}

const SPOT = 'spot:'
/**
 * The map around a bare position (a place without an address, or moved by hand): a square of about
 * 100 m, so moving a pin a little and places next to each other share one entry.
 */
export function spotTarget([lng, lat]: LngLat): GeoTarget {
  const at = `${lat.toFixed(3)},${lng.toFixed(3)}`
  return { key: SPOT + at, kind: 'house', label: at, facet: 'streetAddress', parts: {} }
}
/** The middle of that square, for such a target. */
export function spotCenter(t: GeoTarget): LngLat | null {
  if (!t.key.startsWith(SPOT)) return null
  const [lat, lng] = t.key.slice(SPOT.length).split(',').map(Number)
  return [lng, lat]
}

/** Fine to coarse: where an address can be put on the map. */
export const PLACE_FACETS: AdrFacet[] = ['streetAddress', 'street', 'neighbourhood', 'sublocality', 'cityDistrict', 'locality', 'county', 'region', 'country']
/** What "load all" fetches for each address (the areas in between only on request). */
export const AUTO_FACETS: AdrFacet[] = ['streetAddress', 'street', 'locality', 'country']

export function targetsOf(parts: AddressParts, facets = AUTO_FACETS): GeoTarget[] {
  return facets.map((f) => targetOf(f, parts)).filter((t): t is GeoTarget => !!t)
}

// ---------------------------------------------------------------- geometry

export type LngLat = [number, number]

/** Douglas–Peucker; tolerance in metres. */
export function simplify(points: LngLat[], toleranceM: number, closed = false): LngLat[] {
  if (points.length <= 2 || toleranceM <= 0) return points
  const lat0 = points[0][1] * (Math.PI / 180)
  const kx = Math.cos(lat0) * 111_320, ky = 110_540
  const xy = points.map(([x, y]) => [x * kx, y * ky])
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const tol2 = toleranceM * toleranceM
  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const [ax, ay] = xy[a], [bx, by] = xy[b]
    const dx = bx - ax, dy = by - ay
    const len2 = dx * dx + dy * dy
    let max = -1, idx = -1
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i]
      let d2: number
      if (len2 === 0) d2 = (px - ax) ** 2 + (py - ay) ** 2
      else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
        d2 = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2
      }
      if (d2 > max) [max, idx] = [d2, i]
    }
    if (max > tol2 && idx > 0) {
      keep[idx] = 1
      stack.push([a, idx], [idx, b])
    }
  }
  const out = points.filter((_, i) => keep[i])
  // a ring needs at least a triangle
  if (closed && out.length < 4) return points.length >= 4 ? [points[0], points[Math.floor(points.length / 3)], points[Math.floor((2 * points.length) / 3)], points[0]] : points
  return out
}

/** Area of a ring in m² (planar approximation, fine for parks and lakes). */
export function ringArea(ring: LngLat[]) {
  if (ring.length < 3) return 0
  const lat0 = ring[0][1] * (Math.PI / 180)
  const kx = Math.cos(lat0) * 111_320, ky = 110_540
  let s = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * kx * (ring[i][1] * ky) - ring[i][0] * kx * (ring[j][1] * ky)
  return Math.abs(s / 2)
}

function inRing([x, y]: LngLat, ring: LngLat[]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Joins way segments of a multipolygon relation into closed rings. */
export function joinRings(segments: LngLat[][]): LngLat[][] {
  const same = (a: LngLat, b: LngLat) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9
  const open = segments.filter((s) => s.length >= 2).map((s) => [...s])
  const rings: LngLat[][] = []
  while (open.length) {
    let cur = open.shift()!
    let grown = true
    while (!same(cur[0], cur[cur.length - 1]) && grown) {
      grown = false
      for (let i = 0; i < open.length; i++) {
        const s = open[i]
        const end = cur[cur.length - 1]
        if (same(end, s[0])) cur = cur.concat(s.slice(1))
        else if (same(end, s[s.length - 1])) cur = cur.concat([...s].reverse().slice(1))
        else if (same(cur[0], s[s.length - 1])) cur = s.slice(0, -1).concat(cur)
        else if (same(cur[0], s[0])) cur = [...s].reverse().slice(0, -1).concat(cur)
        else continue
        open.splice(i, 1)
        grown = true
        break
      }
    }
    if (cur.length >= 4 && same(cur[0], cur[cur.length - 1])) rings.push(cur)
  }
  return rings
}

/** Outer rings with the holes that lie in them: one polygon each. */
function groupRings(outers: LngLat[][], inners: LngLat[][]): LngLat[][][] {
  const polys = outers.map((o) => [o])
  for (const inner of inners) {
    const home = polys.find((p) => inRing(inner[0], p[0]))
    if (home) home.push(inner)
  }
  return polys
}

const encode = (line: LngLat[], p: number) => {
  const out: number[] = []
  let px = 0, py = 0
  for (const [x, y] of line) {
    const ix = Math.round(x * p), iy = Math.round(y * p)
    // repeated points after rounding say nothing
    if (out.length && ix === px && iy === py) continue
    out.push(ix - px, iy - py)
    px = ix
    py = iy
  }
  return out
}
export function decode(g: number[], p: number): LngLat[] {
  const out: LngLat[] = []
  let x = 0, y = 0
  for (let i = 0; i + 1 < g.length; i += 2) {
    x += g[i]
    y += g[i + 1]
    out.push([x / p, y / p])
  }
  return out
}

// ---------------------------------------------------------------- building entries

/** A raw feature in plain coordinates (before simplifying and encoding). */
export type RawFeature = { c: GeoClass; s?: string; n?: string; poly?: boolean; main?: boolean; g: LngLat[][] }

/** Accuracy per kind: how much is simplified (m) and the stored precision. */
const DETAIL: Record<GeoKind, { tol: number; around: number; p: number }> = {
  country: { tol: 1500, around: 1500, p: 1e3 },
  region: { tol: 400, around: 400, p: 1e4 },
  city: { tol: 40, around: 45, p: 1e4 },
  area: { tol: 10, around: 12, p: 1e5 },
  street: { tol: 2, around: 4, p: 1e5 },
  house: { tol: 0.3, around: 0.5, p: 1e5 },
}

export function buildEntry(target: GeoTarget, raw: RawFeature[], opts: { center?: LngLat; around: boolean; osm?: string; name?: string }): GeoEntry {
  const d = DETAIL[target.kind]
  const f: GeoFeature[] = []
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const r of raw) {
    const tol = r.main ? d.tol : d.around
    const lines = r.g
      .map((l) => simplify(l, tol, r.poly))
      .map((l) => encode(l, d.p))
      .filter((l) => l.length >= (r.poly ? 8 : 4))
    if (!lines.length) continue
    if (r.main)
      for (const l of r.g)
        for (const [x, y] of l) {
          w = Math.min(w, x)
          s = Math.min(s, y)
          e = Math.max(e, x)
          n = Math.max(n, y)
        }
    const feat: GeoFeature = { c: r.c, g: lines }
    if (r.s) feat.s = r.s
    if (r.n) feat.n = r.n
    if (r.poly) feat.poly = 1
    if (r.main) feat.main = 1
    f.push(feat)
  }
  const center = opts.center ?? (Number.isFinite(w) ? ([(w + e) / 2, (s + n) / 2] as LngLat) : ([0, 0] as LngLat))
  if (!Number.isFinite(w)) [w, s, e, n] = [center[0], center[1], center[0], center[1]]
  const r6 = (x: number) => Math.round(x * 1e6) / 1e6
  return {
    v: GEO_VERSION,
    key: target.key,
    kind: target.kind,
    name: opts.name || target.label,
    center: [r6(center[0]), r6(center[1])],
    bbox: [r6(w), r6(s), r6(e), r6(n)],
    p: d.p,
    f,
    around: opts.around || undefined,
    osm: opts.osm,
    at: Date.now(),
  }
}

export const missingEntry = (target: GeoTarget): GeoEntry => ({
  v: GEO_VERSION,
  key: target.key,
  kind: target.kind,
  name: target.label,
  center: [0, 0],
  bbox: [0, 0, 0, 0],
  p: 1,
  f: [],
  missing: true,
  at: Date.now(),
})

// ---------------------------------------------------------------- reading OSM answers

type GeoJsonGeom =
  | { type: 'Point'; coordinates: LngLat }
  | { type: 'LineString'; coordinates: LngLat[] }
  | { type: 'MultiLineString'; coordinates: LngLat[][] }
  | { type: 'Polygon'; coordinates: LngLat[][] }
  | { type: 'MultiPolygon'; coordinates: LngLat[][][] }

/** A Nominatim result's shape as features of one class. */
export function fromGeoJson(g: GeoJsonGeom | undefined, c: GeoClass, main = true): RawFeature[] {
  if (!g) return []
  switch (g.type) {
    case 'Polygon':
      return [{ c, poly: true, main, g: g.coordinates }]
    case 'MultiPolygon':
      return g.coordinates.map((rings) => ({ c, poly: true, main, g: rings }))
    case 'LineString':
      return [{ c, main, g: [g.coordinates] }]
    case 'MultiLineString':
      return [{ c, main, g: g.coordinates }]
    default:
      return []
  }
}

/** Element of an Overpass answer (`out tags geom` / `out skel geom`), or a `count` separator. */
export type OverpassElement = {
  type: 'way' | 'relation' | 'node' | 'count'
  id?: number
  tags?: Record<string, string>
  geometry?: ({ lat: number; lon: number } | null)[]
  members?: { type: string; role: string; geometry?: ({ lat: number; lon: number } | null)[] }[]
  center?: { lat: number; lon: number }
  lat?: number
  lon?: number
}

const ll = (g: ({ lat: number; lon: number } | null)[] | undefined): LngLat[] => (g ?? []).filter((p): p is { lat: number; lon: number } => !!p).map((p) => [p.lon, p.lat])
const closed = (l: LngLat[]) => l.length >= 4 && l[0][0] === l[l.length - 1][0] && l[0][1] === l[l.length - 1][1]

/** Overpass answer split at its `out count;` separators. */
export function overpassGroups(elements: OverpassElement[]): OverpassElement[][] {
  const groups: OverpassElement[][] = [[]]
  for (const el of elements) {
    if (el.type === 'count') groups.push([])
    else groups[groups.length - 1].push(el)
  }
  return groups
}

/** Lines of ways (each way its own line). */
export function overpassLines(els: OverpassElement[], c: GeoClass, sub?: (el: OverpassElement) => string | undefined, main = false): RawFeature[] {
  const out: RawFeature[] = []
  for (const el of els) {
    if (el.type !== 'way') continue
    const line = ll(el.geometry)
    if (line.length < 2) continue
    out.push({ c, s: sub?.(el), n: el.tags?.name, main, g: [line] })
  }
  return mergeLines(out)
}

/** Polygons of closed ways and multipolygon relations, at least `minArea` m². */
export function overpassAreas(els: OverpassElement[], c: GeoClass, minArea = 0, main = false): RawFeature[] {
  const out: RawFeature[] = []
  for (const el of els) {
    let polys: LngLat[][][] = []
    if (el.type === 'way') {
      const ring = ll(el.geometry)
      if (closed(ring)) polys = [[ring]]
    } else if (el.type === 'relation') {
      const outers = joinRings((el.members ?? []).filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => ll(m.geometry)))
      const inners = joinRings((el.members ?? []).filter((m) => m.type === 'way' && m.role === 'inner').map((m) => ll(m.geometry)))
      polys = groupRings(outers, inners)
    }
    for (const rings of polys) {
      if (ringArea(rings[0]) < minArea) continue
      out.push({ c, n: el.tags?.name, poly: true, main, g: rings })
    }
  }
  return out
}

/**
 * Joins lines of the same class and name that meet end to end (a street is many short ways in
 * OSM): fewer, longer lines simplify better and draw labels along the whole street.
 */
export function mergeLines(feats: RawFeature[]): RawFeature[] {
  const by = new Map<string, RawFeature[]>()
  for (const f of feats) {
    const k = `${f.c}|${f.s ?? ''}|${f.n ?? ''}|${f.main ? 1 : 0}`
    by.set(k, [...(by.get(k) ?? []), f])
  }
  const out: RawFeature[] = []
  for (const group of by.values()) {
    const key = (p: LngLat) => `${p[0]},${p[1]}`
    const lines = group.flatMap((f) => f.g.map((l) => [...l]))
    // join greedily by shared end points
    const ends = new Map<string, number[]>()
    const addEnd = (i: number) => {
      const l = lines[i]
      for (const p of [l[0], l[l.length - 1]]) ends.set(key(p), [...(ends.get(key(p)) ?? []), i])
    }
    lines.forEach((_, i) => addEnd(i))
    const used = new Uint8Array(lines.length)
    const merged: LngLat[][] = []
    for (let i = 0; i < lines.length; i++) {
      if (used[i]) continue
      used[i] = 1
      let cur = lines[i]
      for (let dir = 0; dir < 2; dir++) {
        for (;;) {
          const end = cur[cur.length - 1]
          const next = (ends.get(key(end)) ?? []).find((j) => !used[j])
          if (next === undefined) break
          used[next] = 1
          const l = lines[next]
          cur = key(l[0]) === key(end) ? cur.concat(l.slice(1)) : cur.concat([...l].reverse().slice(1))
        }
        cur = [...cur].reverse()
      }
      merged.push(cur)
    }
    out.push({ ...group[0], g: merged })
  }
  return out
}

// ---------------------------------------------------------------- reading entries for drawing

export type DrawFeature = { type: 'Feature'; properties: Record<string, string | number | boolean>; geometry: { type: 'Polygon' | 'LineString'; coordinates: LngLat[] | LngLat[][] } }

/** GeoJSON features of an entry (one per line or polygon), with its key and kind as properties. */
export function entryFeatures(e: GeoEntry): DrawFeature[] {
  const out: DrawFeature[] = []
  for (const f of e.f) {
    const props = { c: f.c, s: f.s ?? '', n: f.n ?? '', main: !!f.main, key: e.key, kind: e.kind }
    if (f.poly) out.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: f.g.map((r) => decode(r, e.p)) } })
    else for (const l of f.g) out.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: decode(l, e.p) } })
  }
  return out
}

/** Size of an entry as stored (bytes of JSON). */
export const entrySize = (e: GeoEntry) => JSON.stringify(e).length

/**
 * The part of a place to show when zooming to it: for a country or region with far-away parts
 * (France with its overseas departments, the US with Alaska and Hawaii) only the part around its
 * centre, otherwise the whole place.
 */
export function focusBox(e: GeoEntry): [number, number, number, number] {
  if (e.kind !== 'country' && e.kind !== 'region') return e.bbox
  let best: LngLat[] | null = null
  let bestArea = -1
  for (const f of e.f) {
    if (!f.main || !f.poly || !f.g[0]) continue
    const ring = decode(f.g[0], e.p)
    if (inRing(e.center, ring)) {
      best = ring
      break
    }
    const a = ringArea(ring)
    if (a > bestArea) [best, bestArea] = [ring, a]
  }
  if (!best) return e.bbox
  let w = Infinity, s = Infinity, east = -Infinity, n = -Infinity
  for (const [x, y] of best) {
    w = Math.min(w, x)
    s = Math.min(s, y)
    east = Math.max(east, x)
    n = Math.max(n, y)
  }
  return [w, s, east, n]
}
