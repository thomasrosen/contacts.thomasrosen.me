import type * as Y from 'yjs'
import { stored } from '../i18n'
import { COUNTRIES, countryCodeOf, countryName, DEFAULT_COUNTRY, FACET_TITLE, facetLabel, hasParts, matchesFacet, textMentions, type AddressParts, type AdrFacet } from './address'
import { PLACE_FACETS, targetOf } from './geoData'
import { STATES } from './holidays'
import { fixedAddresses, getThing, isDeleted, kindOf, liveThings, memoDoc, propsOf, propValue, val } from './ops'
import { partAt } from './placeLevels'
import { keptPlace } from './placeParts'
import { parseGeo, placeInfo, whereIs } from './places'
import { KIND } from './schema'
import { fold } from './text'
import { topicNames } from './topics'

/*
 * Places a fact can name without anybody adding them: everything that stands in an address (house,
 * street, part of town, town, district, state, country), all countries and the German states.
 * They are no things of the document. Their id says what they are, like that of a date (factDates.ts):
 * "adr:locality|DE|Berlin", "adr:street|DE|Köln|Hauptstraße". Their page is the one an address
 * opens (PlacePage.tsx). One that something is kept about (placeParts.ts) is that thing.
 */
const ADR = 'adr:'
/** What stands in an id after the country. */
const FIELDS: Partial<Record<AdrFacet, (keyof AddressParts)[]>> = {
  streetAddress: ['locality', 'street', 'houseNumber'],
  street: ['locality', 'street'],
  neighbourhood: ['locality', 'neighbourhood'],
  sublocality: ['locality', 'sublocality'],
  cityDistrict: ['locality', 'cityDistrict'],
  locality: ['locality'],
  county: ['county'],
  region: ['region'],
  country: [],
}
/** Of several with the same name, all in use, the first of these is meant: "Berlin" is the town. */
const FIRST: AdrFacet[] = ['locality', 'region', 'country', 'sublocality', 'neighbourhood', 'cityDistrict', 'county', 'street', 'streetAddress']

export type FactPlace = { id: string; facet: AdrFacet; parts: AddressParts; name: string; /** how many addresses it stands in */ uses: number }

export const isPlaceId = (id: string) => id.startsWith(ADR)
export function placeIdOf(facet: AdrFacet, parts: AddressParts) {
  const clean = (s = '') => s.replace(/\|/g, ' ').trim()
  return ADR + [facet, clean(parts.country || DEFAULT_COUNTRY).toUpperCase(), ...(FIELDS[facet] ?? []).map((k) => clean(parts[k]))].join('|')
}
function read(id: string): FactPlace | undefined {
  const [facet, country, ...rest] = id.slice(ADR.length).split('|') as [AdrFacet, string, ...string[]]
  const fields = FIELDS[facet]
  if (!fields || !country || rest.length !== fields.length || rest.some((x) => !x)) return undefined
  return placeFrom(facet, { country, ...Object.fromEntries(fields.map((k, i) => [k, rest[i]])) })
}
function placeFrom(facet: AdrFacet, parts: AddressParts): FactPlace | undefined {
  const target = targetOf(facet, parts)
  return target ? { id: placeIdOf(facet, target.parts), facet, parts: target.parts, name: target.label, uses: 0 } : undefined
}
const keyOf = (p: FactPlace) => `${p.facet}|${targetOf(p.facet, p.parts)?.key}`

const KINDS = [KIND.person, KIND.org, KIND.event, KIND.place]
const allFactPlaces = (doc: Y.Doc) =>
  memoDoc(doc, 'factPlaces', { keys: ['adr', 'geo'] }, () => {
    const byKey = new Map<string, FactPlace>(), byName = new Map<string, FactPlace[]>()
    const call = (name: string, p: FactPlace) => {
      const key = fold(name.trim()), list = byName.get(key) ?? []
      if (key.length > 2 && !list.includes(p)) byName.set(key, [...list, p])
    }
    const add = (p: FactPlace | undefined, uses: number) => {
      if (!p) return undefined
      const key = keyOf(p), there = byKey.get(key) ?? p
      if (there === p) byKey.set(key, p)
      there.uses += uses
      call(there.name, there)
      return there
    }
    for (const kind of KINDS)
      for (const [, t] of liveThings(doc, kind))
        for (const [, p] of fixedAddresses(t)) {
          const { parts } = whereIs(doc, p), text = propValue(p).trim()
          if (hasParts(parts)) {
            const found = PLACE_FACETS.flatMap((f) => (f === 'country' && !parts.country ? [] : (add(placeFrom(f, parts), 1) ?? [])))
            // "Gasthaus Nolden": the address has a name
            if (text && !p.get('org') && kind !== KIND.place && found[0]?.facet === 'streetAddress') call(text, found[0])
          }
          // only written down, like "Berlin"
          else if (kind !== KIND.place && !p.get('org') && /^[\p{L} .'’-]{3,40}$/u.test(text)) {
            const country = countryCodeOf(text)
            add(country ? placeFrom('country', { country }) : placeFrom('locality', { locality: text }), 1)
          }
        }
    for (const state of Object.values(STATES)) {
      // kept the same in every language of the app
      const p = add(placeFrom('region', { region: stored(state, 'holiday'), country: 'DE' }), 0)
      if (p) call(state, p)
    }
    for (const { code, name } of COUNTRIES) {
      const p = add(placeFrom('country', { country: code }), 0)
      if (p) call(name, p)
    }
    for (const [name, code] of [['USA', 'US'], ['England', 'GB'], ['Holland', 'NL']]) call(name, byKey.get(keyOf(placeFrom('country', { country: code })!))!)
    for (const list of byName.values()) list.sort((a, b) => Number(b.uses > 0) - Number(a.uses > 0) || FIRST.indexOf(a.facet) - FIRST.indexOf(b.facet) || b.uses - a.uses)
    return { byKey, byName }
  })

/** What such an id means. It stays, also when no address names it any more. */
export function factPlace(doc: Y.Doc, id: string): FactPlace | undefined {
  const p = isPlaceId(id) ? read(id) : undefined
  return p && (allFactPlaces(doc).byKey.get(keyOf(p)) ?? p)
}
/** The id to use for it: a place that somebody set something about is a thing by now. */
function settled(doc: Y.Doc, p: FactPlace) {
  const part = partAt(p.facet, p.parts)
  return (part && keptPlace(doc, part)?.id) || p.id
}

/** Towns that are also ordinary words: only after "in", "nach" … */
const WORDS = new Set(['essen', 'halle', 'hof', 'singen', 'weiden', 'regen', 'wald', 'berg', 'see', 'senden', 'rain', 'stein', 'haus', 'brand', 'zelle', 'bad', 'markt'])

/** Every name that means such a place, and which. */
export const factPlaceNames = (doc: Y.Doc): { name: string; id: string; /** also an ordinary word */ word: boolean }[] =>
  memoDoc(doc, 'factPlaceNames', { keys: ['adr', 'geo'] }, () => [...allFactPlaces(doc).byName].map(([key, [p]]) => ({ name: fold(p.name) === key ? p.name : key, id: settled(doc, p), word: WORDS.has(key) })))

/** The place of that name, '' if there is none. */
export function placeCalled(doc: Y.Doc, name: string): string {
  const code = name.trim().length > 2 ? countryCodeOf(name) : ''
  const p = allFactPlaces(doc).byName.get(fold(name.trim()))?.[0] ?? (code ? placeFrom('country', { country: code }) : undefined)
  return p ? settled(doc, p) : ''
}

/** The same place, however it came into a fact: a house that is a thing by now, or a thing or a place that is only a name ("Köln"). Everything else stays as it is. */
export function asPlace(doc: Y.Doc, id: string): string {
  if (isPlaceId(id)) {
    const p = factPlace(doc, id)
    return p ? settled(doc, p) : ''
  }
  const t = id ? getThing(doc, id) : undefined, kind = t && kindOf(t)
  if (!t || isDeleted(t) || (kind !== KIND.topic && kind !== KIND.place)) return id
  if (kind === KIND.place && (hasParts(placeInfo(doc, id, t).parts) || parseGeo(val(t, 'geo')))) return id
  const names = kind === KIND.topic ? topicNames(t).filter((n) => !WORDS.has(fold(n))) : propsOf(t, 'adr').map(([, p]) => propValue(p))
  for (const n of names) {
    const same = allFactPlaces(doc).byName.get(fold(n.trim()))?.[0]
    if (same) return settled(doc, same)
  }
  return id
}

/** All of them whose name fits, to choose from. */
export const factPlaceList = (doc: Y.Doc): FactPlace[] => [...allFactPlaces(doc).byKey.values()].filter((p) => settled(doc, p) === p.id)

/** The line under the name: what it is, and where. */
export function factPlaceSub(p: FactPlace) {
  const where = facetLabel(p.facet, p.parts).split(', ').slice(1).join(', ')
  return [p.facet === 'country' ? FACET_TITLE.country : FACET_TITLE[p.facet], where || (p.facet === 'country' ? '' : countryName(p.parts.country))].filter(Boolean).join(' · ')
}

/** Whether somebody has an address there. */
export const hasAddressAt = (doc: Y.Doc, who: string, p: FactPlace) =>
  fixedAddresses(getThing(doc, who)).some(([, prop]) => {
    const { parts } = whereIs(doc, prop)
    return hasParts(parts) ? matchesFacet(p.facet, p.parts, parts) : textMentions(p.facet, p.parts, propValue(prop))
  })
