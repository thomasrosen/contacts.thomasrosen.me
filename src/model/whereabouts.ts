import type * as Y from 'yjs'
import { countryCodeOf, countryName, hasParts, type AddressParts } from './address'
import { countryNear, townNear } from './countries'
import { eventOf, eventPeople } from './events'
import { eventAddress } from './eventTime'
import { factPlace, isPlaceId } from './factPlaces'
import { factsOf, idsIn, liveFacts, mediaIn } from './facts'
import { geoEntries } from './geoCache'
import { distance, entryFeatures, inRing, type LngLat } from './geoData'
import { addressSpot, placeOf, placeSpot } from './geoPeople'
import { homeAndWork, townAt } from './life'
import { currentAddress, fixedAddresses, getThing, isDeleted, kindOf, linkEnded, linksOf, resolveWho } from './ops'
import { knownTown } from './pileNames'
import { addressesAt, orgAddress, parseGeo, placeInfo, whereIs } from './places'
import { files } from './relevance'
import { getRoots, KIND, type YProp } from './schema'
import { eventsOfTask, responsibleFor, taskOf, tasksAbove } from './tasks'
import { otherEnd } from './together'

/*
 * Where somebody or something is, for lists that are grouped by place or sorted by how far away things are: the town,
 * and where that is not known the country. What says nothing itself is where those are whom it is connected with.
 * Core members are left out of that: they are connected with nearly everything, so all of it would be at their home.
 */

/** `title`: '' when nobody knows. `rough`: only the country or the state is known, its middle says little. */
type Where = { title: string; at?: LngLat; rough?: boolean }
export type Whereabouts = { /** the heading it stands under */ title: string; /** how far away it is, once it is known where one is oneself */ metres?: number }

/** A town is meant up to so many km from its middle. */
const TOWN = 12

/** In which country a spot is: by its border where the map has loaded that, else by the towns around it. */
function countryAt(at: LngLat): string {
  for (const e of geoEntries().values()) {
    const [w, s, east, n] = e.bbox
    if (e.kind !== 'country' || e.missing || at[0] < w || at[0] > east || at[1] < s || at[1] > n) continue
    const lies = entryFeatures(e).some(({ geometry: g }) => g.type === 'Polygon' && (g.coordinates as LngLat[][]).filter((ring) => inRing(at, ring)).length % 2)
    if (lies) return e.key.split(':')[1].slice(0, 2)
  }
  return countryNear(at) ?? ''
}

/**
 * Of many things at once; what was asked is not worked out again. `here`: where one is oneself; `spots`: where photos
 * were taken that are not in memory.
 */
export function whereabouts(doc: Y.Doc, { here, spots }: { here?: LngLat; spots?: ReadonlyMap<string, LngLat> } = {}): (id: string) => Whereabouts {
  const { core } = getRoots(doc), known = new Map<string, Where | undefined>(), cells = new Map<string, string>()
  let named: Map<string, string[]> | undefined, facts: Map<string, string[]> | undefined

  /** What stands over a spot without an address; photos are taken by the thousand in the same place. */
  const titleOf = (at: LngLat) => {
    const cell = at.map((n) => n.toFixed(2)).join()
    let title = cells.get(cell)
    if (title === undefined) cells.set(cell, (title = knownTown(doc, at) || townNear(at, TOWN) || countryName(countryAt(at))))
    return title
  }
  const titled = (parts: AddressParts, geo?: LngLat) => parts.locality?.trim() || (geo && titleOf(geo)) || countryName(parts.country) || ''
  const atParts = (parts: AddressParts, geo?: LngLat): Where => {
    const { center, kind } = placeSpot({ parts, geo })
    return { title: titled(parts, geo), at: center, rough: kind === 'country' || kind === 'region' }
  }
  function atAddress(p: YProp | undefined): Where | undefined {
    if (!p) return undefined
    const { parts, geo } = whereIs(doc, p), org = p.get('org')
    if (hasParts(parts) || geo) {
      const spot = addressSpot(doc, p), found = spot && spot !== 'unknown' ? spot : undefined
      return { title: titled(parts, geo), at: found?.at, rough: found && (found.kind === 'country' || found.kind === 'region') }
    }
    if (typeof org === 'string' && org) return own(resolveWho(doc, org))
    // only written down, like "Berlin"
    const text = townAt(doc, p), code = countryCodeOf(text), said: AddressParts = code ? { country: code } : { locality: text }
    return text ? { title: code ? countryName(code) : text, at: placeOf(said)?.entry.center, rough: !!code } : undefined
  }

  /** What it says itself. */
  function own(id: string): Where | undefined {
    if (known.has(id)) return known.get(id)
    // an address that leads back here adds nothing
    known.set(id, undefined)
    const where = ownOf(id)
    known.set(id, where)
    return where
  }
  function ownOf(id: string): Where | undefined {
    if (isPlaceId(id)) {
      const p = factPlace(doc, id)
      return p && atParts(p.parts)
    }
    const t = getThing(doc, id)
    if (!t) {
      const file = mediaIn(id) || id, geo = files.one(file)?.props.geo, at = geo ? parseGeo(geo) : spots?.get(file)
      return at && { title: titleOf(at), at }
    }
    const kind = kindOf(t)
    if (kind === KIND.person) return atAddress(homeAndWork(doc, fixedAddresses(t).map(([, p]) => p)).home ?? currentAddress(t))
    if (kind === KIND.org) return atAddress(orgAddress(t))
    if (kind === KIND.event) return atAddress(eventAddress(doc, eventOf(id, t)))
    if (kind === KIND.place) {
      const { parts, geo } = placeInfo(doc, id, t)
      return atParts(parts, geo)
    }
    return undefined
  }

  /** What it is connected with, what says the most first; a later group counts only where those before say nothing. */
  function around(id: string): string[][] {
    const t = getThing(doc, id)
    if (!t) {
      const file = mediaIn(id) || id
      named ??= files.named(doc)
      return [files.one(file)?.links.map((l) => resolveWho(doc, l.thing)) ?? [], named.get(file) ?? []]
    }
    const kind = kindOf(t)
    if (kind === KIND.event) return [(['host', 'guest'] as const).flatMap((role) => eventPeople(doc, t, role).map((p) => p.id))]
    if (kind === KIND.task) {
      const task = taskOf(id, t)
      return [[task, ...tasksAbove(doc, id)].flatMap((x) => eventsOfTask(doc, x.t).map((e) => e.id)), responsibleFor(doc, task)]
    }
    if (kind === KIND.fact) {
      facts ??= new Map(liveFacts(doc).map((f) => [f.id, idsIn(f)]))
      const ids = facts.get(id) ?? []
      return [ids.filter((x) => isPlaceId(x) || kindOf(getThing(doc, x)) === KIND.place), ids]
    }
    if (kind === KIND.topic) return [factsOf(doc, id).flatMap(idsIn)]
    if (kind === KIND.place) return [addressesAt(doc, placeInfo(doc, id, t)).map((e) => e.id)]
    const links = linksOf(doc, id), ended = links.filter(linkEnded)
    return [links.filter((l) => !ended.includes(l)), ended].map((all) => all.map((l) => otherEnd(l, id)))
  }
  const gone = (id: string) => {
    const t = getThing(doc, id)
    return t ? isDeleted(t) : !!files.one(mediaIn(id) || id)?.deletedAt
  }
  const metres = (w: Where) => (here && w.at ? distance(here, w.at) : Infinity)
  /** Of those it is connected with the nearest, and without knowing how far they are where most of them are. */
  function lent(groups: Where[][], fits: (w: Where) => boolean): Where | undefined {
    for (const group of groups) {
      const all = group.filter(fits)
      if (!all.length) continue
      if (here) return all.reduce((a, b) => (metres(b) < metres(a) ? b : a))
      const n = new Map<string, number>()
      for (const { title } of all) n.set(title, (n.get(title) ?? 0) + 1)
      return all.reduce((a, b) => (n.get(b.title)! > n.get(a.title)! ? b : a))
    }
    return undefined
  }

  const said = new Map<string, Whereabouts>()
  function work(id: string): Whereabouts {
    const mine = own(id), exact = !!mine?.at && !mine.rough
    if (mine?.title && (exact || !here)) return { title: mine.title, ...(here ? { metres: metres(mine) } : {}) }
    const groups = around(id).map((ids) => [...new Set(ids)].flatMap((x) => (x === id || core.has(x) || gone(x) ? [] : (own(x) ?? []))))
    const near = !here ? undefined : exact ? mine : (lent(groups, (w) => !!w.at && !w.rough) ?? (mine?.at ? mine : lent(groups, (w) => !!w.at)))
    const title = mine?.title || near?.title || lent(groups, (w) => !!w.title)?.title || ''
    return { title, ...(near ? { metres: metres(near) } : {}) }
  }
  return (id) => {
    let where = said.get(id)
    if (!where) said.set(id, (where = work(id)))
    return where
  }
}
