import { locale } from '../i18n'
import { HIERARCHY, type AddressParts, type AdrPartKey } from './address'
import { onMain } from './servers'

/*
 * Address suggestions from OpenStreetMap, through the worker (/api/geo/*, see src/server/geo.ts).
 * Only used while online. Answers are kept in memory, and after a refusal the app stops asking
 * for a few minutes, so typing never floods OSM.
 */

/** What the name/part field is called, with the parts it fills in. */
export type PlaceHit = {
  key: string
  /** the text for the field it was searched from */
  value: string
  /** the rest, e.g. "Prenzlauer Berg, Berlin, Deutschland" */
  detail: string
  parts: AddressParts
  /** a named place (restaurant, school …), for the address's name */
  name?: string
  /** OSM id for the full breakdown ("W1234") */
  osm?: string
  source: 'osm' | 'book'
  /** the organisation or place in the book it is: the address gets linked to it */
  thing?: string
}

/** Which kinds of OSM results fit a field (Photon layers). */
const LAYERS: Partial<Record<AdrPartKey | 'name', string[]>> = {
  name: [],
  street: ['street'],
  neighbourhood: ['locality', 'district'],
  sublocality: ['district', 'locality'],
  cityDistrict: ['district', 'locality'],
  locality: ['city'],
  county: ['county'],
  region: ['state'],
}

/**
 * A field only offers what it is about: a street field only streets, a Stadtteil field only
 * named areas (no clubs, shops or allotments that carry the name). The name field offers anything.
 */
function fitsField(field: AdrPartKey | 'name', p: PhotonProps) {
  if (field === 'name') return true
  const area = p.osm_key === 'place' || p.osm_key === 'boundary'
  switch (field) {
    case 'street':
      return p.type === 'street' && p.osm_key === 'highway'
    case 'locality':
      return p.type === 'city' && area
    case 'neighbourhood':
    case 'sublocality':
    case 'cityDistrict':
      return (p.type === 'district' || p.type === 'locality') && area
    case 'county':
      return p.type === 'county' && area
    case 'region':
      return p.type === 'state' && area
    default:
      return false
  }
}
export const geocodable = (field: AdrPartKey | 'name') => field in LAYERS

type PhotonProps = {
  osm_type?: string
  osm_id?: number
  osm_key?: string
  osm_value?: string
  type?: string
  name?: string
  housenumber?: string
  street?: string
  locality?: string
  district?: string
  city?: string
  county?: string
  state?: string
  country?: string
  countrycode?: string
  postcode?: string
}

/**
 * What a suggestion is sure about. Photon's `district`/`locality` can be a Stadtteil, a Bezirk or
 * a Kiez, so they only go into the field that was searched; the lookup (placeDetails) sorts them.
 */
function photonParts(p: PhotonProps, field: AdrPartKey | 'name'): AddressParts {
  const named = (t: string) => (p.type === t ? p.name : undefined)
  const parts: AddressParts = {
    houseNumber: p.housenumber,
    street: p.street ?? named('street'),
    postalCode: p.postcode,
    locality: p.city ?? named('city'),
    county: p.county ?? named('county'),
    region: p.state ?? named('state'),
    country: p.countrycode?.toUpperCase(),
  }
  if (field === 'street' && p.type === 'street') parts.street = p.name
  if ((p.type === 'district' || p.type === 'locality') && (field === 'neighbourhood' || field === 'sublocality' || field === 'cityDistrict')) parts[field] = p.name
  for (const k of Object.keys(parts) as AdrPartKey[]) if (!parts[k]) delete parts[k]
  return parts
}

/** Nominatim's address breakdown → parts (with Kiez, Stadtteil, Stadtbezirk, Kreis). */
export function nominatimParts(a: Record<string, string>): AddressParts {
  const sub = a.suburb ?? a.quarter
  const parts: AddressParts = {
    houseNumber: a.house_number,
    street: a.road ?? a.pedestrian ?? a.footway ?? a.square ?? a.place,
    neighbourhood: a.neighbourhood ?? (a.suburb ? a.quarter : undefined),
    sublocality: sub,
    cityDistrict: a.city_district ?? a.borough,
    postalCode: a.postcode,
    locality: a.city ?? a.town ?? a.village ?? a.municipality ?? a.hamlet,
    county: a.county,
    region: a.state,
    country: a.country_code?.toUpperCase(),
  }
  for (const k of Object.keys(parts) as AdrPartKey[]) if (!parts[k] || (k !== 'locality' && parts[k] === parts.locality)) delete parts[k]
  return parts
}

const PLACE_KEYS = new Set(['place', 'highway', 'building', 'boundary'])
const isNamedPlace = (p: PhotonProps) => !!p.name && !PLACE_KEYS.has(p.osm_key ?? '') && p.type !== 'house' && p.type !== 'street'

/** "Kastanienallee 5" for a house, the place's name otherwise. */
function hitValue(field: AdrPartKey | 'name', parts: AddressParts, p: PhotonProps) {
  if (field === 'name') return isNamedPlace(p) ? p.name! : [parts.street, parts.houseNumber].filter(Boolean).join(' ') || p.name || ''
  if (field === 'street') return parts.street ?? ''
  return parts[field] ?? ''
}

export function describe(parts: AddressParts, without: AdrPartKey[] = []) {
  const order: AdrPartKey[] = ['street', 'houseNumber', 'neighbourhood', 'sublocality', 'postalCode', 'locality', 'county', 'region']
  const seen = new Set<string>()
  const bits: string[] = []
  for (const k of order) {
    if (without.includes(k)) continue
    const v = parts[k]?.trim()
    if (!v || seen.has(v.toLowerCase())) continue
    seen.add(v.toLowerCase())
    bits.push(k === 'houseNumber' && bits.length ? `${bits.pop()} ${v}` : v)
  }
  if (parts.country && !without.includes('country')) {
    try {
      bits.push(new Intl.DisplayNames([locale], { type: 'region' }).of(parts.country) ?? parts.country)
    } catch {
      bits.push(parts.country)
    }
  }
  return bits.join(', ')
}

// ---------------------------------------------------------------- requests

const memo = new Map<string, Promise<unknown>>()
let pausedUntil = 0

export const geocodingAvailable = () => typeof navigator !== 'undefined' && navigator.onLine && Date.now() >= pausedUntil

async function getJson(path: string, key: string, signal?: AbortSignal): Promise<unknown> {
  const cached = memo.get(path)
  if (cached) return cached
  const p = (async () => {
    const sep = path.includes('?') ? '&' : '?'
    const res = await fetch(onMain(`${path}${sep}key=${encodeURIComponent(key)}`), { signal })
    if (res.status === 503 || res.status === 429) {
      pausedUntil = Date.now() + Math.min(Number(res.headers.get('retry-after') ?? 60), 600) * 1000
      throw new Error('paused')
    }
    if (!res.ok) throw new Error(String(res.status))
    return res.json()
  })()
  memo.set(path, p)
  p.catch(() => memo.delete(path))
  return p
}

/** Suggestions for what is typed into a field; `context` narrows down (e.g. the town for a street). */
export async function searchPlaces(field: AdrPartKey | 'name', query: string, context: string, key: string, signal?: AbortSignal): Promise<PlaceHit[]> {
  const q = query.trim()
  if (q.length < 3 || !geocodable(field) || !geocodingAvailable()) return []
  const params = new URLSearchParams({ q: context ? `${q}, ${context}` : q })
  for (const l of LAYERS[field] ?? []) params.append('layer', l)
  const data = (await getJson(`/api/geo/search?${params}`, key, signal)) as { features?: { properties: PhotonProps }[] }
  const hits: PlaceHit[] = []
  const seen = new Set<string>()
  for (const f of data.features ?? []) {
    const p = f.properties
    if (!fitsField(field, p)) continue
    const parts = photonParts(p, field)
    const value = hitValue(field, parts, p)
    if (!value) continue
    const without: AdrPartKey[] = field === 'name' ? (isNamedPlace(p) ? [] : ['street', 'houseNumber']) : field === 'street' ? ['street'] : field === 'postalCode' ? ['postalCode'] : [field]
    // for telling places apart, the areas Photon names are shown even though they are not filled in
    const detail = describe({ neighbourhood: p.locality, sublocality: p.district, ...parts }, without)
    const dedupe = `${value}|${detail}`.toLowerCase()
    if (seen.has(dedupe)) continue
    seen.add(dedupe)
    hits.push({
      key: `osm:${p.osm_type}${p.osm_id}`,
      value,
      detail,
      parts,
      name: field === 'name' && isNamedPlace(p) ? p.name : undefined,
      osm: p.osm_type && p.osm_id ? `${p.osm_type}${p.osm_id}` : undefined,
      source: 'osm',
    })
  }
  return hits
}

/** The full breakdown of a picked place; falls back to what the suggestion knew. */
export async function placeDetails(hit: PlaceHit, key: string): Promise<AddressParts> {
  if (!hit.osm || !geocodingAvailable()) return hit.parts
  try {
    const data = (await getJson(`/api/geo/lookup?osm=${hit.osm}`, key)) as { address?: Record<string, string> }[]
    const address = data[0]?.address
    if (!address) return hit.parts
    // what the suggestion showed wins (it is what was picked), the lookup adds the rest
    return { ...nominatimParts(address), ...hit.parts }
  } catch {
    return hit.parts
  }
}

/** Only the parts that say something about where a value of `field` lies (coarser ones), plus the field. */
export function partsAround(field: AdrPartKey | 'name', parts: AddressParts): AddressParts {
  if (field === 'name') return { ...parts }
  const i = HIERARCHY.indexOf(field)
  const out: AddressParts = {}
  for (const k of Object.keys(parts) as AdrPartKey[]) {
    const j = HIERARCHY.indexOf(k)
    if (k === field || (i >= 0 && j > i) || (field === 'street' && k === 'houseNumber')) out[k] = parts[k]
  }
  // an area or town can span several postcodes: only an exact place (address, named place, street) brings one
  if (field !== 'street' && field !== 'postalCode') delete out.postalCode
  return out
}
