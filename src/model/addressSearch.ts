import type * as Y from 'yjs'
import { addressText, hasParts, matchesFacet, partsOf, textMentions, type AddressParts, type AdrFacet, type AdrPartKey } from './address'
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
