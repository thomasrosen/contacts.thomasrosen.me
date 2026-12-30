import type * as Y from 'yjs'
import { distance, type LngLat } from './geoData'
import type { MapPlace } from './geoPeople'
import { readMark } from './mark'
import { getThing, kindOf } from './ops'
import { labelKey, orgOf, personLabels, placeInfo, placesAt, placeTitle, type PlaceInfo } from './places'
import { KIND } from './schema'
import { signMark, signOf } from './sign'

/*
 * What an address is on the big map. People only stand with their face where they live and work now. Every other
 * address is a small dot, in the colour of its label, else grey. Where a sign or a face stands for the same thing
 * already, there is no dot.
 */

export type Dot = { key: string; at: LngLat; /** symbol and colour of its label (mark.ts) */ mark: string; name: string; /** whose address it is */ ids: string[]; p?: MapPlace; place?: string }
/** What has a sign or a face of its own. `orgs`: the organisations it stands for. */
export type Taken = { key: string; at: LngLat; orgs: string[]; /** as of a MapPlace, one for each organisation */ keys: string[] }

/** The same house, however it was found (metres); and an organisation that was put a bit beside its address. */
const SAME = 8, SAME_ORG = 300
/** Degrees: more than SAME far from the equator, too. */
const CELL = 0.0005

/** Who stands somewhere with their face; organisations only known by their street or town stay with them. */
export function facesAt(doc: Y.Doc, p: MapPlace): string[] {
  const now = new Set(p.adrs.filter((a) => a.now).map((a) => a.id))
  return now.size ? p.ids.filter((id) => now.has(id) || kindOf(getThing(doc, id)) === KIND.org) : []
}

/** A place that is nothing but an address or a spot: without a name or a picture of its own. */
export function isBare(doc: Y.Doc, p: PlaceInfo) {
  if (p.name || p.part) return false
  const { photo, media } = signOf(doc, p.id, p.t)
  return !photo && !media
}

/** The label of the place, else what the address is to all who have it. */
function markAt(doc: Y.Doc, p: MapPlace, labels: Map<string, string>): string {
  const place = p.place ? placeInfo(doc, p.place) : p.target?.kind === 'house' ? placesAt(doc, p.target.parts)[0] : undefined
  const own = place && signMark(doc, place.t)
  if (own && readMark(own).color) return own
  const marks = new Set(p.adrs.map(({ prop }) => labels.get(labelKey(String(prop.get('label') ?? ''))) ?? '')), [first] = marks
  return own || (marks.size === 1 ? first : '')
}

/**
 * The dots of these addresses and bare places. `hidden`: the keys of those that need none, with the key of the sign
 * that stands for them.
 */
export function dotsOf(doc: Y.Doc, rest: MapPlace[], bare: { p: PlaceInfo; at: LngLat }[], taken: Taken[]): { dots: Dot[]; hidden: Map<string, string> } {
  const labels = new Map(personLabels(doc).map((l) => [l.key, l.mark]))
  const byKey = new Map<string, string>(), byOrg = new Map<string, Taken[]>(), cells = new Map<string, { key: string; at: LngLat }[]>()
  const cell = (x: number, y: number) => `${Math.floor(x / CELL)}|${Math.floor(y / CELL)}`
  const take = (x: { key: string; at: LngLat }) => cells.set(cell(...x.at), [...(cells.get(cell(...x.at)) ?? []), x])
  for (const t of taken) {
    for (const key of [t.key, ...t.keys]) byKey.set(key, t.key)
    for (const org of t.orgs) byOrg.set(org, [...(byOrg.get(org) ?? []), t])
    take(t)
  }
  const near = (at: LngLat) => {
    for (const dx of [-CELL, 0, CELL]) for (const dy of [-CELL, 0, CELL]) for (const x of cells.get(cell(at[0] + dx, at[1] + dy)) ?? []) if (distance(x.at, at) <= SAME) return x.key
  }
  /** Everybody who has the address means the same organisation, and that one stands there. */
  const meant = (p: MapPlace) => {
    const orgs = new Set(p.adrs.map(({ prop }) => orgOf(doc, prop) ?? '')), [org] = orgs
    return orgs.size === 1 && org ? byOrg.get(org)?.find((t) => distance(t.at, p.at) <= SAME_ORG)?.key : undefined
  }
  const dots: Dot[] = [], hidden = new Map<string, string>()
  for (const p of rest) {
    const sign = byKey.get(p.key) ?? near(p.at) ?? meant(p)
    if (sign !== undefined) hidden.set(p.key, sign)
    else dots.push({ key: p.key, at: p.at, mark: markAt(doc, p, labels), name: p.name, ids: p.ids, p })
  }
  dots.forEach(take)
  for (const { p, at } of bare) {
    const key = `place:${p.id}`, sign = near(at)
    if (sign !== undefined) hidden.set(key, sign)
    else dots.push({ key, at, mark: signMark(doc, p.t), name: placeTitle(p), ids: [], place: p.id })
  }
  return { dots, hidden }
}
