import { tr } from '../i18n'
import type * as Y from 'yjs'
import { hasParts } from './address'
import { addProp, createThing, displayName, getThing, kindOf, liveThings, propsOf, propValue, resolveWho } from './ops'
import { coordinates, googleCid, mapLinkIn, readLink, type LinkedPlace, type LngLat } from './placeLinks'
import { addOrgCategory, addressAtSpot, createOrgCategory, createPlace, formatGeo, labelKey, linkedPlace, livePlaces, orgAddress, orgCategories, passingLabels, placesAt, settlePlace, type NewPlace, type OrgCategory, type PersonLabel } from './places'
import { KIND } from './schema'
import { fold } from './text'
import { unzipText } from './unzip'

/*
 * Saved places from Google Maps: Google Takeout ("Gespeichert") gives one CSV per list, named like
 * it, with Title, Note, URL, Tags, Comment. No address, and a position only for own pins; the link
 * says roughly where a place is (placeLinks.ts), the rest is looked up afterwards (placeQueue.ts).
 *
 * What has a name there is an organisation here, with the link and an address at a place that holds
 * the spot. A pin without a name is only a place.
 */

export type ListRow = { key: string; name: string; note: string; url?: string; geo?: LngLat; near?: LngLat }
export type SavedList = { name: string; rows: ListRow[] }

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]]
  let cell = '', quoted = false
  const s = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (s[i + 1] === '"') cell += s[++i]
      else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',' || c === '\n') {
      rows[rows.length - 1].push(cell)
      cell = ''
      if (c === '\n') rows.push([])
    } else if (c !== '\r') cell += c
  }
  rows[rows.length - 1].push(cell)
  return rows
}

/** What Google calls a pin without a name, or its coordinates ("50°44'14.7\"N 7°05'53.5\"E"). */
const NO_NAME = /^(dropped pin|abgelegte[rs]? (pin|markierung)|markierte (position|stelle)|gesetzte markierung|\d+°.*|-?\d+\.\d+\s*,\s*-?\d+\.\d+)$/i

/** The same spot, and for something with a name also that. */
const spotKey = (geo: LngLat, name: string) => `geo:${formatGeo(geo)}${name && `|${fold(name)}`}`

export function readList(file: string, csv: string): SavedList | null {
  const table = parseCsv(csv)
  // the list's description may stand above the header
  const head = table.findIndex((r) => r.some((c) => c.trim().toUpperCase() === 'URL'))
  if (head < 0) return null
  const columns = table[head].map((c) => c.trim().toLowerCase())
  const urlAt = columns.indexOf('url')
  const commentAt = columns.findIndex((c) => c === 'comment' || c === 'kommentar')
  const rows = new Map<string, ListRow>()
  for (const r of table.slice(head + 1)) {
    const link = mapLinkIn(r[urlAt] ?? '')
    if (!link) continue
    // title and note come first in every language
    const title = (r[0] ?? '').trim()
    const { geo, near, url } = readLink(link)
    const cid = googleCid(link.href)
    const at = geo ?? coordinates(title)
    const spot = at ?? near
    const name = title && !(spot && NO_NAME.test(title)) ? title : spot ? '' : tr('common.no-name')
    const key = name && cid ? `cid:${cid}` : spot && (at || !name) ? spotKey(spot, name) : link.href
    const note = [urlAt > 1 ? r[1] : '', commentAt >= 0 ? r[commentAt] : ''].map((x) => (x ?? '').trim()).filter(Boolean).join('\n')
    rows.set(key, { key, name, note, url: cid ? url : at ? undefined : link.href, geo: at, near })
  }
  const name = file.split('/').pop()!.replace(/\.csv$/i, '').replace(/\s*\(\d+\)$/, '').replace(/\s+_\s+/g, ' / ').trim()
  return rows.size ? { name, rows: [...rows.values()] } : null
}

export async function readSavedPlaces(files: File[]): Promise<SavedList[]> {
  const csvs = (await Promise.all(files.map(async (f) => (/\.zip$/i.test(f.name) || f.type.includes('zip') ? unzipText(f, '.csv') : [{ name: f.name, text: await f.text() }])))).flat()
  return csvs.flatMap((f) => readList(f.name, f.text) ?? []).sort((a, b) => b.rows.length - a.rows.length)
}

const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ')
/** The category called like the list: "Restaurant + TakeAway (Pizza, …)" is "Restaurant + TakeAway". */
export function categoryFor(doc: Y.Doc, list: string): OrgCategory | undefined {
  const w = words(list)
  return orgCategories(doc)
    .filter((c) => words(c.label) && (w === words(c.label) || w.startsWith(`${words(c.label)} `)))
    .sort((a, b) => b.label.length - a.label.length)[0]
}
/** "Went" and "Want to go" say what a place is to somebody, not what it is. */
export function labelFor(doc: Y.Doc, list: string): PersonLabel | undefined {
  const all = passingLabels(doc), w = words(list)
  const type = /^(went|been|visited|besucht)$/.test(w) ? 'visit' : /^(want to go|mochte ich hin|merkliste)$/.test(w) ? 'wish' : ''
  return all.find((l) => words(l.label) === w) ?? all.find((l) => l.type === type)
}

const linkKey = (url: string) => {
  const cid = googleCid(url)
  return cid ? `cid:${cid}` : url
}
/** What is there already, organisations and places, by the key of a row. */
export function knownPlaces(doc: Y.Doc): Map<string, string> {
  const out = new Map<string, string>()
  for (const p of livePlaces(doc)) if (p.geo) out.set(spotKey(p.geo, ''), p.id)
  for (const [id, t] of liveThings(doc, KIND.org)) {
    for (const [, p] of propsOf(t, 'url')) out.set(linkKey(propValue(p)), id)
    for (const [, p] of propsOf(t, 'adr')) {
      const geo = linkedPlace(doc, p)?.geo
      if (geo) out.set(spotKey(geo, displayName(t)), id)
    }
  }
  return out
}

export const mapLabel = (url: string) => (/^https:\/\/maps\.apple\./.test(url) ? tr('common.apple-maps') : 'Google Maps')
/** Something with a name at a spot: an organisation, its address, and the place there. */
function createOrgAt(doc: Y.Doc, user: string, p: NewPlace & { categories?: Iterable<string>; url?: string; note?: string }) {
  const adr = addressAtSpot(doc, user, p)
  return createThing(doc, user, KIND.org, [
    { key: 'name', value: p.name!.trim() },
    ...[...(p.categories ?? [])].map((value) => ({ key: 'orgCategory', value })),
    ...(Object.keys(adr).length ? [{ key: 'adr', extra: adr }] : []),
    ...(p.url ? [{ key: 'url', value: p.url, label: mapLabel(p.url) }] : []),
    ...(p.note ? [{ key: 'note', value: p.note, text: true }] : []),
  ])
}
const placeOfOrg = (doc: Y.Doc, id: string) => {
  const adr = orgAddress(getThing(doc, id))
  return adr && linkedPlace(doc, adr)
}

/** What a pasted link means: the organisation or the place that is there already (now with what the link knows better) or a new one. '' for a house nobody has to set anything about. */
export function addShared(doc: Y.Doc, user: string, p: LinkedPlace): string {
  const known = knownPlaces(doc)
  const at: NewPlace = { parts: p.parts, geo: p.geo ?? p.near, rough: !p.geo }
  if (!p.name) {
    const id = (p.geo && known.get(spotKey(p.geo, ''))) || placesAt(doc, p.parts ?? {})[0]?.id
    return id ?? (p.geo || !p.parts || !hasParts(p.parts) ? createPlace(doc, user, at) : '')
  }
  const id = (p.url && known.get(linkKey(p.url))) || (p.geo && known.get(spotKey(p.geo, p.name)))
  if (!id) return createOrgAt(doc, user, { ...at, name: p.name, url: p.url })
  const place = placeOfOrg(doc, id)
  if (p.geo && place?.rough) settlePlace(doc, user, place.id, p)
  return id
}

/** skip: leave the list out; none: without a category; new: a category called like the list; person: among the addresses of whoever imports, with that label. */
export type ListTarget = { to: 'skip' | 'none' | 'new' } | { to: 'category'; id: string } | { to: 'person'; label: string }
export type ToFind = { id: string; name: string; near?: LngLat }

/** Entries written at once. The server keeps every update in one row of at most 2 MB; one takes about 2 KB. */
const BATCH = 200

/** `sent`: waits until the last batch is on its way to the server; false stops the import there (doing it again adds the rest). */
export async function importPlaces(doc: Y.Doc, user: string, lists: { list: SavedList; target: ListTarget }[], notes: boolean, sent: () => Promise<boolean>) {
  const queue: ToFind[] = []
  let created = 0, updated = 0, complete = true
  // a place in several lists is one place with several categories
  type Import = { row: ListRow; notes: Set<string>; categories: Set<string>; labels: Set<string> }
  const all = new Map<string, Import>()
  for (const { list, target } of lists) {
    if (target.to === 'skip') continue
    const category = target.to === 'category' ? target.id : target.to === 'new' ? createOrgCategory(doc, user, list.name) : ''
    for (const row of list.rows) {
      let p = all.get(row.key)
      if (!p) all.set(row.key, (p = { row, notes: new Set(), categories: new Set(), labels: new Set() }))
      if (category) p.categories.add(category)
      if (target.to === 'person') p.labels.add(target.label)
      if (notes && row.note) p.notes.add(row.note)
    }
  }
  const known = knownPlaces(doc)
  const me = getThing(doc, resolveWho(doc, user))
  const mine = new Set(propsOf(me, 'adr').map(([, p]) => `${p.get('org') || p.get('place')}|${labelKey(String(p.get('label') ?? ''))}`))
  /** Puts it among the addresses of whoever imports; how many are new. */
  const link = (id: string, labels: Set<string>) => {
    const more = me ? [...labels].filter((l) => !mine.has(`${id}|${labelKey(l)}`)) : []
    if (!me || !more.length) return 0
    // only the link, without a copy of the address (see isPlaceLink)
    const org = kindOf(getThing(doc, id)) === KIND.org, place = org ? orgAddress(getThing(doc, id))?.get('place') : id
    const extra = { ...(place ? { place: String(place) } : {}), ...(org ? { org: id } : {}) } as Record<string, string>
    for (const label of more) addProp(doc, user, me, 'adr', { value: org ? displayName(getThing(doc, id)) : '', label, extra })
    return more.length
  }
  const write = ({ row, notes, categories, labels }: Import) => {
    const note = [...notes].join('\n'), there = known.get(row.key), t = getThing(doc, there ?? '')
    if (t) {
      const has = propsOf(t, 'orgCategory').map(([, p]) => propValue(p))
      const more = kindOf(t) === KIND.org ? [...categories].filter((c) => !has.includes(c)) : []
      for (const c of more) addOrgCategory(doc, user, t, c)
      const addNote = !!note && !propsOf(t, 'note').length
      if (addNote) addProp(doc, user, t, 'note', { value: note, text: true })
      if (link(there!, labels) || more.length || addNote) updated++
      return
    }
    created++
    const at = { geo: row.geo ?? row.near, rough: !row.geo }
    if (!row.name) {
      // a place has no categories: a pin from "Parks" is called like that
      const name = orgCategories(doc).find((c) => categories.has(c.id))?.label
      const id = createPlace(doc, user, { ...at, name })
      if (note) addProp(doc, user, getThing(doc, id)!, 'note', { value: note, text: true })
      return void link(id, labels)
    }
    const id = createOrgAt(doc, user, { ...at, name: row.name, categories, url: row.url, note })
    link(id, labels)
    const place = orgAddress(getThing(doc, id))?.get('place')
    if (place && !row.geo) queue.push({ id: String(place), name: row.name, near: row.near })
  }
  const places = [...all.values()]
  for (let i = 0; i < places.length && complete; i += BATCH) {
    doc.transact(() => places.slice(i, i + BATCH).forEach(write))
    complete = await sent()
  }
  return { created, updated, queue, complete }
}
