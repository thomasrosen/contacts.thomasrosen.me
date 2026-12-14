import type * as Y from 'yjs'
import { addressText, hasParts, matchesFacet, partsOf, textMentions, type AddressParts, type AdrFacet, type AdrPartKey } from './address'
import { describe, partsAround, type PlaceHit } from './geocode'
import { liveThings, memoDoc, propsOf, propValue } from './ops'
import type { YProp, YThing } from './schema'

export type AddressMatch = { id: string; t: YThing; propId: string; prop: YProp }

/**
 * Everyone with an address that shares the facet (e.g. the same street in the same town).
 * `exact`: addresses with parts that match. `text`: addresses only stored as text that mention it.
 */
export function addressMatches(doc: Y.Doc, facet: AdrFacet, wanted: AddressParts) {
  const exact: AddressMatch[] = [], text: AddressMatch[] = []
  for (const [id, t] of liveThings(doc))
    for (const [propId, prop] of propsOf(t, 'adr')) {
      const parts = partsOf(prop)
      if (hasParts(parts)) {
        if (matchesFacet(facet, wanted, parts)) exact.push({ id, t, propId, prop })
      } else if (textMentions(facet, wanted, propValue(prop))) text.push({ id, t, propId, prop })
    }
  return { exact, text }
}

/** Ids of everyone sharing the facet (each once). */
export const addressMatchIds = (doc: Y.Doc, facet: AdrFacet, wanted: AddressParts) => {
  const { exact, text } = addressMatches(doc, facet, wanted)
  return [...new Set([...exact, ...text].map((m) => m.id))]
}

/** Values of one address part used anywhere in the address book (suggestions), most used first. */
export function usedPartValues(doc: Y.Doc, key: AdrPartKey) {
  return memoDoc(doc, 'adrParts:' + key, { keys: ['adr'] }, () => countPartValues(doc, key))
}

function countPartValues(doc: Y.Doc, key: AdrPartKey) {
  const count = new Map<string, number>()
  for (const [, t] of liveThings(doc))
    for (const [, p] of propsOf(t, 'adr')) {
      const v = ((p.get(key) as string) ?? '').trim()
      if (v) count.set(v, (count.get(v) ?? 0) + 1)
    }
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de')).map(([v]) => v)
}

export const matchText = (m: AddressMatch) => addressText(propValue(m.prop), partsOf(m.prop))

/**
 * Suggestions from addresses already in the book: a value that starts with (or contains) what is
 * typed, with the coarser parts that came with it ("Endenich" → Bonn, Nordrhein-Westfalen …).
 */
export function bookHits(doc: Y.Doc, field: AdrPartKey | 'name', query: string, limit = 5): PlaceHit[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const hits: (PlaceHit & { rank: number })[] = []
  const seen = new Set<string>()
  for (const [, t] of liveThings(doc))
    for (const [, p] of propsOf(t, 'adr')) {
      const parts = partsOf(p)
      const value = (field === 'name' ? propValue(p) : (parts[field] ?? '')).trim()
      const at = value.toLowerCase().indexOf(q)
      if (at < 0 || value.toLowerCase() === q) continue
      const around = partsAround(field, parts)
      const detail = describe(around, field === 'name' ? [] : [field])
      const key = `${value}|${detail}`.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      hits.push({ key: `book:${key}`, value, detail, parts: around, name: field === 'name' ? value : undefined, source: 'book', rank: at === 0 ? 0 : 1 })
    }
  return hits.sort((a, b) => a.rank - b.rank || a.value.localeCompare(b.value, 'de')).slice(0, limit)
}
