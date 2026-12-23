import type * as Y from 'yjs'
import { addressText, approxKey, hasParts, matchesFacet, norm, partsOf, type AddressParts, type AdrFacet } from './address'
import { targetOf } from './geoData'
import { newProp, newThing, setProps } from './migrate'
import { addProp, addressTypeOf, collator, createThing, displayName, endedBy, getThing, liveThings, memoDoc, propsOf, propValue, setProp, setVal, softDeleteThing, val, type AddressType } from './ops'
import { comparePeriods, formatPeriod, parseApprox, periodSortKey } from './period'
import { getRoots, KIND, type YProp, type YThing } from './schema'

/*
 * Places: a café, a park, a doctor's practice. A place is one spot and never moves: when a café
 * moves, its new spot is another place. A thing of kind 'place' with
 *
 *   name           what is there
 *   adr            its address (parts as on a person, value empty), if it has one
 *   geo            "50.73743,7.09820" (latitude, longitude): the exact spot. Without it the spot
 *                  comes from the address; with it a place needs no address. `rough` ("1") on it:
 *                  only roughly there (from the Google Maps import, see placeLinks.ts)
 *   placeCategory  one entry per category: the category's id, with start/end (and startApprox/
 *                  endApprox) like an address, so a club can become a sauna
 *   url, note      as on a person
 *
 * Categories are things of kind 'placeCategory' (label, emoji, order), the same for everybody.
 * There are two sorts, kept apart by `about`:
 *   'place'   what a place is ("Cafés")
 *   'person'  what it is to somebody ("Lived", "Visited"): the label of an address on a person.
 *             It stays plain text there; what is known about it (emoji, addressType) is matched by
 *             name, like roles
 *
 * An address and a place belong together when it is the same house (placesAt), or when somebody
 * picked the place for it: then the address has its id (`place`), which also works for a place
 * without an address. Either way the address keeps its own text and parts, so a person's address
 * never changes because somebody edits a place.
 */

export type CategoryAbout = 'place' | 'person'
export type PlaceCategory = { id: string; label: string; emoji: string; about: CategoryAbout; /** only 'person' */ type: AddressType; order: number }

export const DEFAULT_PLACE_CATEGORIES: { id: string; emoji: string; label: string; about: CategoryAbout; type?: AddressType }[] = [
  ...(
    [
      ['cafes', '🍰', 'Cafés'],
      ['restaurant', '🍕', 'Restaurant + TakeAway'],
      ['fine-restaurant', '🍽️', 'Fine Restaurant'],
      ['ice-cream', '🍦', 'Ice Cream'],
      ['bars', '🍹', 'Bars / Pubs / Going out'],
      ['clubbing', '🪩', 'Clubbing'],
      ['queer', '🏳️‍🌈', 'Queer'],
      ['theater', '✨', 'Theater / Musical / Varieté'],
      ['cinema', '🍿', 'Cinema'],
      ['museum', '🖼️', 'Museum'],
      ['sightseeing', '🗽', 'Sightseeing'],
      ['parks', '🌳', 'Parks / Regeneration'],
      ['kirmes', '🎡', 'rollercoaster / kirmes'],
      ['sport', '🏆', 'Sport'],
      ['library', '📚', 'Library'],
      ['groceries', '🍎', 'Groceries'],
      ['shopping', '🛍️', 'Shopping in General'],
      ['skateboard', '🛹', 'Skateboard Läden'],
      ['doctors', '⛑️', 'Doctors'],
      ['hotel', '🏨', 'Hotel / Hostel'],
      ['station', '🚂', 'Station (Bus, Train, …)'],
      ['dont', '⛔️', 'DONT'],
    ] as const
  ).map(([id, emoji, label]) => ({ id: `place-${id}`, emoji, label, about: 'place' as const })),
  { id: 'person-place-lived', emoji: '🏠', label: 'Lived', about: 'person', type: 'home' },
  { id: 'person-place-work', emoji: '💼', label: 'Work', about: 'person', type: 'work' },
  { id: 'person-place-born', emoji: '👶', label: 'Born', about: 'person', type: 'origin' },
  { id: 'person-place-grew-up', emoji: '🌱', label: 'Grew-Up', about: 'person', type: 'origin' },
  { id: 'person-place-visited', emoji: '👣', label: 'Visited', about: 'person', type: 'visit' },
  { id: 'person-place-want', emoji: '⭐️', label: 'Want to go', about: 'person', type: 'wish' },
]

/** Fixed ids, so a deleted one stays deleted. */
const missing = (doc: Y.Doc) => DEFAULT_PLACE_CATEGORIES.filter((c) => !getRoots(doc).things.has(c.id))
export const needsPlaceCategories = (doc: Y.Doc) => missing(doc).length > 0

export function ensurePlaceCategories(doc: Y.Doc) {
  const now = Date.now()
  const s = { at: now, by: 'system' }
  doc.transact(() => {
    for (const c of missing(doc)) {
      const t = newThing(KIND.placeCategory, undefined, now)
      const props = [newProp('label', c.label, 0, s), newProp('emoji', c.emoji, 1, s), newProp('about', c.about, 2, s), newProp('order', String(100 + DEFAULT_PLACE_CATEGORIES.indexOf(c)), 3, s)]
      if (c.type) props.push(newProp('addressType', c.type, 4, s))
      setProps(t, props)
      getRoots(doc).things.set(c.id, t)
    }
  }, 'migration')
}

// ---------------------------------------------------------------- categories

const CATEGORY_KEYS = ['label', 'emoji', 'about', 'order', 'addressType']

/** All of them, in the order they were made. */
export const placeCategories = (doc: Y.Doc, about: CategoryAbout): PlaceCategory[] =>
  memoDoc(doc, `placeCategories:${about}`, { keys: CATEGORY_KEYS }, () =>
    liveThings(doc, KIND.placeCategory)
      .map(([id, t]) => categoryInfo(id, t))
      .filter((c) => c.about === about)
      .sort((a, b) => a.order - b.order),
  )

const categoryInfo = (id: string, t: YThing): PlaceCategory => ({
  id,
  label: val(t, 'label').trim(),
  emoji: val(t, 'emoji').trim(),
  about: val(t, 'about') === 'person' ? 'person' : 'place',
  type: val(t, 'addressType').replace('none', '') as AddressType,
  order: Number(val(t, 'order')) || ((t.get('createdAt') as number) ?? 0),
})

export function createPlaceCategory(doc: Y.Doc, user: string, about: CategoryAbout, label = '', emoji = '') {
  return createThing(doc, user, KIND.placeCategory, [
    { key: 'label', value: label.trim() },
    { key: 'emoji', value: emoji },
    { key: 'about', value: about },
  ])
}

export const labelKey = (s: string) => s.trim().toLowerCase()

/** The labels of people's addresses, with how often each is used; those nobody set up have no id. */
export type PersonLabel = { key: string; label: string; emoji: string; type: AddressType; id?: string; uses: { thing: string; propId: string }[] }

export const personLabels = (doc: Y.Doc): PersonLabel[] =>
  memoDoc(doc, 'personLabels', { keys: ['adr', ...CATEGORY_KEYS] }, () => {
    const out = new Map<string, PersonLabel>()
    for (const c of placeCategories(doc, 'person')) if (!out.has(labelKey(c.label)) || !c.label) out.set(labelKey(c.label) || c.id, { key: labelKey(c.label) || c.id, label: c.label, emoji: c.emoji, type: c.type, id: c.id, uses: [] })
    for (const [thing, t] of liveThings(doc, KIND.person))
      for (const [propId, p] of propsOf(t, 'adr')) {
        const label = String(p.get('label') ?? '').trim(), key = labelKey(label)
        if (!key) continue
        let l = out.get(key)
        if (!l) out.set(key, (l = { key, label, emoji: '', type: addressTypeOf(doc, label), uses: [] }))
        l.uses.push({ thing, propId })
      }
    return [...out.values()]
  })

/** Give a label an emoji or a type; it gets its thing when it has none yet. */
export function setPersonLabel(doc: Y.Doc, user: string, l: PersonLabel, key: 'emoji' | 'addressType', value: string) {
  doc.transact(() => {
    const id = l.id ?? createPlaceCategory(doc, user, 'person', l.label)
    setVal(doc, user, getThing(doc, id)!, key, value)
  })
}

/** Rename a label at every address; one that exists already takes it in. */
export function renamePersonLabel(doc: Y.Doc, user: string, l: PersonLabel, to: string) {
  const label = to.trim()
  if (!label || label === l.label) return
  const other = labelKey(label) !== l.key ? personLabels(doc).find((x) => x.key === labelKey(label)) : undefined
  doc.transact(() => {
    for (const u of l.uses) setProp(doc, user, getThing(doc, u.thing)!, u.propId, 'label', other?.label ?? label)
    if (!l.id) return
    if (other?.id) softDeleteThing(doc, user, l.id)
    else setVal(doc, user, getThing(doc, l.id)!, 'label', other?.label ?? label)
  })
}

/** Take a label away, also from the addresses that have it (they stay). */
export function deletePersonLabel(doc: Y.Doc, user: string, l: PersonLabel) {
  doc.transact(() => {
    for (const u of l.uses) setProp(doc, user, getThing(doc, u.thing)!, u.propId, 'label', '')
    if (l.id) softDeleteThing(doc, user, l.id)
  })
}

// ---------------------------------------------------------------- places

export type LngLat = [number, number]
export type PlaceCategoryEntry = PlaceCategory & { propId: string; prop: YProp; start: string; end: string; /** no longer */ past: boolean }
export type PlaceInfo = { id: string; t: YThing; name: string; parts: AddressParts; /** the exact spot, if somebody set it */ geo?: LngLat; /** that spot is only a rough one */ rough: boolean; categories: PlaceCategoryEntry[] }

/** "50.73743, 7.09820" (as Google Maps copies it) → [longitude, latitude] */
export function parseGeo(s: string): LngLat | undefined {
  const m = /^\s*(?:geo:)?\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(s)
  if (!m) return undefined
  const lat = Number(m[1]), lng = Number(m[2])
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lng, lat] : undefined
}
/** Five digits after the point: about a metre. */
export const formatGeo = ([lng, lat]: LngLat) => `${lat.toFixed(5)},${lng.toFixed(5)}`

const str = (p: YProp, k: string) => String(p.get(k) ?? '').trim()
export const entryPeriod = (e: PlaceCategoryEntry) =>
  formatPeriod(e.start, e.end, { start: parseApprox(str(e.prop, approxKey('start'))), end: parseApprox(str(e.prop, approxKey('end')), -1) })

/** A place's categories: what it is now first, then what it was, newest first. */
export function categoriesOf(doc: Y.Doc, t: YThing): PlaceCategoryEntry[] {
  return propsOf(t, 'placeCategory')
    .flatMap(([propId, prop]): PlaceCategoryEntry[] => {
      const id = propValue(prop), c = getThing(doc, id)
      if (!c || c.get('deletedAt')) return []
      const end = str(prop, 'end')
      return [{ ...categoryInfo(id, c), propId, prop, start: str(prop, 'start'), end, past: endedBy(end) }]
    })
    .map((e, i) => ({ e, i }))
    .sort((a, b) => Number(a.e.past) - Number(b.e.past) || (a.e.past ? comparePeriods(periodSortKey(a.e.start, a.e.end), periodSortKey(b.e.start, b.e.end)) : 0) || a.i - b.i)
    .map((x) => x.e)
}

export const placeInfo = (doc: Y.Doc, id: string, t: YThing): PlaceInfo => ({
  id,
  t,
  name: displayName(t),
  parts: partsOf(propsOf(t, 'adr')[0]?.[1]),
  geo: parseGeo(val(t, 'geo')),
  rough: propsOf(t, 'geo')[0]?.[1].get('rough') === '1',
  categories: categoriesOf(doc, t),
})

const PLACE_KEYS = ['name', 'adr', 'geo', 'placeCategory', ...CATEGORY_KEYS]

export const livePlaces = (doc: Y.Doc): PlaceInfo[] =>
  memoDoc(doc, 'livePlaces', { keys: PLACE_KEYS }, () =>
    liveThings(doc, KIND.place)
      .map(([id, t]) => placeInfo(doc, id, t))
      .sort((a, b) => collator.compare(a.name, b.name)),
  )

/** The emoji a place is shown with: of what it is now, else of what it was. */
export const placeEmoji = (p: PlaceInfo) => p.categories.find((c) => c.emoji)?.emoji ?? ''
/** Its address in one line, '' without one. */
export const placeAddress = (p: PlaceInfo) => (hasParts(p.parts) ? addressText('', p.parts) : '')

function push<T>(m: Map<string, T[]>, key: string, x: T) {
  const list = m.get(key)
  if (list) list.push(x)
  else m.set(key, [x])
}

/** Places by category, those that have it now and those that had it. */
export const placesByCategory = (doc: Y.Doc) =>
  memoDoc(doc, 'placesByCategory', { keys: PLACE_KEYS }, () => {
    const out = new Map<string, PlaceInfo[]>()
    for (const p of livePlaces(doc)) for (const id of new Set(p.categories.map((c) => c.id))) push(out, id, p)
    return out
  })

const houseOf = (parts: AddressParts) => targetOf('streetAddress', parts)?.key

const byHouse = (doc: Y.Doc) =>
  memoDoc(doc, 'placesByHouse', { keys: PLACE_KEYS }, () => {
    const out = new Map<string, PlaceInfo[]>()
    for (const p of livePlaces(doc)) {
      const key = houseOf(p.parts)
      if (key) push(out, key, p)
    }
    return out
  })

/**
 * The places an address means: those in the same house. With a name on the address ("Café Mokka")
 * and a place there called the same, only that one: a house can hold several.
 */
export function placesAt(doc: Y.Doc, parts: AddressParts, name = ''): PlaceInfo[] {
  const key = houseOf(parts)
  const there = (key && byHouse(doc).get(key)) || []
  const same = name.trim() ? there.filter((p) => norm(p.name) === norm(name)) : []
  return same.length ? same : there
}

/** The place an address is linked to, for good or until its name is changed. */
export function linkedPlace(doc: Y.Doc, prop: YProp): PlaceInfo | undefined {
  const id = str(prop, 'place'), t = id ? getThing(doc, id) : undefined
  return t && !t.get('deletedAt') ? placeInfo(doc, id, t) : undefined
}
/** The places an address means: the one it is linked to, else those in the same house. */
export function placesOf(doc: Y.Doc, prop: YProp): PlaceInfo[] {
  const linked = linkedPlace(doc, prop)
  return linked ? [linked] : placesAt(doc, partsOf(prop), propValue(prop))
}
/** What an address linked to this place says: its name and address as they are now. They stay when the place is changed. */
export const linkTo = (p: PlaceInfo): Record<string, string> => ({ ...(p.parts as Record<string, string>), value: val(p.t, 'name').trim(), place: p.id })

/** Places that share a part of an address (the same street, the same town). */
export const placesWith = (doc: Y.Doc, facet: AdrFacet, parts: AddressParts) => livePlaces(doc).filter((p) => hasParts(p.parts) && matchesFacet(facet, parts, p.parts))

export type PlaceVisitor = { id: string; t: YThing; propId: string; prop: YProp }
/** Who has a place among their addresses (people, organisations) and which events are there, by place. */
export const placeVisitors = (doc: Y.Doc): Map<string, PlaceVisitor[]> =>
  memoDoc(doc, 'placeVisitors', { keys: PLACE_KEYS }, () => {
    const out = new Map<string, PlaceVisitor[]>()
    if (!livePlaces(doc).length) return out
    for (const kind of [KIND.person, KIND.org, KIND.event])
      for (const [id, t] of liveThings(doc, kind))
        for (const [propId, prop] of propsOf(t, 'adr'))
          for (const p of placesOf(doc, prop)) push(out, p.id, { id, t, propId, prop })
    return out
  })

/** The label of a link to the place in Google Maps or Apple Karten. */
export const linkLabel = (url: string) => (/^https:\/\/maps\.apple\./.test(url) ? 'Apple Karten' : 'Google Maps')
export type NewPlace = { name?: string; parts?: AddressParts; geo?: LngLat; rough?: boolean; categories?: string[]; /** in Google Maps or Apple Karten */ url?: string; note?: string }

export function createPlace(doc: Y.Doc, user: string, p: NewPlace) {
  return createThing(doc, user, KIND.place, [
    { key: 'name', value: p.name?.trim() ?? '' },
    ...(p.parts && hasParts(p.parts) ? [{ key: 'adr', extra: { ...p.parts } as Record<string, string> }] : []),
    ...(p.geo ? [{ key: 'geo', value: formatGeo(p.geo), extra: (p.rough ? { rough: '1' } : {}) as Record<string, string> }] : []),
    ...(p.categories ?? []).map((value) => ({ key: 'placeCategory', value })),
    ...(p.url ? [{ key: 'url', value: p.url, label: linkLabel(p.url) }] : []),
    ...(p.note?.trim() ? [{ key: 'note', value: p.note.trim(), text: true }] : []),
  ])
}

/** Somebody (or OpenStreetMap) knows the spot now, so it is no longer a rough one. '' takes it away. */
export function setSpot(doc: Y.Doc, user: string, t: YThing, geo: string) {
  doc.transact(() => {
    setVal(doc, user, t, 'geo', geo)
    const prop = propsOf(t, 'geo')[0]
    if (prop) setProp(doc, user, t, prop[0], 'rough', '')
  })
}

export const addPlaceCategory = (doc: Y.Doc, user: string, t: YThing, id: string) => addProp(doc, user, t, 'placeCategory', { value: id })
