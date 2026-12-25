import type * as Y from 'yjs'
import type { MapShow } from '@/state/ui'
import { areasOf, filterActive, filteredIds, type Filter } from './filter'
import { inArea } from './area'
import type { LngLat } from './geoData'
import { peoplePlaces, placeSpot } from './geoPeople'
import type { Media } from './media'
import { filteredMedia } from './mediaFilter'
import { photos } from './documents'
import { library } from './mediaStore'
import { getThing, kindOf } from './ops'
import { categoriesOf, livePlaces, parseGeo, placeTitle, type PlaceInfo } from './places'
import { KIND } from './schema'

/*
 * What stands on the big map: what the filter leaves and the switches of the map show. The page of
 * a circle on it (AreaPage) asks for the same, so it lists what was seen there.
 */

/** People and organisations at their addresses. */
export function mapPeople(doc: Y.Doc, filter: Filter, show: MapShow) {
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

export const mapPhotos = (doc: Y.Doc, filter: Filter, show: MapShow): { m: Media; at: LngLat }[] =>
  show.photos ? filteredMedia(doc, filter, photos()).flatMap((m) => {
    const at = m.props.geo && parseGeo(m.props.geo)
    return at ? [{ m, at }] : []
  }) : []

/** Pictures of maps that lie on this one (also those among the documents). */
export const mapSheets = (doc: Y.Doc, filter: Filter, show: MapShow): Media[] => (show.sheets ? filteredMedia(doc, filter, library().live.filter((m) => m.props.sheet)) : [])

/** Places that are known exactly, whether somebody is there or not. */
export function mapSpots(doc: Y.Doc, filter: Filter, show: MapShow): { p: PlaceInfo; at: LngLat; title: string }[] {
  if (!show.places) return []
  const word = filter.query.trim().toLowerCase(), areas = areasOf(filter)
  const others = { ...filter, tokens: filter.tokens.filter((t) => t.k !== 'area') }
  return livePlaces(doc).flatMap((p) => {
    const chosen = others.tokens.some((t) => t.k === 'thing' && t.id === p.id)
    if (!chosen && filterActive(others) && !others.tokens.every((t) => t.k === 'kind' && t.id === KIND.place)) return []
    const title = placeTitle(p)
    if (word && !title.toLowerCase().includes(word)) return []
    const { center, kind } = placeSpot(p)
    return center && kind === 'house' && areas.every((a) => inArea(a, center)) ? [{ p, at: center, title }] : []
  })
}
