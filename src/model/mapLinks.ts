import { tr } from '../i18n'
import { addressLines, areaParts, facetLabel, hasParts, linesToText, partsOf, type AddressParts, type AdrFacet } from './address'
import { exactTarget, type GeoKind } from './geoData'
import { placeOf } from './geoPeople'
import type * as Y from 'yjs'
import { displayName, getThing, kindOf, propsOf, propValue } from './ops'
import { entryOf, sortPicks } from './picks'
import { googleCid } from './placeLinks'
import { linkedPlace, orgOf, placeInfo, whereIs, type PlaceInfo } from './places'
import { KIND, type YProp, type YThing } from './schema'

/** A place to look up in a map service: as text and, if the app knows it exactly, as a spot. */
export type MapQuery = { text: string; spot?: { lat: number; lon: number; zoom: number }; /** its own page there, if known */ google?: string; apple?: string }

const ZOOM: Record<GeoKind, number> = { house: 19, street: 17, area: 14, city: 12, region: 8, country: 5 }

/** The spot of the place, only if the map data is as exact as the address (not the town of a house that isn't loaded). */
function spotOf(parts: AddressParts): MapQuery['spot'] {
  const at = placeOf(parts)
  if (!at || at.target.key !== exactTarget(parts)?.key) return undefined
  const [lon, lat] = at.entry.center
  return { lat, lon, zoom: ZOOM[at.entry.kind] }
}

/**
 * An address (null: nothing to look for). With a house number the postal address alone finds it;
 * without one the name ("Mauerpark") or the part of town does. An address suffix only confuses the search.
 */
export function addressQuery(name: string, parts: AddressParts): MapQuery | null {
  const title = name.trim().replace(/\s*\n\s*/g, ', ')
  if (!hasParts(parts)) return title ? { text: title } : null
  const { extended: _, ...postal } = parts
  const address = linesToText(addressLines(postal))
  if (postal.street?.trim() && postal.houseNumber?.trim()) return { text: address, spot: spotOf(postal) }
  const area = postal.street?.trim() ? undefined : areaParts(postal)[0]?.value
  const text = [title, area, address].filter(Boolean).join(', ')
  return text ? { text, spot: title ? undefined : spotOf(postal) } : null
}

/** The same with the organisation's own pages there, from its links. With several addresses nobody knows which one they show. */
export function orgQuery(t: YThing | undefined, name: string, query: MapQuery | null): MapQuery | null {
  if (!t || propsOf(t, 'adr').length > 1) return query
  const links = propsOf(t, 'url').map(([, prop]) => propValue(prop))
  const google = links.find((l) => !!googleCid(l)), apple = links.find((l) => /^https:\/\/maps\.apple\.com\/place\?place-id=/.test(l))
  return google || apple ? { ...(query ?? { text: name }), google, apple } : query
}

/** A place: its name with the address, or only its position when it has none. */
export function placeQuery(p: Pick<PlaceInfo, 'name' | 'parts' | 'geo' | 'rough'>): MapQuery | null {
  const geo = p.rough ? undefined : p.geo
  const spot = geo ? { lat: geo[1], lon: geo[0], zoom: ZOOM.house } : spotOf(p.parts)
  const name = p.name
  if (hasParts(p.parts)) return { text: [name, linesToText(addressLines(p.parts))].filter(Boolean).join(', '), spot }
  return geo ? { text: `${geo[1]},${geo[0]}`, spot } : name ? { text: name } : null
}

/** A part of an address: a street, a part of town, a town … */
export const facetQuery = (facet: AdrFacet, parts: AddressParts): MapQuery => ({ text: facetLabel(facet, parts), spot: facet === 'postalCode' ? undefined : spotOf(parts) })

/** Is the name just the parts written out (old entries kept the whole address as text)? Then it is not shown twice. */
export const sameText = (text: string, lines: ReturnType<typeof addressLines>) => {
  const flat = (s: string) => s.toLowerCase().replace(/[\s,]+/g, ' ').trim()
  const withoutCountry = lines.filter((l) => !l.some((t) => 'field' in t && t.field === 'country'))
  return [linesToText(lines), linesToText(withoutCountry)].some((x) => flat(x) === flat(text))
}

/** An address as somebody or something has it (a prop `adr`), with the place and the organisation it means. */
export function entryQuery(doc: Y.Doc, thing: YThing, id: string, prop: YProp): MapQuery | null {
  if (kindOf(thing) === KIND.place) return placeQuery(placeInfo(doc, id, thing))
  const parts = partsOf(prop), text = propValue(prop), linked = linkedPlace(doc, prop), { geo } = whereIs(doc, prop)
  const org = kindOf(thing) === KIND.org ? thing : getThing(doc, orgOf(doc, prop))
  const named = !!text.trim() && !(hasParts(parts) && sameText(text, addressLines(parts)))
  const query = linked && !hasParts(parts) ? placeQuery(linked) : addressQuery(named ? text : '', parts)
  return orgQuery(org, displayName(org), query) ?? (geo ? placeQuery({ name: '', parts: {}, geo, rough: false }) : null)
}

/** What can be looked up of something chosen (picks.ts): a place, or a single address. */
export function pickQuery(doc: Y.Doc, pick: string): MapQuery | null {
  const { things: [id], entries: [entry] } = sortPicks([pick]), thing = getThing(doc, id ?? entry?.thing)
  if (!thing) return null
  if (id) return kindOf(thing) === KIND.place ? placeQuery(placeInfo(doc, id, thing)) : null
  const prop = entry && entryOf(doc, entry)
  return prop?.get('key') === 'adr' ? entryQuery(doc, thing, entry.thing, prop) : null
}

/** The first one opens on a plain click. */
export const MAP_SERVICES: { name: string; href: (q: MapQuery) => string }[] = [
  { name: 'Google Maps', href: ({ text, google }) => google ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}` },
  { name: tr('common.apple-maps'), href: ({ text, apple }) => apple ?? `https://maps.apple.com/?q=${encodeURIComponent(text)}` },
  {
    name: 'OpenStreetMap',
    // its search is less forgiving than the others, a known spot always works
    href: ({ text, spot }) =>
      spot
        ? `https://www.openstreetmap.org/?mlat=${spot.lat}&mlon=${spot.lon}#map=${spot.zoom}/${spot.lat}/${spot.lon}`
        : `https://www.openstreetmap.org/search?query=${encodeURIComponent(text)}`,
  },
]
