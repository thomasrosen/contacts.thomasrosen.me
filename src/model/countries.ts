import data from './countries.json' with { type: 'json' }
import { GEO_VERSION, type GeoEntry, type GeoKind, type LngLat } from './geoData'
import { fold } from './text'

/*
 * The middle of every country, its capital and a few big towns, in the app itself: an address stands
 * at least in its country or town before OpenStreetMap was asked, also without internet. Whatever
 * the map knows more exactly comes first (placeOf in geoPeople.ts).
 *
 * countries.json (scripts/countries.py, from Natural Earth, public domain), per ISO code:
 * [[middle, west, south, east, north], towns], a town: [lng, lat, ...what it is called].
 */

type Town = [number, number, ...string[]]
const COUNTRIES = data as unknown as Record<string, [number[], Town[]]>

/** "Frankfurt a.M." and "Frankfurt a. M." are the same, and "Lodz" is "Łódź". */
const plain = (s: string) => fold(s).replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** About as far as a big town reaches from its middle, in degrees. */
const TOWN = 0.1

const entry = (key: string, kind: GeoKind, name: string, center: LngLat, bbox: GeoEntry['bbox']): GeoEntry => ({ v: GEO_VERSION, key, kind, name, center, bbox, p: 1, f: [], at: 0 })

const read = new Map<string, Map<string, Town>>()
function townsOf(code: string) {
  let towns = read.get(code)
  // a capital stands first and keeps its name
  if (!towns) read.set(code, (towns = new Map([...(COUNTRIES[code]?.[1] ?? [])].reverse().flatMap((t) => (t.slice(2) as string[]).map((name): [string, Town] => [plain(name), t])))))
  return towns
}

const built = new Map<string, GeoEntry | undefined>()
/** What the app knows by itself of the place with this key (targetOf in geoData.ts): only countries and big towns, without their outline. */
export function builtIn(key: string): GeoEntry | undefined {
  if (!built.has(key)) built.set(key, build(key))
  return built.get(key)
}
function build(key: string) {
  const [, kind, country, name] = /^(country|city):([a-z]{2})(?:\|(.*))?$/.exec(key) ?? []
  const code = country?.toUpperCase()
  if (kind === 'country' && COUNTRIES[code]) {
    const [x, y, w, s, e, n] = COUNTRIES[code][0]
    return entry(key, 'country', code, [x, y], [w, s, e, n])
  }
  const town = kind === 'city' && name ? townsOf(code).get(plain(name)) : undefined
  if (!town) return undefined
  const [x, y] = town, wide = TOWN / Math.cos((y * Math.PI) / 180)
  return entry(key, 'city', town[2], [x, y], [x - wide, y - TOWN, x + wide, y + TOWN])
}

/** The big town whose middle is the nearest, and its country. `within`: only so many km around it. */
function nearest([x, y]: LngLat, within: number, codes = Object.keys(COUNTRIES)) {
  const wide = Math.cos((y * Math.PI) / 180)
  let best: { name: string; code: string } | undefined, km = within
  for (const code of codes)
    for (const [lng, lat, name] of COUNTRIES[code][1]) {
      const d = Math.hypot((lng - x) * wide, lat - y) * 111.3
      if (d < km) [best, km] = [{ name, code }, d]
    }
  return best
}
/** What a spot in or next to a big town is called after. */
export const townNear = (at: LngLat, km: number): string => nearest(at, km)?.name ?? ''
/** The country a spot is most probably in; near a border it can be the one next to it. */
export const countryNear = (at: LngLat): string | undefined => {
  const here = Object.keys(COUNTRIES).filter((code) => {
    const [, , w, s, e, n] = COUNTRIES[code][0]
    return at[0] >= w && at[0] <= e && at[1] >= s && at[1] <= n
  })
  return here.length > 1 ? nearest(at, Infinity, here)?.code ?? here[0] : here[0]
}
