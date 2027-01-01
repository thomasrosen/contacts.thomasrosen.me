import type * as Y from 'yjs'
import { addressFormat, countryCodeOf, countryName, hasParts, partsOf, splitStreet, ADR_PART_KEYS, AREA_KEYS, type AddressParts } from './address'
import { addedNote, joinNote, OLD_KEYS, ownNote, withoutAdded, type OldKey } from './cardNote'
import { homeAndWork } from './life'
import { SOCIAL_SERVICES } from './fields'
import {
  profileOfProp,
  addPhoto,
  addProp,
  categoryOf,
  linkApprox,
  linkLabel,
  createThing,
  currentPhoto,
  displayName,
  kindOf,
  isPlaceLink,
  isLive,
  fixedAddresses,
  linksOf,
  propEnded,
  propsOf,
  propValue,
  removeProp,
  selectPhoto,
  setProp,
  setVal,
  sortByPeriod,
  val,
  dateVal,
} from './ops'
import { formatPeriod } from './period'
import { getRoots, KIND, type YProp, type YThing } from './schema'

/*
 * Contacts for the iPhone (CardDAV, see src/server/carddav.ts).
 *
 * A person or organisation becomes a vCard 3.0 the way Apple writes them (the Contacts app on the
 * iPhone garbles non-ASCII text in vCard 4.0): custom labels as `itemN.X-ABLabel`, connections as
 * "related names", organisations as company cards (X-ABShowAs:COMPANY).
 *
 * Both directions go through one in-between shape, `CardModel`. A change from the iPhone is applied
 * as the difference between the card the iPhone had (base) and the card it sends (next), field by
 * field, with the normal operations of ops.ts. Everything the vCard can't hold (connections, history,
 * comments, further notes, an address's period …) is never touched by that.
 *
 * The iPhone only gets what holds now: no numbers and the like that have ended, and of a person's addresses
 * the one where they live and the one where they work. The rest stands as text after the note (cardNote.ts).
 */

/** url: the link of an online profile whose value is its username */
export type Entry = { value: string; url?: string; label?: string; parts?: AddressParts; propId?: string }
export type ListKey = 'tel' | 'email' | 'url' | 'adr' | 'date' | 'social'
export const LIST_KEYS: ListKey[] = ['tel', 'email', 'url', 'adr', 'date', 'social']
export const NAME_KEYS = ['familyName', 'givenName', 'additionalName', 'prefix', 'suffix'] as const
type NameKey = (typeof NAME_KEYS)[number]

export type CardPhoto = { id?: string; mime: string; data: Uint8Array }

export type CardModel = {
  kind: 'person' | 'org'
  name: Record<NameKey, string>
  nickname: string
  /** org: its name (editable); person: the current organisation (read only) */
  org: string
  /** person: role at the current organisation (read only) */
  title: string
  lists: Record<ListKey, Entry[]>
  /** the first note (editable), and after it what was added for the iPhone */
  note: string
  /** the end of the note that is not theirs, see cardNote.ts */
  added: string
  /** connections, read only */
  related: Entry[]
  photo?: CardPhoto
}

const emptyLists = (): Record<ListKey, Entry[]> => ({ tel: [], email: [], url: [], adr: [], date: [], social: [] })
export const emptyModel = (kind: 'person' | 'org' = 'person'): CardModel => ({
  kind,
  name: { familyName: '', givenName: '', additionalName: '', prefix: '', suffix: '' },
  nickname: '',
  org: '',
  title: '',
  lists: emptyLists(),
  note: '',
  added: '',
  related: [],
})

// ------------------------------------------------------------------ labels

/** Labels the iPhone knows by itself (shown translated there). */
const LABEL_TYPES: Partial<Record<ListKey, Record<string, string>>> = {
  tel: { mobil: 'CELL', privat: 'HOME', arbeit: 'WORK', sonstige: 'OTHER' },
  email: { privat: 'HOME', arbeit: 'WORK', sonstige: 'OTHER' },
  url: { privat: 'HOME', arbeit: 'WORK', sonstige: 'OTHER' },
  adr: { privat: 'HOME', arbeit: 'WORK', work: 'WORK', sonstige: 'OTHER' },
}
const TYPE_LABELS: Record<string, string> = { cell: 'Mobil', mobile: 'Mobil', iphone: 'Mobil', home: 'Privat', work: 'Arbeit', other: 'Sonstige', main: 'Haupt' }
/** Apple writes its standard labels as _$!<Name>!$_ */
const APPLE_LABELS: Record<string, string> = {
  mobile: 'Mobil',
  home: 'Privat',
  work: 'Arbeit',
  other: 'Sonstige',
  main: 'Haupt',
  homepage: 'Webseite',
  anniversary: 'Jahrestag',
  homefax: 'Fax privat',
  workfax: 'Fax Arbeit',
  pager: 'Pager',
  school: 'Schule',
}
const SOCIAL_BY_TYPE = new Map(SOCIAL_SERVICES.map((s) => [s.toLowerCase(), s]))

// ------------------------------------------------------------------ document → model

const isoOmittedYear = /^--(\d{2})-?(\d{2})$/

/** Everything the iPhone has a place for, also what is out of date. */
function listsOf(doc: Y.Doc, t: YThing) {
  const out: Record<ListKey, (Entry & { prop: YProp })[]> = { tel: [], email: [], url: [], adr: [], date: [], social: [] }
  for (const key of LIST_KEYS) {
    for (const [propId, p] of propsOf(t, key)) {
      const label = ((p.get('label') as string | undefined) ?? '').trim() || undefined
      const value = propValue(p).trim()
      if (key === 'adr') {
        const parts = partsOf(p)
        if ((!hasParts(parts) && !value) || isPlaceLink(doc, p) || isLive(p)) continue
        out.adr.push({ value: adrValue(parts, value), label, parts, propId, prop: p })
      } else if (key === 'date' && !/^(\d{4}|-)-\d{2}-\d{2}$/.test(value)) continue // the iPhone only knows full dates or day + month
      else if (key === 'social' && value) {
        // the iPhone keeps username and link apart: a stored link gives both. Without one it only gets the name, as before
        const profile = profileOfProp(doc, p)
        const own = profile.isUrl || !!profile.lang
        out.social.push({ value: profile.user ?? value, url: own && profile.user ? (profile.url ?? undefined) : undefined, label, propId, prop: p })
      } else if (value) out[key].push({ value, label, propId, prop: p })
    }
  }
  return out
}

export function modelOf(doc: Y.Doc, id: string, t: YThing): CardModel {
  const kind = kindOf(t) === KIND.org ? 'org' : 'person'
  const m = emptyModel(kind)
  const { things } = getRoots(doc)
  if (kind === 'person') {
    for (const k of NAME_KEYS) m.name[k] = val(t, k).trim()
    m.nickname = val(t, 'nickname').trim()
  } else m.org = val(t, 'name').trim()

  const all = listsOf(doc, t), addresses = fixedAddresses(t).map(([, p]) => p)
  const sent = new Set(kind === 'person' ? Object.values(homeAndWork(doc, all.adr.map((e) => e.prop))) : addresses.filter((p) => !propEnded(p)))
  const old: Record<OldKey, [string, YProp][]> = { tel: [], email: [], url: [], social: [] }
  for (const key of LIST_KEYS)
    for (const { prop, ...e } of all[key]) {
      if (key === 'adr' ? sent.has(prop) : key === 'date' || !propEnded(prop)) m.lists[key].push(e)
      else if (key !== 'adr' && key !== 'date') old[key].push([e.value, prop])
    }
  // a number that holds again under another label is not old
  for (const key of OLD_KEYS) old[key] = old[key].filter(([v]) => !m.lists[key].some((e) => norm[key](e.value) === norm[key](v)))
  m.added = addedNote(doc, old, addresses, sent)
  m.note = joinNote(propsOf(t, 'note').map(([, p]) => propValue(p))[0] ?? '', m.added)

  // connections: the current organisation as company + job title, everything else as related names
  const links = sortByPeriod(linksOf(doc, id))
  if (kind === 'person') {
    const orgLink = links.find((l) => kindOf(things.get(other(l, id))) === KIND.org && !dateVal(l.t, 'end').trim())
    if (orgLink) {
      m.org = displayName(things.get(other(orgLink, id)))
      m.title = val(orgLink.t, 'role').trim()
    } else {
      m.org = val(t, 'org').trim()
      m.title = val(t, 'title').trim()
    }
  }
  for (const l of links) {
    const o = things.get(other(l, id))
    const cat = categoryOf(doc, l.category)
    const ll = linkLabel(cat, l, id)
    const label = ll.arrow === 'in' ? `← ${ll.text}` : ll.text
    const details = [val(l.t, 'role').trim(), formatPeriod(dateVal(l.t, 'start'), dateVal(l.t, 'end'), linkApprox(l)).split(' · ')[0]].filter(Boolean).join(', ')
    m.related.push({ value: displayName(o) + (details ? ` (${details})` : ''), label })
  }
  return m
}

const other = (l: { from: string; to: string }, id: string) => (l.from === id ? l.to : l.from)

/** The 7 ADR components (post box, extended, street, locality, region, postal code, country). */
function adrComponents(parts: AddressParts, text: string): string[] {
  if (!hasParts(parts)) return ['', '', text.replace(/\n/g, ', '), '', '', '', '']
  const fmt = addressFormat(parts.country)
  const first = fmt.lines[0]?.[0]
  const numberFirst = !!first && 'field' in first && first.field === 'houseNumber'
  const street = (numberFirst ? [parts.houseNumber, parts.street] : [parts.street, parts.houseNumber]).filter(Boolean).join(' ')
  const locality = [parts.sublocality, parts.locality].filter(Boolean).join(', ')
  return ['', parts.extended ?? '', street, locality, parts.region ?? '', parts.postalCode ?? '', countryName(parts.country)]
}
const adrValue = (parts: AddressParts, text: string) => adrComponents(parts, text).join(';')

// ------------------------------------------------------------------ model → vCard 3.0

export const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')

/** Fold long lines (by characters, never inside a surrogate pair). */
export function foldLine(line: string) {
  const chars = [...line]
  if (chars.length <= 74) return line
  const out: string[] = []
  for (let i = 0; i < chars.length; i += 73) out.push((i ? ' ' : '') + chars.slice(i, i + 73).join(''))
  return out.join('\r\n')
}

function base64(data: Uint8Array) {
  let s = ''
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000))
  return btoa(s)
}

export function photoType(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xd8) return 'image/jpeg'
  if (data[0] === 0x89 && data[1] === 0x50) return 'image/png'
  if (data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50) return 'image/webp'
  if (data[4] === 0x66 && data[5] === 0x74 && data[6] === 0x79 && data[7] === 0x70) return 'image/heic'
  return ''
}

const ADDED = 'X-CONTACTS-ADDED'

export function toVCard(id: string, m: CardModel, rev?: number): string {
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'PRODID:-//contacts.thomasrosen.me//Kontakte//DE', `UID:${id}`]
  let item = 0
  const labelled = (key: ListKey, name: string, e: Entry, value: string, extraTypes = '') => {
    const label = e.label?.trim()
    const type = label ? LABEL_TYPES[key]?.[label.toLowerCase()] : undefined
    if (!label || type) return lines.push(`${name}${extraTypes}${type ? `;type=${type}` : ''}:${value}`)
    item++
    const apple = key === 'url' && label.toLowerCase() === 'webseite' ? '_$!<HomePage>!$_' : esc(label)
    lines.push(`item${item}.${name}${extraTypes}:${value}`, `item${item}.X-ABLabel:${apple}`)
  }

  if (m.kind === 'org') {
    lines.push(`N:;;;;`, `FN:${esc(m.org || 'Organisation')}`, `ORG:${esc(m.org)};`, 'X-ABShowAs:COMPANY')
  } else {
    const n = m.name
    lines.push(`N:${[n.familyName, n.givenName, n.additionalName, n.prefix, n.suffix].map(esc).join(';')}`)
    const fn = [n.prefix, n.givenName, n.additionalName, n.familyName, n.suffix].filter(Boolean).join(' ') || m.nickname || m.org || 'Ohne Namen'
    lines.push(`FN:${esc(fn)}`)
    if (m.nickname) lines.push(`NICKNAME:${esc(m.nickname)}`)
    if (m.org) lines.push(`ORG:${esc(m.org)};`)
    if (m.title) lines.push(`TITLE:${esc(m.title)}`)
  }

  for (const e of m.lists.tel) labelled('tel', 'TEL', e, e.value)
  for (const e of m.lists.email) labelled('email', 'EMAIL', e, e.value, ';type=INTERNET')
  for (const e of m.lists.url) labelled('url', 'URL', e, e.value)
  for (const e of m.lists.adr) labelled('adr', 'ADR', e, e.value.split(';').map(esc).join(';'))
  let bday = false
  for (const e of m.lists.date) {
    const omitted = isoOmittedYear.exec(e.value)
    const value = omitted ? `1604-${omitted[1]}-${omitted[2]}` : e.value
    const omit = omitted ? ';X-APPLE-OMIT-YEAR=1604' : ''
    if (!bday && (e.label ?? '').toLowerCase() === 'geburtstag') {
      bday = true
      lines.push(`BDAY${omit};value=date:${value}`)
      continue
    }
    item++
    const label = (e.label ?? '').toLowerCase() === 'jahrestag' ? '_$!<Anniversary>!$_' : esc(e.label || 'Datum')
    lines.push(`item${item}.X-ABDATE${omit};type=pref:${value}`, `item${item}.X-ABLabel:${label}`)
  }
  for (const e of m.lists.social) {
    const service = (e.label || 'other').toLowerCase().replace(/[^a-z0-9-]/g, '')
    const user = e.value.replace(/^@/, '')
    lines.push(`X-SOCIALPROFILE;type=${service};x-user=${user.replace(/[;:,"]/g, '')}:${e.url ? esc(e.url) : `x-apple:${esc(user)}`}`)
  }
  if (m.note) lines.push(`NOTE:${esc(m.note)}`)
  // only for the way back: how much of the note is not theirs
  if (m.added) lines.push(`${ADDED}:${esc(m.added)}`)
  for (const e of m.related) {
    item++
    lines.push(`item${item}.X-ABRELATEDNAMES:${esc(e.value)}`, `item${item}.X-ABLabel:${esc(e.label ?? '')}`)
  }
  if (m.photo) lines.push(`PHOTO;ENCODING=b;TYPE=${m.photo.mime.replace('image/', '').toUpperCase()}:${base64(m.photo.data)}`)
  if (rev) lines.push(`REV:${new Date(rev).toISOString().replace(/\.\d+Z$/, 'Z')}`)
  lines.push('END:VCARD')
  return lines.map(foldLine).join('\r\n') + '\r\n'
}

// ------------------------------------------------------------------ vCard → model

export type Prop = { group: string; name: string; params: Record<string, string[]>; value: string }

export const unesc = (v: string) => v.replace(/\\n/gi, '\n').replace(/\\([,;:\\])/g, '$1')
const splitUnescaped = (v: string, sep: string) => v.split(new RegExp(`(?<!\\\\)${sep}`))

export function parseProps(text: string): Prop[] {
  const lines = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/)
  const out: Prop[] = []
  for (const line of lines) {
    if (!line.trim()) continue
    const colon = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    if (colon < 0) continue
    const head = line.slice(0, colon)
    const value = line.slice(colon + 1)
    const [rawName, ...rawParams] = head.split(';')
    const dot = rawName.indexOf('.')
    const group = dot > 0 ? rawName.slice(0, dot).toLowerCase() : ''
    const name = rawName.slice(dot + 1).toUpperCase()
    const params: Record<string, string[]> = {}
    for (const rp of rawParams) {
      const [k, v] = rp.includes('=') ? [rp.slice(0, rp.indexOf('=')), rp.slice(rp.indexOf('=') + 1)] : ['TYPE', rp]
      const key = k.toUpperCase()
      const values = v.replace(/"/g, '').split(',')
      params[key] = [...(params[key] ?? []), ...(key === 'TYPE' ? values.map((x) => x.toLowerCase()) : values)]
    }
    out.push({ group, name, params, value })
  }
  return out
}

function decodeBase64(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64.replace(/\s/g, ''))
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

function normalizeDate(v: string, omitYear?: string) {
  const m = v.match(/^(\d{4})-?(\d{2})-?(\d{2})/)
  if (m && omitYear && m[1] === omitYear) return `--${m[2]}-${m[3]}`
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  const o = isoOmittedYear.exec(v)
  return o ? `--${o[1]}-${o[2]}` : v.trim()
}

/** Parse one vCard (2.1/3.0/4.0, as written by the iPhone) into the in-between shape. */
export function parseVCard(text: string): CardModel {
  const props = parseProps(text)
  const isOrg = props.some(
    (p) => (p.name === 'X-ABSHOWAS' && p.value.trim().toUpperCase() === 'COMPANY') || (p.name === 'KIND' && p.value.trim().toLowerCase() === 'org'),
  )
  const m = emptyModel(isOrg ? 'org' : 'person')

  const groupLabels = new Map<string, string>()
  for (const p of props)
    if (p.name === 'X-ABLABEL' && p.group) {
      const raw = unesc(p.value).trim()
      const apple = raw.match(/^_\$!<(.+)>!\$_$/)
      groupLabels.set(p.group, apple ? (APPLE_LABELS[apple[1].toLowerCase()] ?? apple[1]) : raw)
    }
  const labelOf = (p: Prop) => {
    if (p.group && groupLabels.has(p.group)) return groupLabels.get(p.group)
    for (const ty of p.params.TYPE ?? []) if (TYPE_LABELS[ty]) return TYPE_LABELS[ty]
    return undefined
  }

  let fn = ''
  for (const p of props) {
    const v = p.value
    switch (p.name) {
      case 'N': {
        const [family = '', given = '', additional = '', prefix = '', suffix = ''] = splitUnescaped(v, ';').map((x) => unesc(x).trim())
        Object.assign(m.name, { familyName: family, givenName: given, additionalName: additional, prefix, suffix })
        break
      }
      case 'FN':
        fn = unesc(v).trim()
        break
      case 'NICKNAME':
        m.nickname ||= unesc(splitUnescaped(v, ',')[0] ?? '').trim()
        break
      case 'ORG':
        m.org = unesc(splitUnescaped(v, ';')[0] ?? '').trim()
        break
      case 'TITLE':
        m.title = unesc(v).trim()
        break
      case 'TEL': {
        const value = v.replace(/^tel:/i, '').trim()
        if (value) m.lists.tel.push({ value, label: labelOf(p) })
        break
      }
      case 'EMAIL': {
        const value = v.replace(/^mailto:/i, '').trim()
        if (value) m.lists.email.push({ value, label: labelOf(p) })
        break
      }
      case 'URL': {
        const value = unesc(v).trim()
        if (value) m.lists.url.push({ value, label: labelOf(p) })
        break
      }
      case 'ADR': {
        const c = splitUnescaped(v, ';').map((x) => unesc(x).replace(/\n/g, ', ').trim())
        while (c.length < 7) c.push('')
        const [box, ext, street, city, region, zip, country] = c
        if (![box, ext, street, city, region, zip, country].some(Boolean)) break
        const code = countryCodeOf(country)
        const parts: AddressParts = { extended: [box, ext].filter(Boolean).join(', '), ...splitStreet(street, code), locality: city, region, postalCode: zip, country: code }
        for (const k of ADR_PART_KEYS) if (!parts[k]) delete parts[k]
        m.lists.adr.push({ value: c.slice(0, 7).join(';'), label: labelOf(p), parts })
        break
      }
      case 'BDAY':
        m.lists.date.push({ value: normalizeDate(v, p.params['X-APPLE-OMIT-YEAR']?.[0]), label: 'Geburtstag' })
        break
      case 'ANNIVERSARY':
        m.lists.date.push({ value: normalizeDate(v), label: 'Jahrestag' })
        break
      case 'X-ABDATE':
        m.lists.date.push({ value: normalizeDate(v, p.params['X-APPLE-OMIT-YEAR']?.[0]), label: labelOf(p) ?? 'Datum' })
        break
      case 'X-SOCIALPROFILE': {
        const user =
          p.params['X-USER']?.[0] ??
          unesc(v)
            .replace(/^x-apple:/i, '')
            .replace(/^https?:\/\/(www\.)?[^/]+\//i, '')
            .replace(/\/$/, '')
        const type = (p.params.TYPE ?? []).find((x) => x !== 'pref')
        const label = type ? (SOCIAL_BY_TYPE.get(type) ?? type.charAt(0).toUpperCase() + type.slice(1)) : undefined
        if (user.trim()) m.lists.social.push({ value: user.trim(), label })
        break
      }
      case 'NOTE':
        m.note = unesc(v)
        break
      case ADDED:
        m.added = unesc(v)
        break
      case 'X-ABRELATEDNAMES':
        m.related.push({ value: unesc(v).trim(), label: labelOf(p) })
        break
      case 'PHOTO': {
        let b64 = v
        const uri = v.match(/^data:([^;]+);base64,(.*)$/)
        if (uri) b64 = uri[2]
        else if (!p.params.ENCODING?.some((e) => /^(b|base64)$/i.test(e))) break
        const data = decodeBase64(b64)
        if (data?.length) m.photo = { mime: photoType(data) || 'image/jpeg', data }
        break
      }
    }
  }
  if (m.kind === 'org' && !m.org) m.org = fn
  if (m.kind === 'person' && !NAME_KEYS.some((k) => m.name[k]) && fn) m.name.givenName = fn
  return m
}

// ------------------------------------------------------------------ difference → document

const norm: Record<ListKey, (v: string) => string> = {
  tel: (v) => v.replace(/[^\d+]/g, ''),
  email: (v) => v.trim().toLowerCase(),
  url: (v) => v.trim().toLowerCase().replace(/\/$/, ''),
  adr: (v) => v.toLowerCase().replace(/\s+/g, ' ').trim(),
  date: (v) => v.trim(),
  social: (v) => v.trim().toLowerCase().replace(/^@/, '').replace(/[;:,"]/g, ''), // the vCard drops these from the name
}
const sameLabel = (a?: string, b?: string) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

export type PhotoStore = (data: Uint8Array, mime: string) => string | null

/**
 * Apply what changed between `base` (the card as the iPhone got it) and `next` (as it sends it
 * back) to the thing. Fields that changed in the app meanwhile, but not on the iPhone, stay as
 * they are in the app. Read-only parts (organisation of a person, related names) are ignored.
 */
export function applyCard(doc: Y.Doc, user: string, id: string, base: CardModel, next: CardModel, storePhoto?: PhotoStore) {
  const t = getRoots(doc).things.get(id)
  if (!t) return
  doc.transact(() => {
    const current = modelOf(doc, id, t)
    if (current.kind === 'person') {
      for (const k of NAME_KEYS) if (base.name[k] !== next.name[k]) setVal(doc, user, t, k, next.name[k])
      if (base.nickname !== next.nickname) setVal(doc, user, t, 'nickname', next.nickname)
    } else if (base.org !== next.org && next.org.trim()) setVal(doc, user, t, 'name', next.org.trim())

    // what is out of date is not on the iPhone, but still here: found when an older version is changed, never added twice
    const here = listsOf(doc, t)
    for (const key of LIST_KEYS) applyList(doc, user, t, key, base.lists[key], next.lists[key], here[key].sort((a, b) => Number(propEnded(a.prop)) - Number(propEnded(b.prop))))

    const note = ownNote(base.note, base.added, next.note)
    if (note !== withoutAdded(base.note, base.added)) {
      const first = propsOf(t, 'note')[0]
      if (first) setProp(doc, user, t, first[0], 'value', note)
      else if (note.trim()) addProp(doc, user, t, 'note', { value: note, text: true })
    }

    const sameBytes = (a?: CardPhoto, b?: CardPhoto) => !!a && !!b && a.data.length === b.data.length && a.data.every((x, i) => x === b.data[i])
    if (next.photo && !sameBytes(base.photo, next.photo) && storePhoto) {
      const photoId = storePhoto(next.photo.data, next.photo.mime)
      if (photoId) addPhoto(doc, user, t, photoId)
    } else if (!next.photo && base.photo && currentPhoto(t)) selectPhoto(doc, user, t, null)
  })
}

function applyList(doc: Y.Doc, user: string, t: YThing, key: ListKey, base: Entry[], next: Entry[], current: Entry[]) {
  const n = norm[key]
  const removed = [...base]
  const added: Entry[] = []
  const relabelled: [Entry, Entry][] = []
  for (const e of next) {
    const i = removed.findIndex((b) => n(b.value) === n(e.value))
    if (i < 0) {
      added.push(e)
      continue
    }
    const [b] = removed.splice(i, 1)
    if (!sameLabel(b.label, e.label)) relabelled.push([b, e])
  }
  /** the prop in the document that a base entry stands for (unless the app changed it meanwhile) */
  const propOf = (b: Entry) => current.find((c) => n(c.value) === n(b.value))?.propId
  const label = (e: Entry) => e.label?.trim() ?? ''

  for (const [b, e] of relabelled) {
    const propId = propOf(b)
    if (propId) setProp(doc, user, t, propId, 'label', label(e))
  }
  // a removed and an added entry at the same place: the same field, edited (keeps its comment and history)
  while (removed.length && added.length) {
    const b = removed.shift()!
    const e = added.shift()!
    const propId = propOf(b)
    if (!propId) {
      addEntry(doc, user, t, key, e)
      continue
    }
    if (key === 'adr') {
      // the iPhone knows only the postal parts: Kiez, Stadtteil, Stadtbezirk, Kreis stay as they are
      for (const k of ADR_PART_KEYS) if (!AREA_KEYS.includes(k) || e.parts?.[k]) setProp(doc, user, t, propId, k, e.parts?.[k] ?? '')
      // with parts, the text is the address's name (kept); without, it is the address itself
      if (!(e.parts && hasParts(e.parts))) setProp(doc, user, t, propId, 'value', adrText(e))
    } else {
      // a stored link becomes the new username; the language the link had stays
      const p = key === 'social' ? propsOf(t, key).find(([pid]) => pid === propId)?.[1] : undefined
      const lang = p ? profileOfProp(doc, p).lang : ''
      setProp(doc, user, t, propId, 'value', e.value)
      if (lang) setProp(doc, user, t, propId, 'lang', lang)
    }
    if (!sameLabel(b.label, e.label)) setProp(doc, user, t, propId, 'label', label(e))
  }
  for (const b of removed) {
    const propId = propOf(b)
    if (propId) removeProp(doc, user, t, propId)
  }
  for (const e of added) if (!current.some((c) => n(c.value) === n(e.value))) addEntry(doc, user, t, key, e)
}

/** a new address with parts gets no name (the app formats the parts) */
const adrText = (e: Entry) => {
  if (e.parts && hasParts(e.parts)) return ''
  const [box, ext, street, city, region, zip, country] = e.value.split(';')
  return [box, ext, street, [zip, city].filter(Boolean).join(' '), region, country].filter(Boolean).join(', ')
}

function addEntry(doc: Y.Doc, user: string, t: YThing, key: ListKey, e: Entry) {
  const label = e.label?.trim() || undefined
  if (key === 'adr') addProp(doc, user, t, 'adr', { value: adrText(e), label, extra: (e.parts ?? {}) as Record<string, string> })
  else addProp(doc, user, t, key, { value: e.value, label })
}

/** A card created on the iPhone: a new person or organisation with that id. */
export function createFromCard(doc: Y.Doc, user: string, id: string, next: CardModel, storePhoto?: PhotoStore) {
  doc.transact(() => {
    createThing(doc, user, next.kind === 'org' ? KIND.org : KIND.person, [], id)
    applyCard(doc, user, id, emptyModel(next.kind), next, storePhoto)
  })
}

/** The stored card (without photo) with its photo added, as sent to the iPhone. */
export function withPhoto(vcard: string, photo: CardPhoto | undefined) {
  if (!photo) return vcard
  const line = foldLine(`PHOTO;ENCODING=b;TYPE=${photo.mime.replace('image/', '').toUpperCase()}:${base64(photo.data)}`)
  return vcard.replace(/END:VCARD\r\n$/, `${line}\r\nEND:VCARD\r\n`)
}
