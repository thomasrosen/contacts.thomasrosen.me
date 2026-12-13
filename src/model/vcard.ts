import type * as Y from 'yjs'
import { getRoots, KIND, type YThing } from './schema'
import { addressFormat, countryCodeOf, countryName, hasParts, partsOf, splitStreet, type AddressParts } from './address'
import { addProp, categoryOf, connectAll, createThing, dirFor, displayName, findOrCreateOrg, isDeleted, kindOf, linksBetween, liveCategories, linksOf, propsOf, propValue, setVal, sortByPeriod, val } from './ops'

// ------------------------------------------------------------------ labels ↔ vCard TYPE

const TYPE_TO_LABEL: Record<string, string> = { cell: 'Mobil', mobile: 'Mobil', iphone: 'Mobil', home: 'Privat', work: 'Arbeit', other: 'Sonstige' }
const LABEL_TO_TYPE: Record<string, string> = { mobil: 'cell', privat: 'home', arbeit: 'work' }
/** Apple writes standard labels as _$!<Name>!$_ */
const APPLE_LABELS: Record<string, string> = {
  mobile: 'Mobil',
  home: 'Privat',
  work: 'Arbeit',
  other: 'Sonstige',
  homepage: 'Webseite',
  anniversary: 'Jahrestag',
  main: 'Haupt',
}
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
    else if (key === 'social') lines.push(`X-SOCIALPROFILE;TYPE=${(label || 'other').toLowerCase().replace(/[^a-z0-9-]/g, '')}:${esc(value)}`)
    else if (key === 'date') {
      const d = value.replace(/-/g, '')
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
    if (dirFor(l, id) === 'in') continue // RELATED points from this card to the other
    const other = l.from === id ? l.to : l.from
    const cat = categoryOf(doc, l.category)
    if (kindOf(things.get(other)) === KIND.org) continue
    lines.push(`RELATED${cat.vcard ? `;TYPE=${cat.vcard}` : ''};LABEL="${cat.label.replace(/"/g, "'")}":urn:uuid:${other}`)
  }
  lines.push(rev(p), 'END:VCARD')
  return lines.map(fold).join('\r\n')
}

function orgCard(id: string, t: YThing): string {
  const name = displayName(t)
  const lines = ['BEGIN:VCARD', 'VERSION:4.0', 'KIND:org', `UID:urn:uuid:${id}`, `FN:${esc(name)}`, `ORG:${esc(name)}`]
  for (const [, p] of propsOf(t, 'url')) if (propValue(p).trim()) lines.push(`URL:${propValue(p).trim()}`)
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
    else if (kindOf(t) === KIND.org) cards.push(orgCard(id, t))
  }
  return cards.join('\r\n') + '\r\n'
}

// ------------------------------------------------------------------ import

type Prop = { group: string; name: string; params: Record<string, string[]>; value: string }

const unesc = (v: string) => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1')

function decodeQuotedPrintable(v: string) {
  const bytes = v.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  try {
    return decodeURIComponent(escape(bytes))
  } catch {
    return bytes
  }
}

function parseCards(text: string): Prop[][] {
  const lines = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/)
  const cards: Prop[][] = []
  let cur: Prop[] | null = null
  for (const line of lines) {
    if (!line.trim()) continue
    const colon = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    if (colon < 0) continue
    const head = line.slice(0, colon)
    let value = line.slice(colon + 1)
    const [rawName, ...rawParams] = head.split(';')
    const dot = rawName.indexOf('.')
    const group = dot > 0 ? rawName.slice(0, dot).toLowerCase() : ''
    const name = rawName.slice(dot + 1).toUpperCase()
    const params: Record<string, string[]> = {}
    for (const rp of rawParams) {
      const [k, v] = rp.includes('=') ? rp.split('=') : ['TYPE', rp]
      params[k.toUpperCase()] = [...(params[k.toUpperCase()] ?? []), ...v.replace(/"/g, '').split(',').map((x) => x.toLowerCase())]
    }
    if (params.ENCODING?.includes('quoted-printable')) value = decodeQuotedPrintable(value)
    if (name === 'BEGIN' && value.toUpperCase() === 'VCARD') cur = []
    else if (name === 'END' && value.toUpperCase() === 'VCARD') {
      if (cur) cards.push(cur)
      cur = null
    } else cur?.push({ group, name, params, value })
  }
  return cards
}

function normalizeDate(v: string) {
  const m = v.match(/^(\d{4})-?(\d{2})-?(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : v
}

function photoFromProp(prop: Prop): Blob | null {
  try {
    let b64 = prop.value
    let mime = 'image/jpeg'
    const m = b64.match(/^data:([^;]+);base64,(.*)$/)
    if (m) {
      mime = m[1]
      b64 = m[2]
    } else if (!prop.params.ENCODING?.some((e) => e === 'b' || e === 'base64')) return null
    const bin = atob(b64.replace(/\s/g, ''))
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: mime })
  } catch {
    return null
  }
}

export type ImportResult = { created: number; updated: number; photos: { personId: string; blob: Blob }[] }

/**
 * Import vCards (2.1/3.0/4.0, also Apple/Google exports). A card whose UID matches an existing
 * person/organisation is merged into it (only values that are not there yet are added), so
 * re-importing an export creates no duplicates. RELATED entries become connections.
 */
export function importVCards(doc: Y.Doc, user: string, text: string): ImportResult {
  const { things } = getRoots(doc)
  const result: ImportResult = { created: 0, updated: 0, photos: [] }
  const uidToThing = new Map<string, string>()
  const related: { from: string; uid: string; type?: string }[] = []
  const alive = (id?: string) => !!id && things.has(id) && !isDeleted(things.get(id))

  doc.transact(() => {
    for (const card of parseCards(text)) {
      const isOrg = card.some((p) => p.name === 'KIND' && p.value.toLowerCase() === 'org')
      const uidProp = card.find((p) => p.name === 'UID')?.value.replace(/^urn:uuid:/i, '')
      const existingId = alive(uidProp) ? uidProp : undefined
      const id = existingId ?? createThing(doc, user, isOrg ? KIND.org : KIND.person)
      const t = things.get(id)!
      if (existingId) result.updated++
      else result.created++
      if (uidProp) uidToThing.set(uidProp, id)

      const groupLabels = new Map<string, string>()
      for (const p of card)
        if (p.name === 'X-ABLABEL' && p.group) {
          const raw = unesc(p.value)
          const apple = raw.match(/^_\$!<(.+)>!\$_$/)
          groupLabels.set(p.group, apple ? (APPLE_LABELS[apple[1].toLowerCase()] ?? apple[1]) : raw)
        }
      const labelOf = (p: Prop) => {
        if (p.group && groupLabels.has(p.group)) return groupLabels.get(p.group)
        for (const ty of p.params.TYPE ?? []) if (TYPE_TO_LABEL[ty]) return TYPE_TO_LABEL[ty]
        return undefined
      }

      const sig = (key: string, value: string, label?: string) => `${key}|${(label ?? '').toLowerCase()}|${value.trim().toLowerCase()}`
      const have = new Set(propsOf(t).map(([, p]) => sig(p.get('key') as string, propValue(p), p.get('label') as string)))
      const add = (key: string, value: string, label?: string, textValue = false, extra?: Record<string, string>) => {
        value = value.trim()
        if (!value || have.has(sig(key, value, label))) return
        have.add(sig(key, value, label))
        addProp(doc, user, t, key, { value, label, text: textValue, extra })
      }

      let hasName = false
      let orgName = ''
      let title = ''
      for (const prop of card) {
        const v = prop.value
        switch (prop.name) {
          case 'N': {
            if (isOrg) break
            const [family = '', given = '', additional = '', prefix = '', suffix = ''] = v.split(/(?<!\\);/).map(unesc)
            add('familyName', family)
            add('givenName', given)
            add('additionalName', additional)
            add('prefix', prefix)
            add('suffix', suffix)
            hasName = !!(family || given)
            break
          }
          case 'NICKNAME':
            if (!isOrg) v.split(/(?<!\\),/).forEach((n) => add('nickname', unesc(n)))
            break
          case 'ORG':
            if (isOrg) {
              add('name', unesc(v.split(/(?<!\\);/)[0]))
              hasName = true
            } else orgName = unesc(v.split(/(?<!\\);/)[0]).trim()
            break
          case 'TITLE':
            if (!isOrg) title = unesc(v).trim()
            break
          case 'BDAY':
            add('date', normalizeDate(v), 'Geburtstag')
            break
          case 'ANNIVERSARY':
            add('date', normalizeDate(v), 'Jahrestag')
            break
          case 'X-ABDATE':
            add('date', normalizeDate(v), labelOf(prop) ?? 'Datum')
            break
          case 'TEL':
            add('tel', v.replace(/^tel:/i, ''), labelOf(prop))
            break
          case 'EMAIL':
            add('email', v, labelOf(prop))
            break
          case 'URL':
            add('url', v, labelOf(prop))
            break
          case 'ADR': {
            const [, ext, street, city, region, zip, country] = v.split(/(?<!\\);/).map(unesc).map((s) => s.trim())
            const line = [ext, street, [zip, city].filter(Boolean).join(' '), region, country].filter(Boolean).join(', ')
            const code = countryCodeOf(country ?? '')
            const parts: AddressParts = { extended: ext, ...splitStreet(street ?? '', code), locality: city, region, postalCode: zip, country: code }
            add('adr', line, labelOf(prop), false, Object.fromEntries(Object.entries(parts).filter(([, x]) => x)) as Record<string, string>)
            break
          }
          case 'X-SOCIALPROFILE': {
            const name = prop.params['X-USER']?.[0] ?? v.replace(/^https?:\/\/(www\.)?[^/]+\//i, '').replace(/\/$/, '')
            const service = (prop.params.TYPE ?? [])[0]
            add('social', unesc(name), service ? service.charAt(0).toUpperCase() + service.slice(1) : undefined)
            break
          }
          case 'X-INSTAGRAM':
            add('social', unesc(v), 'Instagram')
            break
          case 'NOTE':
            add('note', unesc(v), undefined, true)
            break
          case 'PHOTO':
          case 'LOGO': {
            const blob = photoFromProp(prop)
            if (blob) result.photos.push({ personId: id, blob })
            break
          }
          case 'RELATED':
            related.push({ from: id, uid: v.replace(/^urn:uuid:/i, ''), type: prop.params.TYPE?.[0] })
            break
        }
      }
      if (!hasName) {
        const fn = card.find((x) => x.name === 'FN')?.value
        if (fn) add(isOrg ? 'name' : 'givenName', unesc(fn))
      }
      // company → link to an organisation ("arbeitet bei"); the position becomes that link's role
      if (orgName) {
        const orgId = findOrCreateOrg(doc, user, orgName)
        if (!linksBetween(doc, id, orgId).length) connectAll(doc, user, [id, orgId], categoryOf(doc, 'works-at').deleted ? (liveCategories(doc, 'org')[0]?.id ?? 'works-at') : 'works-at', 'ab')
        const link = linksBetween(doc, id, orgId)[0]
        if (title && link && !val(link.t, 'role')) setVal(doc, user, link.t, 'role', title)
      } else if (title) add('title', title)
    }

    for (const r of related) {
      const to = uidToThing.get(r.uid) ?? (alive(r.uid) ? r.uid : undefined)
      if (!to || to === r.from) continue
      connectAll(doc, user, [r.from, to], r.type === 'sibling' ? 'sibling' : 'knows', 'ab')
    }
  })
  return result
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
