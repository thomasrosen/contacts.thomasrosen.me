import { textsOf, wordText } from './words'
import { tr } from '../i18n'
import type * as Y from 'yjs'
import { addressLines, addressText, approxKey, hasParts, linesToText, norm, partsOf, type AddressParts, type AdrFacet } from './address'
import { targetOf } from './geoData'
import { guideNamed, type GuideKind } from './guide'
import { newProp, newThing, setProps } from './migrate'
import { addProp, addressTypeOf, collator, createThing, displayName, endedBy, fixedAddresses, getThing, isPassing, kindOf, liveThings, memoDoc, propsOf, propValue, resolveWho, setProp, setVal, softDeleteThing, val, type AddressType } from './ops'
import { categoryMark, readMark } from './mark'
import { comparePeriods, formatPeriod, parseApprox, periodSortKey } from './period'
import { cutTo, isLevel, partTitle } from './placeLevels'
import { getRoots, KIND, type YProp, type YThing } from './schema'

/*
 * Places and what is there.
 *
 * A place is an address, or only a spot (a meadow by the river). It says nothing about what is
 * there: a café is an organisation that has this address, like a person who lives there. Every
 * house is a place by itself; it only becomes a thing (kind 'place') once somebody sets something
 * that belongs to the place alone:
 *
 *   adr    its address (parts as on a person). The value is its name, if it has one ("Alte Post",
 *          "Liegewiese"); a place without an address may have only that
 *   name   its name instead, if it was something else before (changeKind.ts)
 *   geo    "50.73743,7.09820" (latitude, longitude): the exact spot. Without it the spot comes
 *          from the address. `rough`: "1" when it is only about there (imported, see placeQueue.ts)
 *   note   as on a person
 *   part   only on a place that stands for a part of addresses ("street", "locality" …, placeLevels.ts): what
 *          somebody set about a street, a town, a country. Its `adr` is that part and what it lies in
 *   orgCategory   what it is ("Sightseeing"), as on an organisation
 *
 * An address (`adr` on a person, an organisation, an event) belongs to the place in the same house
 * (placesAt), or to the one somebody picked: then it has the place's id (`place`), which also
 * works without an address. The address keeps its own text and parts, so nobody's address changes
 * because somebody edits a place or an organisation moves. With parts of its own missing, those of
 * the place count (whereIs).
 *
 * The exact spot of an address is that of its place. Where it has none and is no house, the address
 * keeps it itself (`geo` on the entry, like on a place): "somewhere here in Köln" says nothing about
 * Köln. setAddressSpot puts it where it belongs.
 *
 * On a person or an event an address can also mean an organisation there ("Visited: Café Mokka"):
 * then it has the organisation's id (`org`).
 *
 * What an organisation is ("Cafés"): `orgCategory` on it, one entry per category with the
 * category's id and start/end (and startApprox/endApprox) like an address, so a club can become a
 * sauna. The categories are things of kind 'orgCategory' (label, icon, color, emoji, order, usedFor),
 * the same for everybody. The app calls them labels: `usedFor` says what one can be given to ("org,media"; missing:
 * only organisations). People have them like organisations do, photos and files as in mediaLabels.ts.
 * `guide` says that texts with it are shown as a recipe or as instructions ("recipe", "howto", "none");
 * missing: its name decides, so that one somebody made themselves works just the same.
 *
 * What an address is to a person ("Lived", "Visited"): its label, plain text there; what is known
 * about it is a thing of kind 'addressLabel' (label, icon, color, emoji, addressType, order), matched by name,
 * like roles.
 */

/** What a label can be given to. media: photos and videos, file: everything else in the library. */
export const LABEL_FOR = ['person', 'org', 'place', 'task', 'media', 'file'] as const
export type LabelFor = (typeof LABEL_FOR)[number]
/** Everything a category can be for: also connections (ops/categories), and what addresses are to people. */
export const CATEGORY_FOR = ['link', ...LABEL_FOR, 'address'] as const
export type CategoryFor = (typeof CATEGORY_FOR)[number]
export type OrgCategory = { id: string; label: string; /** what it is kept as */ name: string; emoji: string; /** what it is shown with (mark.ts) */ mark: string; order: number; uses: LabelFor[]; /** photos that have it lie further in front in their stack (stacks.ts) */ front: boolean; /** what a text that has it is shown as */ guide?: GuideKind }

const DEFAULT_ORG_CATEGORIES = [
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

const DEFAULT_ADDRESS_LABELS: [string, string, string, AddressType][] = [
  ['lived', '🏠', 'Lived', 'home'],
  ['work', '💼', 'Work', 'work'],
  ['born', '👶', 'Born', 'origin'],
  ['grew-up', '🌱', 'Grew-Up', 'origin'],
  ['visited', '👣', 'Visited', 'visit'],
  ['want', '⭐️', 'Want to go', 'wish'],
  ['died', '🕊️', 'Died', 'origin'],
]
/** What the app calls the addresses it writes down by itself (live.ts). Not among the others: new ones come last. */
export const LIVE_LABEL = 'address-label-live'

/** What the app finds on photos and in files by itself (mediaLabels.ts), and the colours (photoColors.ts). */
const DEFAULT_MEDIA_LABELS: [string, string, string, LabelFor[]][] = [
  ['inside', '🛋️', 'Drinnen', ['media']],
  ['outside', '🌤️', 'Draußen', ['media']],
  ['day', '☀️', 'Tag', ['media']],
  ['night', '🌙', 'Nacht', ['media']],
  ['nature', '🌿', 'Natur', ['media']],
  ['city', '🏙️', 'Stadt', ['media']],
  ['people', '🧍', 'Menschen', ['media']],
  ['portrait', '👤', 'Porträt', ['media']],
  ['group', '👥', 'Gruppenfoto', ['media']],
  ['document', '📄', 'Dokument', ['media', 'file']],
  ['receipt', '🧾', 'Quittung', ['media', 'file']],
  ['poster', '🪧', 'Poster', ['media', 'file']],
  ['diary', '📔', 'Tagebuch', ['media', 'file']],
  ['red', '🔴', 'Rot', ['media']],
  ['orange', '🟠', 'Orange', ['media']],
  ['yellow', '🟡', 'Gelb', ['media']],
  ['green', '🟢', 'Grün', ['media']],
  ['blue', '🔵', 'Blau', ['media']],
  ['purple', '🟣', 'Lila', ['media']],
  ['pink', '🩷', 'Rosa', ['media']],
  ['brown', '🟤', 'Braun', ['media']],
  ['black', '⚫️', 'Schwarz', ['media']],
  ['white', '⚪️', 'Weiß', ['media']],
  ['grey', '🩶', 'Grau', ['media']],
  ['pretty', '💖', 'Hübsch', ['media']],
  ['informative', '💡', 'Informativ', ['media']],
  ['screenshot', '📱', 'Screenshot', ['media']],
  ['voicemail', '📞', 'Voicemail', ['file']],
  // they decide how a text is shown (`guide` below)
  ['recipe', '🍲', 'Rezept', ['file']],
  ['howto', '🛠️', 'Anleitung', ['file']],
  ['purchase', '🛒', 'Einkauf', ['media', 'file']],
]

/** Only given by hand: photos with them lie in front in their stack. */
const FRONT = ['org-category-pretty', 'org-category-informative']

/** Fixed ids, so a deleted one stays deleted. New ones at the end: their place here is their order. */
const DEFAULTS: { id: string; kind: string; emoji: string; label: string; type?: AddressType; uses?: LabelFor[] }[] = [
  ...DEFAULT_ORG_CATEGORIES.map(([id, emoji, label]) => ({ id: `org-category-${id}`, kind: KIND.orgCategory, emoji, label })),
  ...DEFAULT_ADDRESS_LABELS.map(([id, emoji, label, type]) => ({ id: `address-label-${id}`, kind: KIND.addressLabel, emoji, label, type })),
  ...DEFAULT_MEDIA_LABELS.map(([id, emoji, label, uses]) => ({ id: `org-category-${id}`, kind: KIND.orgCategory, emoji, label, uses })),
  { id: LIVE_LABEL, kind: KIND.addressLabel, emoji: '📍', label: 'Live Location', type: 'live' },
]
/** Somebody made one for recipes before this one came: a second one would only confuse. */
const hasOwn = (doc: Y.Doc, id: string) => {
  const kind = GUIDES.get(id)
  return !!kind && [...getRoots(doc).things].some(([x, t]) => kindOf(t) === KIND.orgCategory && guideFor(x, t) === kind)
}
const missing = (doc: Y.Doc) => DEFAULTS.filter((c) => !getRoots(doc).things.has(c.id) && !hasOwn(doc, c.id))
export const needsPlaceCategories = (doc: Y.Doc) => missing(doc).length > 0

export function ensurePlaceCategories(doc: Y.Doc) {
  const now = Date.now()
  const s = { at: now, by: 'system' }
  doc.transact(() => {
    for (const c of missing(doc)) {
      const t = newThing(c.kind, undefined, now)
      const props = [newProp('label', c.label, 0, s), newProp('emoji', c.emoji, 1, s), newProp('order', String(100 + DEFAULTS.indexOf(c)), 2, s)]
      if (c.type) props.push(newProp('addressType', c.type, 3, s))
      if (c.uses) props.push(newProp('usedFor', c.uses.join(','), 3, s))
      if (FRONT.includes(c.id)) props.push(newProp('front', '1', 4, s))
      setProps(t, props)
      getRoots(doc).things.set(c.id, t)
    }
  }, 'migration')
}

/** "Mag ich" was a default for one afternoon: too vague. Addresses that have it keep it as text. */
const LIKE = 'address-label-like'
export const needsLikeRemoved = (doc: Y.Doc) => {
  const t = getThing(doc, LIKE)
  return !!t && !t.get('deletedAt') && val(t, 'label') === 'Mag ich'
}
export const removeLike = (doc: Y.Doc) => softDeleteThing(doc, 'system', LIKE)

// ---------------------------------------------------------------- labels: what organisations and others are

const CATEGORY_KEYS = ['label', 'emoji', 'icon', 'color', 'order', 'addressType', 'usedFor', 'front', 'guide']

const categoryInfo = (id: string, t: YThing): OrgCategory => ({
  id,
  label: wordText(t.doc, val(t, 'label').trim()),
  name: val(t, 'label').trim(),
  emoji: val(t, 'emoji').trim(),
  mark: categoryMark(id, t),
  order: Number(val(t, 'order')) || ((t.get('createdAt') as number) ?? 0),
  uses: usesOf(t, id),
  front: val(t, 'front') === '1',
  guide: guideFor(id, t),
})
/** Those the app came with are meant for it, whatever they are called by now. */
const GUIDES: ReadonlyMap<string, GuideKind> = new Map([['org-category-recipe', 'recipe'], ['org-category-howto', 'howto']])
function guideFor(id: string, t: YThing): GuideKind | undefined {
  const said = val(t, 'guide'), name = val(t, 'label').trim()
  if (said) return said === 'recipe' || said === 'howto' ? said : undefined
  return GUIDES.get(id) ?? (usesOf(t, id).includes('file') ? [name, ...(t.doc ? Object.values(textsOf(t.doc, name)) : [])].map(guideNamed).find(Boolean) : undefined)
}
/** Of those the app came with, these are places as often as organisations. All others begin with organisations only. */
const PLACES_TOO = new Set(['sightseeing', 'parks', 'station'].map((x) => `org-category-${x}`))
const usesOf = (t: YThing, id = ''): LabelFor[] => {
  const kept = val(t, 'usedFor')
  return kept ? LABEL_FOR.filter((x) => kept.split(',').includes(x)) : PLACES_TOO.has(id) ? ['org', 'place'] : ['org']
}
/** Says what a label can be given to. Those who have it keep it. */
export const setLabelUses = (doc: Y.Doc, user: string, id: string, uses: LabelFor[]) => keepGuide(doc, user, id, (t) => setVal(doc, user, t, 'usedFor', LABEL_FOR.filter((x) => uses.includes(x)).join(',') || 'none'))

/** Says what texts with it are shown as; '': like any other. */
export const setLabelGuide = (doc: Y.Doc, user: string, id: string, guide: GuideKind | '') => setVal(doc, user, getThing(doc, id)!, 'guide', guide || 'none')
/** What texts with it are shown as stays, also where only its name said so. */
function keepGuide(doc: Y.Doc, user: string, id: string, change: (t: YThing) => void) {
  const t = getThing(doc, id)!, before = guideFor(id, t)
  change(t)
  if (before && guideFor(id, t) !== before) setLabelGuide(doc, user, id, before)
}
export const renameOrgCategory = (doc: Y.Doc, user: string, id: string, name: string) => keepGuide(doc, user, id, (t) => setVal(doc, user, t, 'label', name))
/** The labels that make a text a recipe or instructions. Those the app came with do even where they are not in the list. */
export const guideLabels = (doc: Y.Doc): ReadonlyMap<string, GuideKind> =>
  memoDoc(doc, 'guideLabels', { keys: CATEGORY_KEYS }, () => {
    const out = new Map(GUIDES)
    for (const c of orgCategories(doc)) if (c.guide) out.set(c.id, c.guide)
    else out.delete(c.id)
    return out
  })
/** The one to give to a new recipe or new instructions. */
export const guideLabelId = (doc: Y.Doc, kind: GuideKind) => orgCategories(doc).find((c) => c.guide === kind)?.id ?? `org-category-${kind}`

/** Says whether it brings a photo to the front of its stack. */
export const setLabelFront = (doc: Y.Doc, user: string, id: string, front: boolean) => setVal(doc, user, getThing(doc, id)!, 'front', front ? '1' : '0')
export const frontLabels = (doc: Y.Doc) => orgCategories(doc).filter((c) => c.front).map((c) => c.id)

/** The labels for something, in the order they were made. */
export const labelsFor = (doc: Y.Doc, use: LabelFor) => orgCategories(doc).filter((c) => c.uses.includes(use))
/** All of them, in the order they were made. */
export const orgCategories = (doc: Y.Doc): OrgCategory[] =>
  memoDoc(doc, 'orgCategories', { keys: CATEGORY_KEYS }, () =>
    liveThings(doc, KIND.orgCategory)
      .map(([id, t]) => categoryInfo(id, t))
      .sort((a, b) => a.order - b.order),
  )

const createCategory = (doc: Y.Doc, user: string, kind: string, label: string, emoji: string) =>
  createThing(doc, user, kind, [
    { key: 'label', value: label.trim() },
    { key: 'emoji', value: emoji },
  ])
export function createOrgCategory(doc: Y.Doc, user: string, label = '', emoji = '', uses: LabelFor[] = ['org']) {
  const id = createCategory(doc, user, KIND.orgCategory, label, emoji)
  setLabelUses(doc, user, id, uses)
  return id
}
export const createAddressLabel = (doc: Y.Doc, user: string, label = '', emoji = '') => createCategory(doc, user, KIND.addressLabel, label, emoji)

export type OrgCategoryEntry = OrgCategory & { propId: string; prop: YProp; start: string; end: string; /** no longer */ past: boolean }

const str = (p: YProp, k: string) => String(p.get(k) ?? '').trim()
export const entryPeriod = (e: OrgCategoryEntry) =>
  formatPeriod(e.start, e.end, { start: parseApprox(str(e.prop, approxKey('start'))), end: parseApprox(str(e.prop, approxKey('end')), -1) })

/** The labels of an organisation or person: what it is now first, then what it was, newest first. */
export function categoriesOf(doc: Y.Doc, t: YThing | undefined): OrgCategoryEntry[] {
  return propsOf(t, 'orgCategory')
    .flatMap(([propId, prop]): OrgCategoryEntry[] => {
      const id = propValue(prop), c = getThing(doc, id)
      if (!c || c.get('deletedAt')) return []
      const end = str(prop, 'end')
      return [{ ...categoryInfo(id, c), propId, prop, start: str(prop, 'start'), end, past: endedBy(end) }]
    })
    .map((e, i) => ({ e, i }))
    .sort((a, b) => Number(a.e.past) - Number(b.e.past) || (a.e.past ? comparePeriods(periodSortKey(a.e.start, a.e.end), periodSortKey(b.e.start, b.e.end)) : 0) || a.i - b.i)
    .map((x) => x.e)
}

export const addOrgCategory = (doc: Y.Doc, user: string, t: YThing, id: string) => addProp(doc, user, t, 'orgCategory', { value: id })

const markOf = (t: YThing | undefined, kind: string) => (t?.doc && kindOf(t) === kind ? (categoriesOf(t.doc, t).find((c) => readMark(c.mark).icon || readMark(c.mark).emoji)?.mark ?? '') : '')
/** What an organisation is shown with (mark.ts): the symbol of what it is now, else of what it was. A colour alone says too little. */
export const orgMark = (t: YThing | undefined) => markOf(t, KIND.org)
/** The same of a place that has categories of its own. */
export const placeMark = (t: YThing | undefined) => markOf(t, KIND.place)

function push<T>(m: Map<string, T[]>, key: string, x: T) {
  const list = m.get(key)
  if (list) list.push(x)
  else m.set(key, [x])
}

export type OrgInCategory = { id: string; t: YThing; categories: OrgCategoryEntry[] }
/** Organisations by category, those that have it now and those that had it, by name. */
export const orgsByCategory = (doc: Y.Doc) => byCategory(doc, KIND.org)
/** The same of places. */
export const placesByCategory = (doc: Y.Doc) => byCategory(doc, KIND.place)
/** The same of people. */
export const peopleByCategory = (doc: Y.Doc) => byCategory(doc, KIND.person)
/** The same of tasks. */
export const tasksByCategory = (doc: Y.Doc) => byCategory(doc, KIND.task)
const byCategory = (doc: Y.Doc, kind: 'org' | 'person' | 'place' | 'task') =>
  memoDoc(doc, `${kind}sByCategory`, { keys: ['name', 'givenName', 'familyName', 'nickname', 'orgCategory', 'adr', 'part', 'title', ...CATEGORY_KEYS] }, () => {
    const out = new Map<string, OrgInCategory[]>()
    for (const [id, t] of liveThings(doc, kind)) {
      const categories = categoriesOf(doc, t)
      for (const c of new Set(categories.map((e) => e.id))) push(out, c, { id, t, categories: categories.filter((e) => e.id === c) })
    }
    const name = (x: OrgInCategory) => (kind === KIND.place ? placeTitle(placeInfo(doc, x.id, x.t)) : displayName(x.t))
    for (const list of out.values()) list.sort((a, b) => collator.compare(name(a), name(b)))
    return out
  })

// ---------------------------------------------------------------- what addresses are to people

export const labelKey = (s: string) => s.trim().toLowerCase()

/** The labels of people's addresses as they are kept (wordText shows them), with how often each is used; those nobody set up have no id. */
export type PersonLabel = { key: string; label: string; emoji: string; mark: string; type: AddressType; id?: string; uses: { thing: string; propId: string }[] }

export const personLabels = (doc: Y.Doc): PersonLabel[] =>
  memoDoc(doc, 'personLabels', { keys: ['adr', ...CATEGORY_KEYS] }, () => {
    const out = new Map<string, PersonLabel>()
    const known = liveThings(doc, KIND.addressLabel).map(([id, t]) => ({ ...categoryInfo(id, t), type: val(t, 'addressType').replace('none', '') as AddressType }))
    for (const c of known.sort((a, b) => a.order - b.order)) if (!out.has(labelKey(c.name)) || !c.name) out.set(labelKey(c.name) || c.id, { key: labelKey(c.name) || c.id, label: c.name, emoji: c.emoji, mark: c.mark, type: c.type, id: c.id, uses: [] })
    for (const [thing, t] of liveThings(doc, KIND.person))
      for (const [propId, p] of propsOf(t, 'adr')) {
        const label = String(p.get('label') ?? '').trim(), key = labelKey(label)
        if (!key) continue
        let l = out.get(key)
        if (!l) out.set(key, (l = { key, label, emoji: '', mark: '', type: addressTypeOf(doc, label), uses: [] }))
        l.uses.push({ thing, propId })
      }
    return [...out.values()]
  })

/** The labels to choose from when somebody gets an address. */
export const labelChoices = (doc: Y.Doc) => personLabels(doc).filter((l) => l.label && l.type !== 'live').map(({ label, mark, type }) => ({ value: label, label: wordText(doc, label), mark, type }))

/** Changes a label of addresses (its mark, its type); it gets its thing when it has none yet. */
export function setPersonLabel(doc: Y.Doc, user: string, l: PersonLabel, change: (t: YThing) => void) {
  doc.transact(() => change(getThing(doc, l.id ?? createAddressLabel(doc, user, l.label))!))
}
/** That of live locations stays what it is: with another type somebody would live everywhere they were. */
export const setPersonLabelType = (doc: Y.Doc, user: string, l: PersonLabel, type: string) => l.type !== 'live' && setPersonLabel(doc, user, l, (t) => setVal(doc, user, t, 'addressType', type))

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

/** Take a label away, also from the addresses that have it (they stay). Not that of live locations: without it each would be a home. */
export function deletePersonLabel(doc: Y.Doc, user: string, l: PersonLabel) {
  if (l.type === 'live') return
  doc.transact(() => {
    for (const u of l.uses) setProp(doc, user, getThing(doc, u.thing)!, u.propId, 'label', '')
    if (l.id) softDeleteThing(doc, user, l.id)
  })
}

// ---------------------------------------------------------------- places

export type LngLat = [number, number]
export type PlaceInfo = { id: string; t: YThing; /** '' without one */ name: string; parts: AddressParts; /** the exact spot, if somebody set it */ geo?: LngLat; /** that spot is only a rough one */ rough?: boolean; /** it stands for this part of addresses: a street, a town … */ part?: AdrFacet }

/** "50.73743, 7.09820" (as Google Maps copies it) → [longitude, latitude] */
export function parseGeo(s: string): LngLat | undefined {
  const m = /^\s*(?:geo:)?\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(s)
  if (!m) return undefined
  const lat = Number(m[1]), lng = Number(m[2])
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lng, lat] : undefined
}
/** Five digits after the point: about a metre. */
export const formatGeo = ([lng, lat]: LngLat) => `${lat.toFixed(5)},${lng.toFixed(5)}`

export const placeInfo = (doc: Y.Doc, id: string, t = getThing(doc, id)!): PlaceInfo => {
  const adr = placeAddress(t)?.[1]
  const part = val(t, 'part')
  return { id, t, name: placeName(t), parts: partsOf(adr), geo: parseGeo(val(t, 'geo')) ?? (adr && spotOfAddress(doc, adr)), rough: propsOf(t, 'geo')[0]?.[1].get('rough') === '1', ...(isLevel(part) ? { part } : {}) }
}

export const PLACE_KEYS = ['adr', 'geo', 'part', 'name']

/** The address of a place: its only one, or the one it is at now if it was an organisation before. */
export function placeAddress(t: YThing | undefined): [string, YProp] | undefined {
  const all = propsOf(t, 'adr'), now = all.length > 1 ? orgAddress(t) : undefined
  return all.find(([, p]) => p === now) ?? all[0]
}
/** What it is called, '' without a name: `name` if it was something else before (changeKind.ts), else what its address says. */
export function placeName(t: YThing | undefined): string {
  const adr = placeAddress(t)?.[1]
  return val(t, 'name').trim() || (adr ? propValue(adr).trim() : '')
}
/** Gives it a name where it keeps it. `propId`: its address. */
export function setPlaceName(doc: Y.Doc, user: string, t: YThing, propId: string, name: string) {
  doc.transact(() => {
    const own = propsOf(t, 'name').find(([, p]) => propValue(p).trim())
    if (own) setProp(doc, user, t, own[0], 'value', name)
    if (!own || !name.trim()) setProp(doc, user, t, propId, 'value', name)
  })
}
/** Where an address was put exactly: at itself, or by the place it is linked to. Not asked of that place in turn, or two could ask each other. */
const spotOfAddress = (doc: Y.Doc, adr: YProp) => parseGeo(str(adr, 'geo')) ?? parseGeo(val(getThing(doc, str(adr, 'place')), 'geo'))

export const livePlaces = (doc: Y.Doc): PlaceInfo[] => memoDoc(doc, 'livePlaces', { keys: PLACE_KEYS }, () => liveThings(doc, KIND.place).map(([id, t]) => placeInfo(doc, id, t)))

/** An address in one line, '' without one. */
export const partsText = (parts: AddressParts) => (hasParts(parts) ? addressText('', parts) : '')
/** What a place is called: its name, else street and number, or the part of addresses it stands for. */
export const placeTitle = (p: Pick<PlaceInfo, 'name' | 'parts' | 'part'>) => p.name || (p.part && partTitle({ facet: p.part, parts: p.parts })) || linesToText(addressLines(p.parts).slice(0, 1)) || tr('common.place-no-name')

/** The key of the house, undefined for anything less exact. */
export const houseOf = (parts: AddressParts) => targetOf('streetAddress', parts)?.key

/** The places set in the same house, the oldest first (more than one only when two people set it at once). */
export function placesAt(doc: Y.Doc, parts: AddressParts): PlaceInfo[] {
  const key = houseOf(parts)
  if (!key) return []
  const byHouse = memoDoc(doc, 'placesByHouse', { keys: PLACE_KEYS }, () => {
    const out = new Map<string, PlaceInfo[]>()
    for (const p of livePlaces(doc)) {
      const house = houseOf(p.parts)
      if (house) push(out, house, p)
    }
    for (const list of out.values()) list.sort((a, b) => Number(a.t.get('createdAt') ?? 0) - Number(b.t.get('createdAt') ?? 0))
    return out
  })
  return byHouse.get(key) ?? []
}

/** One of the things an address is linked to, if it is of this kind now: a place can have become an organisation, and the other way round (changeKind.ts). */
function linkedAs(doc: Y.Doc, prop: YProp, kinds: readonly string[], keys: readonly string[]): string | undefined {
  return keys.map((k) => resolveWho(doc, str(prop, k))).find((id) => {
    const t = id ? getThing(doc, id) : undefined
    return !!t && !t.get('deletedAt') && kinds.includes(kindOf(t))
  })
}
/** The place somebody picked for an address. */
export function linkedPlace(doc: Y.Doc, prop: YProp): PlaceInfo | undefined {
  // an organisation that was a place still says where it is
  const id = linkedAs(doc, prop, [KIND.place], ['org', 'place']) ?? linkedAs(doc, prop, [KIND.org], ['place'])
  return id ? placeInfo(doc, id) : undefined
}

/** Where an address is: its parts (those of its place when it has none), and the exact spot somebody set there, or at the address itself (`own`). */
export function whereIs(doc: Y.Doc, prop: YProp): { parts: AddressParts; place?: PlaceInfo; geo?: LngLat; own?: boolean } {
  const mine = partsOf(prop), linked = linkedPlace(doc, prop)
  const parts = hasParts(mine) || !linked ? mine : linked.parts
  const place = linked ?? placesAt(doc, parts)[0]
  const here = parseGeo(str(prop, 'geo'))
  return here ? { parts, place, geo: here, own: true } : { parts, place, geo: place?.geo }
}

/**
 * Says where exactly an address is ('' takes it back). A house has one spot for everybody in it, and
 * so has a place somebody picked: it is kept there. Anything less exact keeps it at the address.
 */
export function setAddressSpot(doc: Y.Doc, user: string, t: YThing, propId: string, geo: string) {
  const prop = propsOf(t).find(([id]) => id === propId)?.[1]
  if (!prop) return
  const { parts, place } = whereIs(doc, prop)
  doc.transact(() => {
    if (place || houseOf(parts)) {
      if (str(prop, 'geo')) setProp(doc, user, t, propId, 'geo', '')
      if (place) setSpot(doc, user, place.t, geo)
      else if (geo) createPlace(doc, user, { parts: cutTo('streetAddress', parts), geo: parseGeo(geo) })
    } else setProp(doc, user, t, propId, 'geo', geo)
  })
}

/** What an address at this place says. Name and parts are copied, they stay when the place is changed. */
export const linkTo = (p: { id?: string; name?: string; parts: AddressParts }): Record<string, string> => ({ ...(p.parts as Record<string, string>), value: p.name ?? '', ...(p.id ? { place: p.id } : {}) })

/** Where an organisation is now: its newest address that has not ended, else its last one. */
export function orgAddress(t: YThing | undefined): YProp | undefined {
  const all = propsOf(t, 'adr').map(([, p]) => ({ p, k: periodSortKey(str(p, 'start'), str(p, 'end')) }))
  return all.sort((a, b) => comparePeriods(a.k, b.k))[0]?.p
}
/** What an address that means an organisation says: its name and where it is now. They stay when it moves. */
export function linkToOrg(doc: Y.Doc, id: string): Record<string, string> {
  const t = getThing(doc, id), adr = orgAddress(t)
  const place = adr && str(adr, 'place')
  return { ...((adr ? partsOf(adr) : {}) as Record<string, string>), value: displayName(t), ...(place ? { place } : {}), org: id }
}

/** The organisation an address means: the one it is linked to, else the one in the same house that is called like the address. */
export function orgOf(doc: Y.Doc, prop: YProp): string | undefined {
  const id = linkedAs(doc, prop, [KIND.org], ['org', 'place'])
  if (id) return id
  const name = norm(propValue(prop)), key = name && houseOf(whereIs(doc, prop).parts)
  if (!key) return undefined
  const byName = memoDoc(doc, 'orgsByHouseName', { keys: PLACE_KEYS }, () => {
    const out = new Map<string, string>()
    for (const [org, o] of liveThings(doc, KIND.org))
      for (const [, p] of propsOf(o, 'adr')) {
        const house = houseOf(whereIs(doc, p).parts)
        if (house) out.set(`${house}|${norm(displayName(o))}`, org)
      }
    return out
  })
  return byName.get(`${key}|${name}`)
}

export type AddressEntry = { id: string; t: YThing; propId: string; prop: YProp }
const spotKey = (id: string) => `place:${id}`

/** Every address of people, organisations and events by the place and the house it is at. */
const addressesByPlace = (doc: Y.Doc) =>
  memoDoc(doc, 'addressesByPlace', { keys: PLACE_KEYS }, () => {
    const out = new Map<string, AddressEntry[]>()
    for (const kind of [KIND.person, KIND.org, KIND.event])
      for (const [id, t] of liveThings(doc, kind))
        for (const [propId, prop] of fixedAddresses(t)) {
          const linked = linkedPlace(doc, prop), house = houseOf(whereIs(doc, prop).parts)
          if (linked) push(out, spotKey(linked.id), { id, t, propId, prop })
          if (house) push(out, house, { id, t, propId, prop })
        }
    return out
  })

/** Who and what is at a place: linked to it, or in the same house. */
export function addressesAt(doc: Y.Doc, p: { id?: string; parts: AddressParts }): AddressEntry[] {
  const all = addressesByPlace(doc), house = houseOf(p.parts)
  const found = [...((p.id && all.get(spotKey(p.id))) || []), ...((house && all.get(house)) || [])]
  return [...new Map(found.map((e) => [e.propId, e])).values()]
}

export type KnownPlace = { key: string; /** with an id: somebody set something about it */ place?: PlaceInfo; parts: AddressParts; name: string; here: AddressEntry[] }
/** Every place there is, once: those somebody set, also where nothing is, and every house somebody has the address of. */
export const allPlaces = (doc: Y.Doc) =>
  memoDoc(doc, 'allPlaces', { keys: PLACE_KEYS }, () => {
    const out: KnownPlace[] = [], houses = new Set<string>()
    for (const p of livePlaces(doc)) {
      const house = houseOf(p.parts)
      if (house) houses.add(house)
      out.push({ key: p.id, place: p, parts: p.parts, name: p.name, here: addressesAt(doc, p) })
    }
    for (const [key, here] of addressesByPlace(doc)) {
      const parts = whereIs(doc, here[0].prop).parts
      if (houseOf(parts) !== key || houses.has(key)) continue
      out.push({ key, parts, name: '', here: addressesAt(doc, { parts }) })
    }
    return out
  })

/** Addresses of people and events that mean an organisation, by organisation. */
export const addressesByOrg = (doc: Y.Doc) =>
  memoDoc(doc, 'addressesByOrg', { keys: PLACE_KEYS }, () => {
    const out = new Map<string, AddressEntry[]>()
    for (const kind of [KIND.person, KIND.event])
      for (const [id, t] of liveThings(doc, kind))
        for (const [propId, prop] of fixedAddresses(t)) {
          const org = orgOf(doc, prop)
          if (org) push(out, org, { id, t, propId, prop })
        }
    return out
  })

export type NewPlace = { name?: string; parts?: AddressParts; geo?: LngLat; rough?: boolean }

export function createPlace(doc: Y.Doc, user: string, p: NewPlace) {
  const name = p.name?.trim() ?? ''
  return createThing(doc, user, KIND.place, [
    ...(name || (p.parts && hasParts(p.parts)) ? [{ key: 'adr', value: name, extra: { ...p.parts } as Record<string, string> }] : []),
    ...(p.geo ? [{ key: 'geo', value: formatGeo(p.geo), extra: (p.rough ? { rough: '1' } : {}) as Record<string, string> }] : []),
  ])
}

/** Somebody (or OpenStreetMap) knows the spot now, so it is no longer a rough one. '' takes it away. */
export function setSpot(doc: Y.Doc, user: string, t: YThing, geo: string) {
  doc.transact(() => {
    setVal(doc, user, t, 'geo', geo)
    const prop = propsOf(t, 'geo')[0]
    if (prop?.[1].get('rough')) setProp(doc, user, t, prop[0], 'rough', '')
  })
}

/** What an address at this spot says besides its label: the parts, and the place, made now when only that can hold the spot. */
export function addressAtSpot(doc: Y.Doc, user: string, { parts = {}, geo, rough }: NewPlace): Record<string, string> {
  const own = parts as Record<string, string>
  const there = placesAt(doc, parts)[0]
  if (there && geo && !rough && (!there.geo || there.rough)) setSpot(doc, user, there.t, formatGeo(geo))
  const place = there?.id ?? (geo ? createPlace(doc, user, { parts, geo, rough }) : '')
  return { ...own, ...(place ? { place } : {}) }
}

/**
 * A place with a rough spot was found: the exact spot, and the address if it had none. The
 * organisations there get the address too. A house that is a place already takes them in.
 */
export function settlePlace(doc: Y.Doc, user: string, id: string, { geo, parts = {} }: NewPlace) {
  const t = getThing(doc, id)
  if (!t || !geo) return
  const linked = addressesAt(doc, { id, parts: {} })
  const there = placesAt(doc, parts).find((p) => p.id !== id)
  doc.transact(() => {
    if (there) {
      if (!there.geo || there.rough) setSpot(doc, user, there.t, formatGeo(geo))
      for (const e of linked) setProp(doc, user, e.t, e.propId, 'place', there.id)
      softDeleteThing(doc, user, id)
    } else {
      setSpot(doc, user, t, formatGeo(geo))
      if (hasParts(parts) && !hasParts(placeInfo(doc, id, t).parts)) {
        const adr = propsOf(t, 'adr')[0]
        if (!adr) addProp(doc, user, t, 'adr', { extra: { ...parts } as Record<string, string> })
        else for (const [k, v] of Object.entries(parts)) if (v) setProp(doc, user, t, adr[0], k, v)
      }
    }
    // people only keep the link (see isPlaceLink)
    for (const e of linked) if (kindOf(e.t) === KIND.org && !hasParts(partsOf(e.prop))) for (const [k, v] of Object.entries(parts)) if (v) setProp(doc, user, e.t, e.propId, k, v)
  })
}

// ---------------------------------------------------------------- somebody's own list

/** What a place can be to somebody who does not live or work there: they were there, would like to go. */
export const passingLabels = (doc: Y.Doc) => personLabels(doc).filter((l) => l.label && isPassing(l.type) && l.type !== 'live')

/** Puts a place or an organisation (linkTo, linkToOrg) among somebody's addresses, with a label. */
export function addAddress(doc: Y.Doc, user: string, who: string, { value, ...extra }: Record<string, string>, label?: string) {
  const t = getThing(doc, who)
  if (t) return addProp(doc, user, t, 'adr', { value, label, extra })
}
