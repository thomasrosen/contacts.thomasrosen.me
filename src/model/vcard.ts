import type * as Y from 'yjs'
import { getRoots, MULTI_FIELDS, type MultiFieldKey } from './schema'
import { displayName, isDeleted, liveConnections } from './ops'

/** RFC 6350 text value escaping */
const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')

/** Fold lines longer than 75 octets (approximated by characters). */
const fold = (line: string) => {
  const out: string[] = []
  for (let i = 0; i < line.length; i += 74) out.push((i ? ' ' : '') + line.slice(i, i + 74))
  return out.join('\r\n')
}

export function exportVCards(doc: Y.Doc): string {
  const { persons } = getRoots(doc)
  const related = new Map<string, { other: string; types: string[] }[]>()
  for (const [, c] of liveConnections(doc)) {
    const a = c.get('a') as string, b = c.get('b') as string
    const types = [...((c.get('types') as Y.Map<boolean>)?.keys() ?? [])]
    related.set(a, [...(related.get(a) ?? []), { other: b, types }])
    related.set(b, [...(related.get(b) ?? []), { other: a, types }])
  }

  const cards: string[] = []
  for (const [id, p] of persons) {
    if (isDeleted(p)) continue
    const g = (k: string) => (p.get(k) as string | undefined) ?? ''
    const lines = [
      'BEGIN:VCARD',
      'VERSION:4.0',
      `UID:urn:uuid:${id}`,
      `FN:${esc(displayName(p))}`,
      `N:${[g('nFamily'), g('nGiven'), g('nAdditional'), g('nPrefix'), g('nSuffix')].map(esc).join(';')}`,
    ]
    if (g('nickname')) lines.push(`NICKNAME:${esc(g('nickname'))}`)
    if (g('bday')) lines.push(`BDAY:${g('bday').replace(/-/g, '')}`)
    if (g('org')) lines.push(`ORG:${esc(g('org'))}`)
    if (g('title')) lines.push(`TITLE:${esc(g('title'))}`)
    for (const key of Object.keys(MULTI_FIELDS) as MultiFieldKey[]) {
      const list = p.get(key) as Y.Map<Y.Map<unknown>> | undefined
      if (!list) continue
      const entries = [...list.values()].sort((x, y) => (x.get('order') as number) - (y.get('order') as number))
      for (const e of entries) {
        const value = e.get('value') as string
        if (!value) continue
        const type = e.get('type') as string
        const param = type && type !== 'other' ? `;TYPE=${type}` : ''
        if (key === 'adr') lines.push(`ADR${param}:;;${esc(value)};;;;`)
        else lines.push(`${MULTI_FIELDS[key].vcard}${param}:${key === 'tel' ? 'tel:' : ''}${value}`)
      }
    }
    const cats = [...((p.get('categories') as Y.Map<boolean>)?.keys() ?? [])]
    if (cats.length) lines.push(`CATEGORIES:${cats.map(esc).join(',')}`)
    const note = (p.get('note') as Y.Text | undefined)?.toString()
    if (note) lines.push(`NOTE:${esc(note)}`)
    for (const r of related.get(id) ?? []) {
      const types = r.types.length ? `;TYPE=${r.types.join(',')}` : ''
      lines.push(`RELATED${types}:urn:uuid:${r.other}`)
    }
    lines.push(`REV:${new Date((p.get('updatedAt') as number) ?? Date.now()).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')}`)
    lines.push('END:VCARD')
    cards.push(lines.map(fold).join('\r\n'))
  }
  return cards.join('\r\n') + '\r\n'
}

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
