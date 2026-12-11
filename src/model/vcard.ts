import type * as Y from 'yjs'
import { getRoots, type FieldKey, type YPerson } from './schema'
import {
  addEntry,
  addNote,
  categoryOf,
  connectAll,
  createPerson,
  dirFor,
  displayName,
  entriesOf,
  firstValue,
  isDeleted,
  liveConnections,
  notesOf,
  relationsOf,
  setTags,
  tagsOf,
} from './ops'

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

const SIMPLE: [FieldKey, string][] = [
  ['nickname', 'NICKNAME'],
  ['org', 'ORG'],
  ['title', 'TITLE'],
]

function personCard(doc: Y.Doc, id: string, p: YPerson): string {
  const lines = ['BEGIN:VCARD', 'VERSION:4.0', `UID:urn:uuid:${id}`, `FN:${esc(displayName(p))}`]
  lines.push(`N:${(['familyName', 'givenName', 'additionalName', 'prefix', 'suffix'] as FieldKey[]).map((f) => esc(firstValue(p, f))).join(';')}`)
  for (const [field, prop] of SIMPLE) for (const [, e] of entriesOf(p, field)) if (e.get('value')) lines.push(`${prop}:${esc(e.get('value'))}`)
  const bday = firstValue(p, 'bday')
  if (bday) lines.push(`BDAY:${bday.replace(/-/g, '')}`)
  for (const [, e] of entriesOf(p)) {
    const field = e.get('field') as FieldKey
    const value = (e.get('value') as string)?.trim()
    const type = e.get('type') as string
    if (!value) continue
    const t = type && type !== 'other' ? `;TYPE=${type}` : ''
    if (field === 'tel') lines.push(`TEL${t};VALUE=uri:tel:${value.replace(/\s/g, '')}`)
    else if (field === 'email') lines.push(`EMAIL${t}:${value}`)
    else if (field === 'url') lines.push(`URL${t}:${value}`)
    else if (field === 'adr') lines.push(`ADR${t}:;;${esc(value)};;;;`)
    else if (field === 'social') lines.push(`X-SOCIALPROFILE;TYPE=${type || 'other'}:${esc(value)}`)
  }
  const tags = tagsOf(p)
  if (tags.length) lines.push(`CATEGORIES:${tags.map(esc).join(',')}`)
  const notes = notesOf(p).map(([, n]) => (n.get('text') as Y.Text).toString().trim()).filter(Boolean)
  if (notes.length) lines.push(`NOTE:${esc(notes.join('\n\n'))}`)
  for (const [, c] of liveConnections(doc)) {
    const a = c.get('a') as string, b = c.get('b') as string
    if (a !== id && b !== id) continue
    const other = a === id ? b : a
    for (const [, r] of relationsOf(c, false, doc)) {
      if (dirFor(c, r, id) === 'in') continue // vCard RELATED points from this person to the other
      const cat = getRoots(doc).categories.get(r.get('category') as string)
      const vcardType = cat?.get('vcard') as string | undefined
      const label = categoryOf(doc, r.get('category') as string).label
      lines.push(`RELATED${vcardType ? `;TYPE=${vcardType}` : ''};LABEL="${label.replace(/"/g, "'")}":urn:uuid:${other}`)
    }
  }
  lines.push(`REV:${new Date((p.get('updatedAt') as number) ?? Date.now()).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')}`)
  lines.push('END:VCARD')
  return lines.map(fold).join('\r\n')
}

export function exportVCards(doc: Y.Doc, ids?: string[]): string {
  const { persons } = getRoots(doc)
  const cards: string[] = []
  for (const [id, p] of persons) {
    if (isDeleted(p)) continue
    if (ids && !ids.includes(id)) continue
    cards.push(personCard(doc, id, p))
  }
  return cards.join('\r\n') + '\r\n'
}

// ------------------------------------------------------------------ import

type Prop = { name: string; params: Record<string, string[]>; value: string }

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
    const name = rawName.replace(/^[^.]+\./, '').toUpperCase() // strip Apple "item1." groups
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
    } else cur?.push({ name, params, value })
  }
  return cards
}

const typeOf = (params: Record<string, string[]>, allowed: string[], fallback: string) =>
  (params.TYPE ?? []).find((t) => allowed.includes(t)) ?? fallback

function normalizeBday(v: string) {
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
 * person is merged into it (only values that are not there yet are added), so re-importing an
 * export does not create duplicates. RELATED entries between imported cards become connections.
 */
export function importVCards(doc: Y.Doc, user: string, text: string): ImportResult {
  const { persons } = getRoots(doc)
  const result: ImportResult = { created: 0, updated: 0, photos: [] }
  const uidToPerson = new Map<string, string>()
  const related: { from: string; uid: string; type?: string }[] = []

  doc.transact(() => {
    for (const card of parseCards(text)) {
      const uidProp = card.find((p) => p.name === 'UID')?.value.replace(/^urn:uuid:/i, '')
      const existingId = uidProp && persons.has(uidProp) && !isDeleted(persons.get(uidProp)) ? uidProp : undefined
      const id = existingId ?? createPerson(doc, user)
      const p = persons.get(id)!
      if (existingId) result.updated++
      else result.created++
      if (uidProp) uidToPerson.set(uidProp, id)

      const have = new Set(entriesOf(p).map(([, e]) => `${e.get('field')}|${String(e.get('value')).trim().toLowerCase()}`))
      const add = (field: FieldKey, value: string, type?: string) => {
        value = value.trim()
        if (!value) return
        const key = `${field}|${value.toLowerCase()}`
        if (have.has(key)) return
        have.add(key)
        addEntry(doc, user, p, field, { value, type })
      }

      let hasN = false
      for (const prop of card) {
        const v = prop.value
        switch (prop.name) {
          case 'N': {
            const [family = '', given = '', additional = '', prefix = '', suffix = ''] = v.split(/(?<!\\);/).map(unesc)
            add('familyName', family)
            add('givenName', given)
            add('additionalName', additional)
            add('prefix', prefix)
            add('suffix', suffix)
            hasN = !!(family || given)
            break
          }
          case 'NICKNAME':
            v.split(/(?<!\\),/).forEach((n) => add('nickname', unesc(n)))
            break
          case 'ORG':
            add('org', unesc(v.split(/(?<!\\);/)[0]))
            break
          case 'TITLE':
            add('title', unesc(v))
            break
          case 'BDAY':
            add('bday', normalizeBday(v))
            break
          case 'TEL':
            add('tel', v.replace(/^tel:/i, ''), typeOf(prop.params, ['cell', 'home', 'work'], prop.params.TYPE?.includes('mobile') ? 'cell' : 'other'))
            break
          case 'EMAIL':
            add('email', v, typeOf(prop.params, ['home', 'work'], 'other'))
            break
          case 'URL':
            add('url', v, typeOf(prop.params, ['home', 'work'], 'other'))
            break
          case 'ADR': {
            const parts = v.split(/(?<!\\);/).map(unesc).map((s) => s.trim())
            const [, ext, street, city, region, zip, country] = parts
            const line = [ext, street, [zip, city].filter(Boolean).join(' '), region, country].filter(Boolean).join(', ')
            add('adr', line, typeOf(prop.params, ['home', 'work'], 'other'))
            break
          }
          case 'X-SOCIALPROFILE': {
            const user = prop.params['X-USER']?.[0] ?? v.replace(/^https?:\/\/(www\.)?[^/]+\//i, '').replace(/\/$/, '')
            add('social', unesc(user), (prop.params.TYPE ?? [])[0] ?? 'other')
            break
          }
          case 'X-INSTAGRAM':
            add('social', unesc(v), 'instagram')
            break
          case 'NOTE': {
            const note = unesc(v).trim()
            if (note && !notesOf(p).some(([, n]) => (n.get('text') as Y.Text).toString().trim() === note)) addNote(doc, user, p, note)
            break
          }
          case 'CATEGORIES':
            setTags(doc, user, p, [...tagsOf(p), ...v.split(/(?<!\\),/).map(unesc)])
            break
          case 'PHOTO': {
            const blob = photoFromProp(prop)
            if (blob) result.photos.push({ personId: id, blob })
            break
          }
          case 'RELATED':
            related.push({ from: id, uid: v.replace(/^urn:uuid:/i, ''), type: prop.params.TYPE?.[0] })
            break
        }
      }
      if (!hasN) {
        const fn = card.find((x) => x.name === 'FN')?.value
        if (fn && !firstValue(p, 'givenName') && !firstValue(p, 'familyName')) add('givenName', unesc(fn))
      }
    }

    for (const r of related) {
      const to = uidToPerson.get(r.uid) ?? (persons.has(r.uid) && !isDeleted(persons.get(r.uid)) ? r.uid : undefined)
      if (!to || to === r.from) continue
      const category = r.type === 'sibling' ? 'sibling' : 'knows'
      connectAll(doc, user, [r.from, to], category, 'ab')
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
