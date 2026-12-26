import * as Y from 'yjs'
import { addressText, partsOf } from './address'
import { fieldsFor } from './fields'
import { languageLabel } from './languages'
import { categoryOf, catSentence, displayName, getThing, kindOf, linkEnded, linkOf, propValue } from './ops'
import { formatPartialDate, parseDateParts } from './period'
import { KIND, type YProp, type YThing } from './schema'

/* Which changes of the address book somebody (the server, see unsent.ts) doesn't have, in words. */

/** client → up to which of its changes: Yjs' state vector */
export type Clocks = Map<number, number>
/** One thing that changed, and what about it. `n`: how many changes that are. */
export type Unsent = { id: string; title: string; kind: string; what: string[]; n: number }

const KINDS: Record<string, string> = { person: 'Person', org: 'Organisation', link: 'Verbindung', category: 'Kategorie', socialService: 'Online-Profil', role: 'Rolle', event: 'Termin', generation: 'Generation', place: 'Ort', orgCategory: 'Kategorie', addressLabel: 'Kategorie', holiday: 'Feiertag', fact: 'Fakt', topic: 'Ding' }
/** what the fields of people and organisations don't name */
const FIELDS: Record<string, string> = { title: 'Titel', label: 'Name', text: 'Text', guest: 'Gast', host: 'Organisiert von', role: 'Rolle', mention: 'Erwähnt', partOf: 'Teil von', orgCategory: 'Kategorie', geo: 'Position', color: 'Farbe', hidden: 'Ausgeblendet' }

const fieldName = (kind: string, p: YProp) => {
  const key = String(p.get('key') ?? ''), label = String(p.get('label') ?? '').trim()
  if (key === 'date' || key === 'social') return label || (key === 'date' ? 'Datum' : 'Online-Profil')
  return (kind === KIND.person || kind === KIND.org ? fieldsFor(kind)[key]?.label : undefined) ?? FIELDS[key] ?? fieldsFor(KIND.person)[key]?.label
}
function valueOf(doc: Y.Doc, p: YProp) {
  const key = String(p.get('key') ?? ''), value = propValue(p).trim()
  if (key === 'adr') return addressText(value, partsOf(p))
  if (key === 'lang') return languageLabel(value)
  if (key === 'date') {
    const [day, time] = value.split('T')
    return [formatPartialDate(parseDateParts(day)), time].filter(Boolean).join(', ')
  }
  const other = getThing(doc, value)
  return other ? displayName(other) : value
}
function titleOf(doc: Y.Doc, id: string, t: YThing) {
  if (kindOf(t) !== KIND.link) return displayName(t)
  const l = linkOf(id, t)
  return catSentence(categoryOf(doc, l.category), linkEnded(l), displayName(getThing(doc, l.from)), displayName(getThing(doc, l.to)), l.dir)
}

/** Where in the document a change is: ["things", id, "props", id, "value"]. */
function pathOf(doc: Y.Doc, item: Y.Item): string[] | null {
  const path: string[] = []
  let at: Y.Item | null = item
  while (at) {
    if (at.parentSub !== null) path.unshift(at.parentSub)
    const parent = at.parent as Y.AbstractType<unknown> | null
    if (!parent || typeof parent === 'string') return null
    if (!parent._item) {
      for (const [name, type] of doc.share) if ((type as unknown) === parent) return [name, ...path]
      return null
    }
    at = parent._item
  }
  return null
}

/** Every change in the address book that `has` doesn't include. */
export function unsentIn(doc: Y.Doc, has: Clocks): Unsent[] {
  // thing → what changed in it: ids of its props, "photos", or '' for the thing itself
  const changed = new Map<string, Set<string>>(), fresh = new Set<string>()
  let others = 0
  for (const [client, structs] of doc.store.clients) {
    const from = has.get(client) ?? 0
    // from the end: usually only the last few are new
    for (let i = structs.length - 1; i >= 0; i--) {
      const s = structs[i]
      if (s.id.clock + s.length <= from) break
      if (!(s instanceof Y.Item) || s.deleted) continue
      const path = pathOf(doc, s)
      if (!path) continue
      const [root, id, part, sub] = path
      if (root !== 'things') {
        others++
        continue
      }
      let set = changed.get(id)
      if (!set) changed.set(id, (set = new Set()))
      if (path.length === 2) fresh.add(id)
      else if (part === 'props') set.add(sub ?? '')
      else if (part === 'photos' || part === 'photo') set.add('photos')
      else if (part === 'deletedAt' || part === 'mergedInto') set.add('')
    }
  }
  const out: Unsent[] = []
  for (const [id, parts] of changed) {
    const t = getThing(doc, id)
    if (!t) continue
    const kind = kindOf(t), props = t.get('props') as Y.Map<YProp> | undefined
    const what = new Set<string>()
    if (t.get('deletedAt')) what.add(t.get('mergedInto') ? 'Zusammengeführt' : 'Gelöscht')
    else {
      if (fresh.has(id)) what.add('Neu')
      for (const part of parts) {
        if (part === 'photos') what.add('Profilbild')
        const p = props?.get(part)
        if (!p) continue
        // a connection's own sentence says these, a fact's text those
        if ((kind === KIND.link && ['from', 'to', 'category', 'dir'].includes(String(p.get('key'))) && fresh.has(id)) || (kind === KIND.fact && p.get('key') !== 'text')) continue
        const name = fieldName(kind, p) ?? 'Weitere Angaben', value = p.get('deletedAt') ? '' : valueOf(doc, p)
        // a new one starts with empty fields
        if (!value && fresh.has(id)) continue
        what.add(p.get('deletedAt') ? `${name} entfernt` : value && name !== 'Weitere Angaben' ? `${name}: ${value.length > 300 ? `${value.slice(0, 300)}…` : value}` : name)
      }
      if (!what.size) what.add('Angaben')
    }
    out.push({ id, title: titleOf(doc, id, t), kind: KINDS[kind] ?? '', what: [...what], n: Math.max(1, what.size - (fresh.has(id) && what.size > 1 ? 1 : 0)) })
  }
  if (others && !out.length) out.push({ id: 'others', title: 'Vorschläge und Einstellungen', kind: '', what: [], n: 1 })
  return out
}

export const countUnsent = (list: Unsent[]) => list.reduce((sum, x) => sum + x.n, 0)
