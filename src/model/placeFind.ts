import type { AddressParts } from './address'
import { countryCodeOf, hasParts, splitStreet } from './address'
import { nominatimParts } from './geocode'
import { coordinates, isApple, isShort, mapLinkIn, readLink, sharedName, type LinkedPlace, type LngLat } from './placeLinks'
import { fold } from './text'

/*
 * Where a place from Google Maps is: Google's links and its CSV export name it but do not say where
 * (only roughly, see placeLinks.ts), so OpenStreetMap is asked through the worker: by name around
 * that spot, else by its address. Only a hit that is surely the same place counts; none is better
 * than a pin in the wrong street.
 */

export type Found = { geo: LngLat; parts: AddressParts; /** the hit is the place itself, not only its house */ named: boolean }

export type Hit = { lat: string; lon: string; name?: string; category?: string; address?: Record<string, string>; /** in every language, old and short ones too */ namedetails?: Record<string, string> | null }

export class Busy extends Error {
  wait: number
  constructor(seconds: number) {
    super('busy')
    this.wait = Math.min(seconds || 2, 600) * 1000
  }
}

export async function ask<T>(path: string, params: Record<string, string>, key: string): Promise<T> {
  const res = await fetch(`${path}?${new URLSearchParams({ ...params, key })}`)
  if (res.status === 503 || res.status === 429) throw new Busy(Number(res.headers.get('retry-after')))
  if (!res.ok) throw new Error(String(res.status))
  return res.json()
}

/** Metres between two spots. */
export function distance([x1, y1]: LngLat, [x2, y2]: LngLat) {
  const r = Math.PI / 180
  const h = Math.sin(((y2 - y1) * r) / 2) ** 2 + Math.cos(y1 * r) * Math.cos(y2 * r) * Math.sin(((x2 - x1) * r) / 2) ** 2
  return 12_742_000 * Math.asin(Math.sqrt(h))
}

const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** "Blue Moon Bar" and "Blue Moon" are the same, "Neva" and "Gelateria Neva" only `close` to where it should be. */
export function sameName(a: string, b: string, close = false) {
  const [short, long] = [words(a), words(b)].sort((x, y) => x.join('').length - y.join('').length)
  if (!short.length) return false
  if (short.join('') === long.join('')) return true
  return short.join('').length > 3 && short.every((w) => long.includes(w)) && (close || short.join('').length / long.join('').length > 0.5)
}

/** Names on Google carry extras: "Hiltl Sihlpost - Restaurant (Zürich)" → also "Hiltl Sihlpost". */
function namesOf(name: string) {
  const plain = name.replace(/\s*[([].*?[)\]]/g, '').split(/\s+[-–|·•]\s+|,\s|\s\|/)[0].trim()
  return plain && plain !== name.trim() && words(plain).join('').length > 3 ? [name.trim(), plain] : [name.trim()]
}

const at = (h: Hit): LngLat => [Number(h.lon), Number(h.lat)]
const found = (h: Hit, named: boolean): Found => ({ geo: at(h), parts: nominatimParts(h.address ?? {}), named })
/** Of several with the same name only one that is clearly the nearest. */
function clearlyNearest(hits: Hit[], near: LngLat): Hit | undefined {
  const by = hits.map((h) => ({ h, d: distance(at(h), near) })).sort((a, b) => a.d - b.d)
  const [first] = by
  // one shop is often there twice, as a point and as its house
  const other = by.find((x) => distance(at(x.h), at(first.h)) > 150)
  return first && (!other || (first.d < 500 && other.d > first.d * 3)) ? first.h : undefined
}

export async function findPlace({ name = '', address = '', near }: { name?: string; address?: string; near?: LngLat }, key: string): Promise<Found | null> {
  if (near)
    for (const q of namesOf(name).filter(Boolean)) {
      const [x, y] = near, dy = 0.08, dx = dy / Math.max(0.2, Math.cos((y * Math.PI) / 180))
      const viewbox = [x - dx, y + dy, x + dx, y - dy].map((n) => n.toFixed(3)).join(',')
      const hits = (await ask<Hit[]>('/api/geo/find', { q, viewbox }, key)).filter((h) => {
        const close = distance(at(h), near) < 150
        return h.category !== 'highway' && Object.values({ ...h.namedetails, name: h.name ?? '' }).some((n) => sameName(q, n, close))
      })
      if (!hits.length) continue
      const hit = clearlyNearest(hits, near)
      if (hit) return found(hit, true)
      break
    }
  // a house without a name is called like its address: "Kornmarkt 5", "53111 Bonn"
  for (const q of [address, /\d/.test(name) ? [name, address].filter(Boolean).join(', ') : ''].filter((a) => /\d/.test(a))) {
    const hits = await ask<Hit[]>('/api/geo/find', { q }, key)
    const said = new Set(words(q))
    const hit = hits.find((h) => {
      const house = words(h.address?.house_number ?? '')
      return house.length > 0 && house.every((w) => said.has(w)) && (!near || distance(at(h), near) < 20_000)
    })
    if (hit) return found(hit, false)
  }
  return null
}

export const addressAt = async ([lng, lat]: LngLat, key: string): Promise<AddressParts> =>
  nominatimParts((await ask<Hit>('/api/geo/reverse', { lat: lat.toFixed(5), lon: lng.toFixed(5) }, key)).address ?? {})

/** "Kornmarkt 5, 53111 Bonn, Deutschland" as parts, when OpenStreetMap does not know it. Other orders are not guessed. */
export function textParts(address: string): AddressParts | undefined {
  const lines = address.split(',').map((l) => l.trim()).filter(Boolean)
  const country = lines.length > 2 ? countryCodeOf(lines[lines.length - 1]) : undefined
  if (country) lines.pop()
  const [, postalCode, locality] = /^(?:[A-Z]{1,2}-)?(\d{4,5})\s+(\D+)$/.exec(lines[lines.length - 1] ?? '') ?? []
  if (lines.length !== 2 || !postalCode) return undefined
  const { street, houseNumber } = splitStreet(lines[0], country)
  return Object.fromEntries(Object.entries({ street, houseNumber, postalCode, locality, country }).filter(([, v]) => v))
}

/**
 * What was pasted: a link from Google Maps or Apple Maps (with whatever text came along), or bare
 * coordinates. null: neither. `address`: also look up the address of a bare pin.
 */
export async function readShared(text: string, key: string, address = false): Promise<LinkedPlace | null> {
  const url = mapLinkIn(text)
  const pin = url ? undefined : coordinates(text)
  if (!url && !pin) return null
  let p: LinkedPlace = url ? readLink(url) : { geo: pin }
  // short links have to be followed; Apple's page knows more than its link
  if (url && (isShort(url) || (isApple(url) && url.searchParams.has('place-id')))) {
    try {
      p = await ask<LinkedPlace>('/api/place-link', { url: url.href }, key)
    } catch (e) {
      if (isShort(url)) throw e
    }
  }
  if (p.list) return p
  const said = url && sharedName(text)
  const linkText = [p.name, p.address].filter(Boolean).join(', ')
  // the name may have a comma in it: "Bar, Café & Co, Kornmarkt 5, 53111 Bonn"
  if (said && linkText.startsWith(`${said}, `)) p = { ...p, name: said, address: linkText.slice(said.length + 2) }
  if (p.parts) return p
  try {
    if (p.name || p.address) {
      const f = await findPlace({ ...p, near: p.geo ?? p.near }, key)
      const fits = f && (!p.geo || distance(f.geo, p.geo) < 150)
      if (fits) p = { ...p, geo: p.geo ?? f.geo, parts: f.parts }
      else if (p.geo) p = { ...p, parts: textParts(p.address ?? '') ?? (await addressAt(p.geo, key)) }
      // an address without a name: "Kornmarkt 5, 53111 Bonn"
      const street = p.parts?.street
      if (p.name && street && words(p.name).join(' ').startsWith(words(street).join(' '))) p = { ...p, name: undefined }
    } else if (p.geo && address) p = { ...p, parts: await addressAt(p.geo, key) }
  } catch {
    // the place is still worth having without its address
  }
  if (!p.parts && p.address) p = { ...p, parts: textParts(p.address) }
  if (!p.parts && p.name) {
    const parts = textParts([p.name, p.address].filter(Boolean).join(', '))
    if (parts) p = { ...p, name: undefined, parts }
  }
  // the link only had the address, the text beside it says what is there
  if (said && !p.name && !words(linkText).join(' ').includes(words(said).join(' '))) p = { ...p, name: said }
  return p.parts && !hasParts(p.parts) ? { ...p, parts: undefined } : p
}
