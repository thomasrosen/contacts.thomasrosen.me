import type * as Y from 'yjs'
import { hasParts } from './address'
import { addProp, getThing, isPassing, liveThings, propsOf, propValue, resolveWho, val } from './ops'
import { coordinates, googleCid, mapLinkIn, readLink, type LinkedPlace, type LngLat } from './placeLinks'
import { addPlaceCategory, createPlace, createPlaceCategory, formatGeo, parseGeo, labelKey, personLabels, placeCategories, placeInfo, setSpot, type PersonLabel, type PlaceCategory } from './places'
import { KIND } from './schema'
import { fold } from './text'
import { unzipText } from './unzip'

/*
 * Saved places from Google Maps: Google Takeout ("Gespeichert") gives one CSV per list, named like
 * it, with Title, Note, URL, Tags, Comment. No address, and a position only for own pins; the link
 * says roughly where a place is (placeLinks.ts), the rest is looked up afterwards (placeQueue.ts).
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
    const key = cid ? `cid:${cid}` : geo ? `geo:${formatGeo(geo)}` : link.href
    const note = [urlAt > 1 ? r[1] : '', commentAt >= 0 ? r[commentAt] : ''].map((x) => (x ?? '').trim()).filter(Boolean).join('\n')
    rows.set(key, { key, name: NO_NAME.test(title) ? '' : title, note, url: cid ? url : undefined, geo: geo ?? coordinates(title), near })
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
export function categoryFor(doc: Y.Doc, list: string): PlaceCategory | undefined {
  const w = words(list)
  return placeCategories(doc, 'place')
    .filter((c) => words(c.label) && (w === words(c.label) || w.startsWith(`${words(c.label)} `)))
    .sort((a, b) => b.label.length - a.label.length)[0]
}
/** What places can be to whoever imports them: they were there, or would like to go. */
export const passingLabels = (doc: Y.Doc) => personLabels(doc).filter((l) => isPassing(l.type))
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
/** Places that are there already, by the key of a row. */
export function knownPlaces(doc: Y.Doc): Map<string, string> {
  const out = new Map<string, string>()
  for (const [id, t] of liveThings(doc, KIND.place)) {
    const geo = parseGeo(val(t, 'geo'))
    if (geo) out.set(`geo:${formatGeo(geo)}`, id)
    for (const [, p] of propsOf(t, 'url')) {
      out.set(linkKey(propValue(p)), id)
    }
  }
  return out
}

/** The place of a pasted link: the one that is there already (now with what the link knows better) or a new one. */
export function addShared(doc: Y.Doc, user: string, p: LinkedPlace, categories: string[] = []): { id: string; known: boolean } {
  const known = knownPlaces(doc)
  const id = (p.url && known.get(linkKey(p.url))) || (!p.name && p.geo && known.get(`geo:${formatGeo(p.geo)}`)) || ''
  const t = getThing(doc, id)
  if (!t) return { id: createPlace(doc, user, { ...p, geo: p.geo ?? p.near, rough: !p.geo, categories }), known: false }
  const info = placeInfo(doc, id, t)
  doc.transact(() => {
    if (p.geo && (info.rough || (!info.geo && !hasParts(info.parts)))) setSpot(doc, user, t, formatGeo(p.geo))
    if (p.parts && !propsOf(t, 'adr').length) addProp(doc, user, t, 'adr', { extra: { ...p.parts } as Record<string, string> })
  })
  return { id, known: true }
}

/** skip: leave the list out; none: its places without a category; new: a category called like the list; person: among the addresses of whoever imports, with that label. */
export type ListTarget = { to: 'skip' | 'none' | 'new' } | { to: 'category'; id: string } | { to: 'person'; label: string }
export type ToFind = { id: string; name: string; near?: LngLat }

/** Places written at once. The server keeps every update in one row of at most 2 MB; a place takes about 1.5 KB. */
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
    const category = target.to === 'category' ? target.id : target.to === 'new' ? createPlaceCategory(doc, user, 'place', list.name) : ''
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
  const mine = new Set(propsOf(me, 'adr').map(([, p]) => `${p.get('place')}|${labelKey(String(p.get('label') ?? ''))}`))
  /** Links the place to whoever imports; how many links are new. */
  const link = (id: string, labels: Set<string>) => {
    const more = me ? [...labels].filter((l) => !mine.has(`${id}|${labelKey(l)}`)) : []
    if (!me || !more.length) return 0
    // only the link, without a copy of the address (see isPlaceLink)
    for (const label of more) addProp(doc, user, me, 'adr', { value: val(getThing(doc, id)!, 'name').trim(), label, extra: { place: id } })
    return more.length
  }
  const write = ({ row, notes, categories, labels }: Import) => {
    const note = [...notes].join('\n'), t = getThing(doc, known.get(row.key) ?? '')
    if (t) {
      const has = propsOf(t, 'placeCategory').map(([, p]) => propValue(p))
      const more = [...categories].filter((c) => !has.includes(c))
      for (const c of more) addPlaceCategory(doc, user, t, c)
      const addNote = !!note && !propsOf(t, 'note').length
      if (addNote) addProp(doc, user, t, 'note', { value: note, text: true })
      if (link(known.get(row.key)!, labels) || more.length || addNote) updated++
      return
    }
    const id = createPlace(doc, user, { name: row.name, geo: row.geo ?? row.near, rough: !row.geo, categories: [...categories], url: row.url, note })
    link(id, labels)
    created++
    if (!row.geo && row.name && row.near) queue.push({ id, name: row.name, near: row.near })
  }
  const places = [...all.values()]
  for (let i = 0; i < places.length && complete; i += BATCH) {
    doc.transact(() => places.slice(i, i + BATCH).forEach(write))
    complete = await sent()
  }
  return { created, updated, queue, complete }
}
