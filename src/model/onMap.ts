import type * as Y from 'yjs'
import type { MapShow } from '@/state/ui'
import { areasOf, filterActive, filteredIds, type Filter } from './filter'
import { inArea } from './area'
import { placesAsked } from './eventSpots'
import type { LngLat } from './geoData'
import { addressSpot, peoplePlaces, placeSpot } from './geoPeople'
import { entriesOfLife, lifeMark, lifeOf, lifeText, whereOf, type LifeEntry } from './life'
import type { Media } from './media'
import { filteredMedia } from './mediaFilter'
import { library } from './mediaStore'
import { matching } from './searchMatch'
import { getThing, kindOf } from './ops'
import { PIN } from './mark'
import { categoriesOf, livePlaces, orgMark, placeTitle, type PlaceInfo } from './places'
import { KIND } from './schema'
import { straight } from './sheetDraw'
import { fromWorld } from './sheetFit'
import { fitOfMedia, laid, type Laid } from './sheetLaid'

/*
 * What stands on the big map: what the filter leaves and the switches of the map show. The page of
 * a circle on it (AreaPage) asks for the same, so it lists what was seen there.
 */

/** With only the places of an event asked for, its photos and maps are there too, whatever is switched off. */
export const showFor = (filter: Filter, show: MapShow): MapShow => (placesAsked(filter) ? { ...show, photos: true, sheets: true } : show)

/** People and organisations at their addresses. */
export function mapPeople(doc: Y.Doc, filter: Filter, show: MapShow) {
  if (placesAsked(filter)) return { places: [], spots: [], unplaced: 0 }
  const ids = filteredIds(doc, filter, { map: true }).filter((id) => {
    const t = getThing(doc, id)
    if (kindOf(t) !== KIND.org) return show.people
    return show.orgs && (!show.categories.length || categoriesOf(doc, t).some((c) => show.categories.includes(c.id)))
  })
  const all = peoplePlaces(doc, ids), areas = areasOf(filter)
  if (!areas.length) return all
  // somebody who is in the circle may have other addresses far away
  const inside = ({ at }: { at: LngLat }) => areas.every((a) => inArea(a, at))
  return { places: all.places.filter(inside), spots: all.spots.filter(inside), unplaced: 0 }
}

const sheetOn = (m: Media) => !m.props.sheetOff && !!fitOfMedia(m)
/** Pictures of maps, in the middle of what they show (also those among the documents). */
export function mapSheets(doc: Y.Doc, filter: Filter, show: MapShow): { l: Laid; at: LngLat }[] {
  if (!show.sheets) return []
  const areas = areasOf(filter), others = { ...filter, tokens: filter.tokens.filter((t) => t.k !== 'area') }
  return filteredMedia(doc, others, library().live.filter(sheetOn)).flatMap((m) => {
    const l = laid(m), at = l && fromWorld(straight(l.fit).middle)
    return at && areas.every((a) => inArea(a, at)) ? [{ l, at }] : []
  })
}

/** Places that are known exactly, whether somebody is there or not, and every place that has a category, where it is. With categories chosen on the map only those that have one of them. */
export function mapSpots(doc: Y.Doc, filter: Filter, show: MapShow): { p: PlaceInfo; at: LngLat; title: string }[] {
  if (!show.places || placesAsked(filter)) return []
  const areas = areasOf(filter), fit = matching(doc, filter.tokens), typed = matching(doc, [], filter.query)
  const others = { ...filter, tokens: filter.tokens.filter((t) => t.k !== 'area') }
  const narrowed = filterActive({ ...others, tokens: others.tokens.filter((t) => t.k !== 'text' && t.k !== 'query' && !(t.k === 'kind' && t.id === KIND.place)) })
  return livePlaces(doc).flatMap((p) => {
    const chosen = others.tokens.some((t) => t.k === 'thing' && t.id === p.id)
    if (!chosen && narrowed) return []
    if ((fit && !fit.has(p.id)) || (typed && !typed.has(p.id))) return []
    const own = categoriesOf(doc, p.t).filter((c) => !c.past)
    if (show.categories.length && !own.some((c) => show.categories.includes(c.id))) return []
    const title = placeTitle(p)
    const { center, kind } = placeSpot(p)
    return center && (kind === 'house' || own.length > 0) && areas.every((a) => inArea(a, center)) ? [{ p, at: center, title }] : []
  })
}

/** One entry of a person's CV or of their other places, where it is. `mark`: '' for an organisation without one, that is shown by its picture. */
export type LifeSpot = { e: LifeEntry; at: LngLat; place?: string; mark: string; name: string; rough: boolean; zoom: number }
/** How close one has to be to see what is known: a country, a town, a house. */
const ZOOM = { country: 4, region: 6, area: 11, city: 10.5, street: 14.5, house: 15.5 }

/** Where an entry is, if the map knows. */
export function lifeSpot(doc: Y.Doc, e: LifeEntry): LifeSpot | 'unknown' | null {
  const adr = whereOf(doc, e), spot = adr ? addressSpot(doc, adr) : null
  if (!spot || spot === 'unknown') return spot
  const mark = e.org ? orgMark(getThing(doc, e.org)) : lifeMark(doc, e) || PIN
  return { e, at: spot.at, place: spot.place, mark, name: lifeText(doc, e).title || spot.name, rough: spot.rough, zoom: ZOOM[spot.kind] }
}

/** What the map shows while a person's CV or one list of their places is open: only that, whatever is filtered or switched off. */
export function lifeSpots(doc: Y.Doc, person: string, of: string): { spots: LifeSpot[]; unplaced: number } {
  const all = entriesOfLife(lifeOf(doc, person), of).map((e) => lifeSpot(doc, e))
  return { spots: all.filter((s) => s !== null && s !== 'unknown'), unplaced: all.filter((s) => s === 'unknown').length }
}
