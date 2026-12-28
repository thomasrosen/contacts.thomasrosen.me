import type { AddressParts } from './address'

/*
 * What a link from a map app says about a place. Pure, also used by the worker (src/server/placeLink.ts),
 * which follows the short links.
 *
 *   Google   maps.app.goo.gl/… → maps.google.com/?q=<name, address>&ftid=0x…:0x…  (a pin: q=lat,lng)
 *            google.com/maps/place/<name>/@…/data=…!1s0x…:0x…!3d<lat>!4d<lng>     (the address bar)
 *            google.com/maps/search/<lat>,<lng>                                  (pins in the CSV export)
 *   Apple    maps.apple/p/… → maps.apple.com/place?place-id=…                     (the page has the rest)
 *            maps.apple.com/place?address=…&coordinate=…&name=…, older ?q=…&ll=…&address=…
 *
 * 0x…:0x… is Google's id of the place. Its second half is the `cid` (the same in every kind of link),
 * its first half an S2 cell: roughly where the place is, mostly within 200 m, sometimes kilometres off.
 */

export type LngLat = [number, number]
export type LinkedPlace = {
  name?: string
  /** as text, when the link has it */
  address?: string
  parts?: AddressParts
  /** the exact spot */
  geo?: LngLat
  /** only roughly there */
  near?: LngLat
  /** the link to keep: short, and the same for the same place */
  url?: string
  /** a list of places, not a place */
  list?: boolean
}

const GOOGLE = /^((www|maps)\.)?google\.[a-z.]{2,6}$/
export const isGoogle = (u: URL) => GOOGLE.test(u.hostname) && (u.hostname.startsWith('maps.') || u.pathname.startsWith('/maps'))
export const isApple = (u: URL) => u.hostname === 'maps.apple.com'
/** Links that say nothing until they are followed. */
export const isShort = (u: URL) => u.hostname === 'maps.app.goo.gl' || (u.hostname === 'goo.gl' && u.pathname.startsWith('/maps')) || u.hostname === 'maps.apple'

export const toUrl = (s: string) => {
  try {
    return new URL(s)
  } catch {
    return null
  }
}

/** The first link of a map app in a text. */
export function mapLinkIn(text: string): URL | null {
  for (const m of text.matchAll(/(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}\/[^\s<>"]*/gi)) {
    const u = toUrl(/^https?:/i.test(m[0]) ? m[0] : `https://${m[0]}`)
    if (u && (isShort(u) || isGoogle(u) || isApple(u))) return u
  }
  return null
}

export function coordinates(s: string | null | undefined): LngLat | undefined {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(s ?? '')
  if (!m) return undefined
  const lat = Number(m[1]), lng = Number(m[2])
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lng, lat] : undefined
}

// ---------------------------------------------------------------- Google

const POS_TO_IJ = [
  [0, 1, 3, 2],
  [0, 2, 3, 1],
  [3, 2, 0, 1],
  [3, 1, 0, 2],
]
const POS_TO_ORIENTATION = [1, 0, 0, 3]

/** The middle of an S2 leaf cell (s2geometry.io: face, then 30 steps along a Hilbert curve). */
function s2Center(id: bigint): LngLat | undefined {
  const face = Number(id >> 61n)
  if (!id || face > 5) return undefined
  let orientation = face & 1, i = 0, j = 0
  for (let shift = 59n; shift > 0n; shift -= 2n) {
    const pos = Number((id >> shift) & 3n)
    const ij = POS_TO_IJ[orientation][pos]
    i = i * 2 + (ij >> 1)
    j = j * 2 + (ij & 1)
    orientation ^= POS_TO_ORIENTATION[pos]
  }
  const uv = (n: number) => {
    const s = (n + 0.5) / 2 ** 30
    return s >= 0.5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) ** 2) / 3
  }
  const u = uv(i), v = uv(j)
  const [x, y, z] = [[1, u, v], [-u, 1, v], [-u, -v, 1], [-1, -v, -u], [v, -1, -u], [v, u, -1]][face]
  const deg = 180 / Math.PI
  return [Math.atan2(y, x) * deg, Math.atan2(z, Math.hypot(x, y)) * deg]
}

const decode = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' ')).trim()
  } catch {
    return s
  }
}
const cidUrl = (cid: string) => `https://maps.google.com/?cid=${cid}`
/** Google's number for the place, from any of its links. */
export function googleCid(url: string): string | undefined {
  const cid = /[?&]cid=(\d+)/.exec(url)?.[1]
  if (cid) return cid
  const hex = /0x[0-9a-f]+(?::|%3A)0x([0-9a-f]{1,16})/i.exec(url)?.[1]
  return hex && /[1-9a-f]/i.test(hex) ? BigInt(`0x${hex}`).toString() : undefined
}

export function readGoogle(u: URL): LinkedPlace {
  const href = u.href
  if (u.pathname.includes('/placelists/') || /!4m\d+!11m\d+!2s[\w-]{16,}/.test(href)) return { list: true }
  const cid = googleCid(href)
  const cell = /0x([0-9a-f]{1,16})(?::|%3A)0x/i.exec(href)?.[1]
  const out: LinkedPlace = { url: cid ? cidUrl(cid) : href, near: cell ? s2Center(BigInt(`0x${cell}`)) : undefined }
  const pin = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(href)
  if (pin) out.geo = [Number(pin[2]), Number(pin[1])]
  const [, kind, what = ''] = /\/maps\/(place|search)\/([^/]*)/.exec(u.pathname) ?? []
  const q = kind ? decode(what) : (u.searchParams.get('q') ?? u.searchParams.get('query') ?? '').trim()
  const at = coordinates(q)
  if (at) out.geo ??= at
  else if (kind === 'place') out.name = q
  else if (q) {
    // "Café Mokka, Kornmarkt 5, 53111 Bonn"
    const comma = q.indexOf(', ')
    out.name = comma > 0 ? q.slice(0, comma) : q
    if (comma > 0) out.address = q.slice(comma + 2)
  }
  // a bare pin has no page of its own
  if (!cid && out.geo) delete out.url
  return out
}

// ---------------------------------------------------------------- Apple

export function readApple(u: URL): LinkedPlace {
  const get = (k: string) => u.searchParams.get(k)?.trim() || undefined
  const id = get('place-id')
  const name = get('name') ?? get('q')
  const geo = coordinates(get('coordinate') ?? get('ll')) ?? coordinates(name)
  const address = get('address')?.replace(/\s*\n\s*/g, ', ')
  return {
    // an address without anything there is called like its street
    name: name && !coordinates(name) && !address?.startsWith(name) ? name : undefined,
    address,
    geo,
    url: id ? `https://maps.apple.com/place?place-id=${id}` : u.href,
  }
}

/** The page of a place in Apple Maps: name, spot and address are in it. */
export function readApplePage(html: string): LinkedPlace {
  const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  const meta = (p: string) => {
    const m = new RegExp(`<meta property="${p}" content="([^"]*)"`).exec(html)?.[1]
    return m ? unescape(m).trim() : undefined
  }
  const out: LinkedPlace = { name: meta('og:title'), geo: coordinates(`${meta('place:location:latitude')},${meta('place:location:longitude')}`) }
  const start = html.indexOf('"structuredAddress":{')
  if (start > 0) {
    const text = html.slice(start, start + 2000)
    const get = (k: string) => {
      const m = new RegExp(`"${k}":("(?:[^"\\\\]|\\\\.)*")`).exec(text)?.[1]
      return m ? (JSON.parse(m) as string).trim() || undefined : undefined
    }
    const parts: AddressParts = {
      street: get('thoroughfare'),
      houseNumber: get('subThoroughfare'),
      sublocality: get('subLocality'),
      postalCode: get('postCode'),
      locality: get('locality'),
      region: get('administrativeArea'),
      country: get('countryCode'),
    }
    for (const k of Object.keys(parts) as (keyof AddressParts)[]) if (!parts[k] || (k !== 'locality' && parts[k] === parts.locality)) delete parts[k]
    if (Object.keys(parts).length) out.parts = parts
    if (out.name && out.name === [parts.street, parts.houseNumber].filter(Boolean).join(' ')) delete out.name
  }
  return out
}

// ---------------------------------------------------------------- shared text

export const readLink = (u: URL): LinkedPlace => (isGoogle(u) ? readGoogle(u) : isApple(u) ? readApple(u) : { url: u.href })

/** The name in what "Teilen" gives next to the link ("Café Mokka\n0228 1234\nhttps://…"): the first line, if it is one. */
export function sharedName(text: string): string | undefined {
  const line = text.split('\n').map((l) => l.trim()).find(Boolean)
  return line && !/https?:|\.\w+\//.test(line) && !/^[\d\s()+/-]+$/.test(line) ? line : undefined
}
