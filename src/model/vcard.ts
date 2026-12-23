import type * as Y from 'yjs'
import { getRoots, KIND, type YProp, type YThing } from './schema'
import { addressFormat, countryName, hasParts, partsOf } from './address'
import { categoryOf, dirFor, linkLabel, displayName, isDeleted, isPlaceLink, kindOf, linksOf, profileOfProp, propsOf, propValue, sortByPeriod, val } from './ops'

// ------------------------------------------------------------------ labels → vCard TYPE

const LABEL_TO_TYPE: Record<string, string> = { mobil: 'cell', privat: 'home', arbeit: 'work' }
const ANNIVERSARY_LABELS = ['jahrestag', 'hochzeitstag']

// ------------------------------------------------------------------ export

/** RFC 6350 text value escaping */
const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')

/** Fold lines longer than 75 characters. */
const fold = (line: string) => {
  const out: string[] = []
  for (let i = 0; i < line.length; i += 74) out.push((i ? ' ' : '') + line.slice(i, i + 74))
  return out.join('\r\n')
}

const rev = (t: YThing) => `REV:${new Date((t.get('updatedAt') as number) ?? Date.now()).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')}`
const notesText = (t: YThing) =>
  propsOf(t, 'note')
    .map(([, p]) => propValue(p).trim())
    .filter(Boolean)
    .join('\n\n')

function personCard(doc: Y.Doc, id: string, p: YThing): string {
  const lines = ['BEGIN:VCARD', 'VERSION:4.0', `UID:urn:uuid:${id}`, `FN:${esc(displayName(p))}`]
  lines.push(`N:${['familyName', 'givenName', 'additionalName', 'prefix', 'suffix'].map((f) => esc(val(p, f))).join(';')}`)
  let item = 0
  let bday = false, anniversary = false
  /** a property with a free label: standard TYPE if it maps, else an Apple item group with X-ABLabel */
  const labelled = (name: string, label: string | undefined, value: string) => {
    const type = label ? LABEL_TO_TYPE[label.toLowerCase()] : undefined
    if (!label || type) return lines.push(`${name}${type ? `;TYPE=${type}` : ''}:${value}`)
    item++
    lines.push(`item${item}.${name}:${value}`, `item${item}.X-ABLabel:${esc(label)}`)
  }
  for (const [, prop] of propsOf(p)) {
    const key = prop.get('key') as string
    const label = prop.get('label') as string | undefined
    const value = propValue(prop).trim()
    if (key === 'adr') {
      if (isPlaceLink(prop.doc, prop)) continue
      const parts = partsOf(prop)
      if (hasParts(parts)) {
        const fmt = addressFormat(parts.country)
        const streetFirst = !(fmt.lines[0]?.[0] && 'field' in fmt.lines[0][0] && fmt.lines[0][0].field === 'houseNumber')
        const street = (streetFirst ? [parts.street, parts.houseNumber] : [parts.houseNumber, parts.street]).filter(Boolean).join(' ')
        const locality = [parts.sublocality, parts.locality].filter(Boolean).join(', ')
        labelled('ADR', label, ['', parts.extended, street, locality, parts.region, parts.postalCode, countryName(parts.country)].map((x) => esc(x ?? '')).join(';'))
      } else if (value) labelled('ADR', label, `;;${esc(value)};;;;`)
      continue
    }
    if (!value) continue
    if (key === 'nickname') lines.push(`NICKNAME:${esc(value)}`)
    else if (key === 'org') lines.push(`ORG:${esc(value)}`)
    else if (key === 'title') lines.push(`TITLE:${esc(value)}`)
    else if (key === 'tel') labelled('TEL', label, value)
    else if (key === 'email') labelled('EMAIL', label, value)
    else if (key === 'url') labelled('URL', label, value)
    else if (key === 'lang') {
      // one entry per level reached: the language once
      if (!lines.includes(`LANG:${value}`)) lines.push(`LANG:${value}`)
    }
    else if (key === 'social') lines.push(socialLine(doc, prop))
    else if (key === 'date') {
      // a date without day or month ("1950", "1950-03", "--03") has no place in a vCard 3.0
      if (!/^(\d{4}|-)-\d{2}-\d{2}$/.test(value)) continue
      const d = value.startsWith('--') ? `--${value.slice(2).replace(/-/g, '')}` : value.replace(/-/g, '')
      const l = (label ?? '').toLowerCase()
      if (l === 'geburtstag' && !bday) {
        bday = true
        lines.push(`BDAY:${d}`)
      } else if (ANNIVERSARY_LABELS.includes(l) && !anniversary) {
        anniversary = true
        lines.push(`ANNIVERSARY:${d}`)
      } else {
        item++
        lines.push(`item${item}.X-ABDATE:${value}`, `item${item}.X-ABLabel:${esc(label || 'Datum')}`)
      }
    }
  }
  const { things } = getRoots(doc)
  // organisations the person is linked to → ORG (vCard has no richer way to say "works at")
  if (!val(p, 'org')) {
    const orgLinks = sortByPeriod(linksOf(doc, id).filter((l) => kindOf(things.get(l.from === id ? l.to : l.from)) === KIND.org))
    for (const l of orgLinks) lines.push(`ORG:${esc(displayName(things.get(l.from === id ? l.to : l.from)))}`)
    // the role of the most recent one becomes the job title
    const role = orgLinks.map((l) => val(l.t, 'role').trim()).find(Boolean)
    if (role && !val(p, 'title')) lines.push(`TITLE:${esc(role)}`)
  }
  const notes = notesText(p)
  if (notes) lines.push(`NOTE:${esc(notes)}`)
  for (const l of linksOf(doc, id)) {
    const other = l.from === id ? l.to : l.from
    const cat = categoryOf(doc, l.category)
    if (kindOf(things.get(other)) === KIND.org) continue
    // RELATED points from this card to the other: a connection towards this card only when the
    // category has a reverse ("ist Kind von")
    const label = linkLabel(cat, l, id)
    if (label.arrow === 'in') continue
    const type = dirFor(l, id) === 'in' ? cat.reverse?.vcard : cat.vcard
    lines.push(`RELATED${type ? `;TYPE=${type}` : ''};LABEL="${label.text.replace(/"/g, "'")}":urn:uuid:${other}`)
  }
  lines.push(rev(p), 'END:VCARD')
  return lines.map(fold).join('\r\n')
}

/** An online profile: its link when it is stored as one or needs a language, else the username. */
function socialLine(doc: Y.Doc, p: YProp) {
  const profile = profileOfProp(doc, p)
  const type = (String(p.get('label') ?? '') || 'other').toLowerCase().replace(/[^a-z0-9-]/g, '')
  return `X-SOCIALPROFILE;TYPE=${type}:${esc((profile.lang && profile.url) || propValue(p).trim())}`
}

function orgCard(doc: Y.Doc, id: string, t: YThing): string {
  const name = displayName(t)
  const lines = ['BEGIN:VCARD', 'VERSION:4.0', 'KIND:org', `UID:urn:uuid:${id}`, `FN:${esc(name)}`, `ORG:${esc(name)}`]
  for (const [, p] of propsOf(t, 'url')) if (propValue(p).trim()) lines.push(`URL:${propValue(p).trim()}`)
  for (const [, p] of propsOf(t, 'social')) if (propValue(p).trim()) lines.push(socialLine(doc, p))
  const notes = notesText(t)
  if (notes) lines.push(`NOTE:${esc(notes)}`)
  lines.push(rev(t), 'END:VCARD')
  return lines.map(fold).join('\r\n')
}

export function exportVCards(doc: Y.Doc, ids?: string[]): string {
  const cards: string[] = []
  for (const [id, t] of getRoots(doc).things) {
    if (isDeleted(t) || (ids && !ids.includes(id))) continue
    if (kindOf(t) === KIND.person) cards.push(personCard(doc, id, t))
    else if (kindOf(t) === KIND.org) cards.push(orgCard(doc, id, t))
  }
  return cards.join('\r\n') + '\r\n'
}

// ------------------------------------------------------------------ helpers

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const fileSafe = (s: string) => s.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-') || 'kontakt'
