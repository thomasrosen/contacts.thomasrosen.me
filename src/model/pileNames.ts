import type * as Y from 'yjs'
import { tr } from '../i18n'
import { clockText, dateText, dayOnly, MONTH_NAMES } from '../i18n/when'
import { kmBetween } from './eventTime'
import type { LngLat } from './geoData'
import { displayName, getThing } from './ops'
import { livePlaces, placeTitle } from './places'
import { pileKind, pileOf, type Pile } from './piles'

/* What a stack of the gallery is called: the event, the document, or where and when its photos were taken. */

/** So near is still at a place, and in a town (km). */
const AT = 0.2, TOWN = 12

/** The towns this device knows from the address book (stacked.ts); the server knows none. Nobody else is asked where a photo was taken. */
let towns: (doc: Y.Doc) => [name: string, at: LngLat][] = () => []
export const setTowns = (f: typeof towns) => void (towns = f)
function nearest<T>(at: LngLat, list: T[], spot: (x: T) => LngLat | undefined, within: number): T | undefined {
  let best: T | undefined, km = within
  for (const x of list) {
    const s = spot(x), d = s ? kmBetween(at, s) : Infinity
    if (d < km) [best, km] = [x, d]
  }
  return best
}
function placeName(doc: Y.Doc, at: LngLat | undefined, exact: boolean) {
  if (!at) return ''
  const place = exact ? nearest(at, livePlaces(doc), (p) => p.geo, AT) : undefined
  return place ? placeTitle(place) : (nearest(at, towns(doc), (t) => t[1], TOWN)?.[0] ?? '')
}

const partsAt = (at: number) => {
  const t = new Date(at)
  return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate() }
}
/** "3. Mai 2025", "1.–14. Mai 2025", "28. April – 3. Mai 2025"; this year goes without saying. */
export function daysText(from: number, to: number) {
  // a night out belongs to the day it began
  const a = partsAt(from), b = to - from < 18 * 3_600_000 ? a : partsAt(to), y = b.y === new Date().getFullYear() ? undefined : b.y
  const end = dateText({ ...b, y }, MONTH_NAMES)
  if (a.y === b.y && a.m === b.m && a.d === b.d) return end
  const start = a.y === b.y && a.m === b.m ? dayOnly(a.d) : ''
  return start ? `${start}–${end}` : `${dateText({ ...a, y: a.y === b.y ? undefined : a.y }, MONTH_NAMES)} – ${end}`
}

/** `sub`: what else is worth knowing, '' when there is nothing. */
export function pileName(doc: Y.Doc, p: Pile): { title: string; sub: string } {
  const kind = pileKind(p.id), when = daysText(p.from, p.to)
  if (kind === 'event') return { title: displayName(getThing(doc, pileOf(p.id))), sub: when }
  if (kind === 'doc') return { title: p.name || tr('piles.guide'), sub: '' }
  if (kind === 'trip') return { title: placeName(doc, p.at, false) || tr('piles.trip'), sub: when }
  if (kind === 'day') return { title: when, sub: placeName(doc, p.at, true) }
  const [a, b] = [p.from, p.to].map(clockText)
  return { title: a === b ? a : `${a}–${b}`, sub: placeName(doc, p.at, true) }
}

/** The piles this device knows of (stacked.ts), to name one of which only the id is there. */
let find: (id: string) => Pile | undefined = () => undefined
export const setPiles = (f: typeof find) => void (find = f)
export function pileLabel(doc: Y.Doc, id: string) {
  if (pileKind(id) === 'event') return displayName(getThing(doc, pileOf(id)))
  const p = find(id)
  if (!p) return tr('filter.stack')
  const { title, sub } = pileName(doc, p)
  return sub ? `${title} · ${sub}` : title
}
