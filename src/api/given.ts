import { ADR_PART_KEYS, countryCodeOf, hasParts, type AddressParts } from '../model/address'
import { factPlace } from '../model/factPlaces'
import { mediaPage } from '../model/facts'
import { fieldsFor } from '../model/fields'
import { canonicalTag, LEVELS } from '../model/languages'
import { legalFormByCode } from '../model/legalForms'
import { addProp, getThing, isDeleted, kindOf, propsOf, rememberLabel, storedLabels } from '../model/ops'
import { addOrgCategory, categoriesOf, labelKey, linkTo, linkToOrg, orgCategories, parseGeo, personLabels, placeInfo, setAddressSpot } from '../model/places'
import { KIND, type YProp, type YThing } from '../model/schema'
import { addSource, pageUrl, type NewSource } from '../model/sources'
import { nameOfWord } from '../model/words'
import { bad, media, need, thing, type Context } from './run'
import { approx, date, id, list, maybe, object, oneOf, text, whole, type Of } from './schema'

/* What several actions take, and how it gets into the address book. */

export const address = object(
  {
    street: maybe(text('Street without the number.')),
    houseNumber: maybe(text('House number.')),
    extended: maybe(text('Flat, floor, building.')),
    neighbourhood: maybe(text('Neighbourhood.')),
    sublocality: maybe(text('Part of the city.')),
    cityDistrict: maybe(text('District of the city.')),
    postalCode: maybe(text('Postcode.')),
    locality: maybe(text('City, town or village.')),
    county: maybe(text('County.')),
    region: maybe(text('State or region.')),
    country: maybe(text('Country, best as a two-letter code such as "DE".')),
  },
  'An address in parts. Only fill in what is known.',
)
export function addressParts(a: Of<typeof address>): AddressParts {
  const out: AddressParts = {}
  for (const k of ADR_PART_KEYS) if (a[k]?.trim()) out[k] = k === 'country' ? countryCodeOf(a[k]!) || a[k]!.trim() : a[k]!.trim()
  return out
}

export const source = object(
  {
    media: maybe(id('Id of the document, photo or recording in the library that says it.')),
    fact: maybe(id('Id of the fact that says it.')),
    person: maybe(id('Id of the person who said it. With "text": when or how ("on the phone, 4 October 2026"); with "words": what they said, word for word.')),
    url: maybe(text('Web page that says it, the full address of exactly that page: whenever you looked it up on the web.', { maxLength: 2000 })),
    words: maybe(text('The exact words that say it there.')),
    page: maybe(whole('Page of the document, from 1.', 1, 100_000)),
    second: maybe(whole('Second in the recording.', 0, 1_000_000)),
    text: maybe(text('In own words where it is from, if it is no document, fact, person or web page ("old address label"). With "url": the title of the page and when you looked at it.')),
  },
  'Where a piece of information is from.',
)
export const sources = maybe(list(source, 'Where this is from. Always give it: the document of the library you read it in or the protocol of what you were told (media), the web page you looked it up on (url), the fact (fact), or the person who said it (person). Several if there are several.', 20))
/** A source as it is kept, after checking that what it names is there and may be read. */
export async function checkedSource(c: Context, s: Of<typeof source>): Promise<NewSource> {
  const url = s.url && pageUrl(s.url)
  if (s.url && !url) throw bad(`"${s.url}" is not the address of a web page`)
  if (s.media) await media(c, s.media, 'read')
  if (s.fact) thing(c, s.fact, 'read', [KIND.fact])
  if (s.person) thing(c, s.person, 'read', [KIND.person])
  const at = { ...(s.page ? { page: s.page } : {}), ...(s.second !== undefined ? { start: s.second } : {}) }
  return { ...(s.media ? { media: s.media } : {}), ...(s.fact ? { fact: s.fact } : {}), ...(s.person ? { person: s.person } : {}), ...(url ? { url } : {}), ...(s.words ? { words: s.words } : {}), ...(s.text ? { text: s.text } : {}), ...(Object.keys(at).length ? { at } : {}) }
}
export const checkSaysWhere = (s: NewSource) => {
  if (!s.media && !s.fact && !s.person && !s.url && !s.text?.trim()) throw bad('A source needs "media", "fact", "person", "url" or "text"')
}
export async function addSources(c: Context, y: YThing | YProp, all: Of<typeof source>[] | undefined) {
  const out: string[] = []
  for (const s of all ?? []) {
    checkSaysWhere(s)
    out.push(addSource(c.doc, c.user, y, await checkedSource(c, s)))
  }
  return out
}

const LEVEL_KEYS = LEVELS.map((l) => l.key)
const about = {
  value: maybe(text('The value. date: ISO like "1990-10-04", or cut off, "1990-10", "1990", without a year "--10-04". lang: the language as code ("de") or name. social: username or link. legalForm: code. note: text. adr: a name for the place, usually empty.', { maxLength: 100_000 })),
  label: maybe(text('What kind it is: "Mobil", "Arbeit", "Geburtstag", "Todestag", "Lived", "Instagram" … Take one from get_options where one fits.', { maxLength: 200 })),
  comment: maybe(text('A remark about this value.')),
  from: maybe(date('Since when it holds (addresses, phone numbers, emails, websites, online profiles, languages, categories).')),
  fromApprox: maybe(approx('For "from".')),
  to: maybe(date('Until when it held. A phone number, email, website or profile that has ended is out of date: shown folded up, and no longer a number on the iPhone.')),
  toApprox: maybe(approx('For "to".')),
  approx: maybe(approx('For the value of a date.')),
  address: maybe(address),
  place: maybe(id('adr: id of a place of the address book that this is.')),
  org: maybe(id('adr: id of an organisation that is there.')),
  geo: maybe(text('adr: where exactly it is, as "latitude,longitude" like "52.51628,13.37771", if somebody knows it. Never guess one. Empty takes it back.', { maxLength: 60 })),
  level: maybe(oneOf(LEVEL_KEYS, 'lang: how well.')),
}
export const FIELD_KEYS = ['givenName', 'familyName', 'additionalName', 'nickname', 'prefix', 'suffix', 'name', 'orgKind', 'legalForm', 'nonprofit', 'taxNo', 'category', 'social', 'tel', 'email', 'url', 'adr', 'date', 'lang', 'note'] as const
export const newField = object({
  key: oneOf(FIELD_KEYS, 'Which field. date with a label for birthday ("Geburtstag"), day of death ("Todestag") and all others. Organisations: name, orgKind ("department" if it is part of another one), legalForm, nonprofit ("1"), taxNo (tax or VAT number), category (a label of a person or organisation: its id from get_options as value).'),
  ...about,
  sources,
})
export const fieldChange = object(about, 'Only what changes.')
/** The keys only one of can be there. */
export const SINGLE = ['givenName', 'familyName', 'additionalName', 'prefix', 'suffix', 'name', 'orgKind', 'legalForm', 'nonprofit']

const DATE = /^(\d{4}(-(\d{2}|XX)(-\d{2})?)?|--\d{2}(-\d{2})?|---\d{2})$/
/** A value as it is kept; says what is wrong with it. */
export function checkedValue(c: Context, kind: string, key: string, v: string): string {
  const s = key === 'note' ? v : v.trim()
  if (key === 'date' && !DATE.test(s)) throw bad(`"${s}" is not a date like "1990-10-04", "1990-10", "1990" or "--10-04"`)
  if (key === 'email' && !/^\S+@\S+$/.test(s)) throw bad(`"${s}" is not an email address`)
  if (key === 'url' && /^\s*(javascript|data|vbscript):/i.test(s)) throw bad('That is not a web address')
  if (key === 'legalForm' && !legalFormByCode(s)) throw bad(`"${s}" is not the code of a legal form`)
  if (key === 'nonprofit' && !['1', '0'].includes(s)) throw bad('nonprofit is "1" or "0"')
  if (key === 'orgKind' && s !== 'department') throw bad('orgKind is "department" or nothing')
  if (key === 'category') return thing(c, s, 'read', [KIND.orgCategory]) && s
  if (key === 'lang') {
    const tag = canonicalTag(s)
    if (!tag) throw bad(`"${s}" is not a known language. Use a code such as "de"`)
    return tag
  }
  if (!s.trim() && !(key === 'adr' && kind)) throw bad(`The value of ${key} is empty`)
  return s
}
/** What stands next to the value, as the app keeps it. */
export function extras(c: Context, key: string, f: Of<typeof fieldChange>): Record<string, string> {
  const out: Record<string, string> = {}
  const only = (keys: string[], ...given: [string, string | undefined][]) => {
    for (const [k, v] of given) {
      if (v === undefined) continue
      if (!keys.includes(key)) throw bad(`"${k}" does not go with ${key}`)
      out[k] = v
    }
  }
  only(['adr', 'tel', 'email', 'url', 'social', 'lang', 'category'], ['start', f.from], ['startApprox', f.fromApprox], ['end', f.to], ['endApprox', f.toApprox])
  only(['date'], ['approx', f.approx])
  only(['lang'], ['level', f.level])
  if ((f.address || f.place || f.org || f.geo !== undefined) && key !== 'adr') throw bad(`An address does not go with ${key}`)
  if (f.place) {
    const { value: _, ...place } = linkTo(placeInfo(c.doc, f.place, thing(c, f.place, 'read', [KIND.place])))
    Object.assign(out, place)
  }
  if (f.org) {
    thing(c, f.org, 'read', [KIND.org])
    const { value: _, ...org } = linkToOrg(c.doc, f.org)
    Object.assign(out, org, { org: f.org })
  }
  if (f.address) Object.assign(out, addressParts(f.address))
  return out
}
/**
 * What an address is to a person is a category. One that is only typed would be a new one nobody was asked about,
 * so it has to be there. Checked for all fields before the first is written.
 */
export function checkAddressLabels(c: Context, kind: string, fields: { key?: string; label?: string }[]) {
  if (kind !== KIND.person) return
  for (const { key, label } of fields) {
    const name = key === 'adr' && label ? nameOfWord(c.doc, label.trim()) : ''
    if (name && !fieldsFor(kind).adr.labels?.includes(name) && !personLabels(c.doc).some((l) => l.key === labelKey(name))) throw bad(`There is no address label "${name}". Nothing was done. Take one of "addressLabels" in get_options, or leave it out and say in "comment" what it is. A new one needs the person's yes: create_list_entry, list "address-label".`)
  }
}
/** A label as it is kept; a new one is offered to everybody from now on. */
export function keptLabel(c: Context, kind: string, key: string, label: string): string {
  const name = nameOfWord(c.doc, label.trim())
  const def = fieldsFor(kind)[key]
  if (def?.labels && !def.ownLabelsOnly && key !== 'social' && name && !def.labels.includes(name) && !storedLabels(c.doc, key).includes(name)) rememberLabel(c.doc, key, name)
  return name
}

export async function addField(c: Context, t: YThing, f: Of<typeof newField>): Promise<string> {
  const kind = kindOf(t), key = f.key === 'category' ? 'orgCategory' : f.key
  const use = kind === KIND.org ? 'org' : 'person'
  if (f.key === 'category' && f.value && !orgCategories(c.doc).some((l) => l.id === f.value && l.uses.includes(use))) throw bad(`No label "${f.value}" for a ${kind === KIND.org ? 'organisation' : 'person'}. get_options lists them.`)
  if (f.key !== 'category' && !(f.key in fieldsFor(kind))) throw bad(`A ${kind === KIND.org ? 'organisation' : 'person'} has no field "${f.key}"`)
  const there = SINGLE.includes(key) && propsOf(t, key).find(([, p]) => String(p.get('value') ?? '').trim())
  if (there) throw bad(`${key} is there already. Change it with change_field, field "${there[0]}"`)
  const extra = extras(c, f.key, f)
  if (f.key === 'adr' && !f.value?.trim() && !hasParts(extra) && !extra.place && !extra.org) throw bad('An address needs parts, a place or a name')
  const value = f.value === undefined && f.key === 'adr' ? '' : checkedValue(c, kind, f.key, f.value ?? '')
  const x = addProp(c.doc, c.user, t, key, { value, label: f.label && keptLabel(c, kind, key, f.label), comment: f.comment, text: key === 'note', extra })
  setGeo(c, t, x, f.geo)
  await addSources(c, propsOf(t).find(([p]) => p === x)![1], f.sources)
  return x
}
/** Says where exactly an address is. The spot of a house belongs to its place, so this needs the right to change places. */
export function setGeo(c: Context, t: YThing, field: string, geo: string | undefined) {
  if (geo === undefined) return
  need(c, 'places.write')
  setAddressSpot(c.doc, c.user, t, field, geo.trim() && spot(geo.trim()))
}
/** Gives a place labels: only those that are for places, each once. */
export function addPlaceLabels(c: Context, t: YThing, ids: string[] | undefined) {
  const all = orgCategories(c.doc)
  for (const x of new Set(ids ?? [])) {
    if (!all.some((l) => l.id === x && l.uses.includes('place'))) throw bad(`No label "${x}" for a place. get_options lists them (usedFor "place").`)
    if (!categoriesOf(c.doc, t).some((l) => l.id === x && !l.past)) addOrgCategory(c.doc, c.user, t, x)
  }
}

/** Whom or what a fact may name: anything readable, also photos and files. */
export async function pageOf(c: Context, x: string): Promise<string> {
  const t = getThing(c.doc, x)
  if (t && !isDeleted(t)) {
    thing(c, x, 'read')
    return x
  }
  // a town, street or country that stands in an address
  if (factPlace(c.doc, x)) return x
  return mediaPage((await media(c, x.replace(/^media:/, ''), 'read')).id)
}
export function spot(s: string): string {
  if (!parseGeo(s)) throw bad(`"${s}" is not a position like "52.51628,13.37771" (latitude, longitude)`)
  return s
}
export const geo = text('Exact position as "latitude,longitude", like "52.51628,13.37771".', { maxLength: 60 })
