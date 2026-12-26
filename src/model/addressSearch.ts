import { locale, tr } from '../i18n'
import type * as Y from 'yjs'
import { addressText, hasParts, matchesFacet, partsOf, textMentions, type AddressParts, type AdrFacet, type AdrPartKey } from './address'
import { describe, partsAround, type PlaceHit } from './geocode'
import { NODE_KINDS } from './filter'
import { kindOf, liveThings, memoDoc, propsOf, propValue, val } from './ops'
import { livePlaces, orgAddress, partsText, whereIs } from './places'
import { KIND, type YProp, type YThing } from './schema'
import { fold } from './text'

export type AddressMatch = { id: string; t: YThing; propId: string; prop: YProp }

/**
 * Everyone with an address that shares the facet (e.g. the same street in the same town).
 * `exact`: addresses with parts that match. `text`: addresses only stored as text that mention it.
 * `kinds`: people and organisations, or e.g. events there.
 */
export function addressMatches(doc: Y.Doc, facet: AdrFacet, wanted: AddressParts, kinds: string[] = NODE_KINDS) {
  const exact: AddressMatch[] = [], text: AddressMatch[] = []
  for (const [id, t] of liveThings(doc)) {
    if (!kinds.includes(kindOf(t))) continue
    for (const [propId, prop] of propsOf(t, 'adr')) {
      const { parts } = whereIs(doc, prop)
      if (hasParts(parts)) {
        if (matchesFacet(facet, wanted, parts)) exact.push({ id, t, propId, prop })
      } else if (textMentions(facet, wanted, propValue(prop))) text.push({ id, t, propId, prop })
    }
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
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], locale)).map(([v]) => v)
}

export const matchText = (doc: Y.Doc, m: AddressMatch) => addressText(propValue(m.prop), whereIs(doc, m.prop).parts)

/** Edit distance, for small typos ("Endenisch" → Endenich). */
function distance(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}

/** 0 starts with what is typed, 1 contains it, 2 close to it (a typo), -1 no match or already equal. */
function matchRank(value: string, query: string) {
  const v = fold(value), q = fold(query)
  if (!v || v === q) return -1
  if (v.startsWith(q)) return 0
  if (v.includes(q)) return 1
  if (q.length >= 4) {
    const allowed = q.length >= 7 ? 2 : 1
    if (distance(v.slice(0, q.length), q) <= allowed || distance(v, q) <= allowed) return 2
  }
  return -1
}

/**
 * Suggestions from addresses already in the book: a value that starts with (or contains) what is
 * typed, with the coarser parts that came with it ("Endenich" → Bonn, Nordrhein-Westfalen …).
 */
export function bookHits(doc: Y.Doc, field: AdrPartKey | 'name', query: string, things: { orgs?: boolean; places?: boolean } = {}, limit = 5): PlaceHit[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const hits: (PlaceHit & { rank: number })[] = []
  const seen = new Set<string>()
  // organisations and places by their own name, also when it is typed in full
  const add = (id: string, value: string, parts: AddressParts, detail: string) => {
    const rank = fold(value) === fold(q) ? 0 : matchRank(value, q)
    if (rank < 0) return
    seen.add(`${value}|${describe(parts, [])}`.toLowerCase())
    hits.push({ key: `thing:${id}`, value, detail, parts, name: value, source: 'book', thing: id, rank })
  }
  if (field === 'name' && things.orgs)
    for (const [id, t] of liveThings(doc, KIND.org)) {
      const adr = orgAddress(t), parts = adr ? whereIs(doc, adr).parts : {}
      add(id, val(t, 'name').trim(), parts, partsText(parts) || tr('common.org'))
    }
  if (field === 'name' && things.places) for (const p of livePlaces(doc)) if (p.name) add(p.id, p.name, p.parts, partsText(p.parts) || tr('common.no-address'))
  for (const [, t] of liveThings(doc))
    for (const [, p] of propsOf(t, 'adr')) {
      const parts = partsOf(p)
      const value = (field === 'name' ? propValue(p) : (parts[field] ?? '')).trim()
      const rank = matchRank(value, q)
      if (rank < 0) continue
      const around = partsAround(field, parts)
      const detail = describe(around, field === 'name' ? [] : [field])
      const key = `${value}|${detail}`.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      hits.push({ key: `book:${key}`, value, detail, parts: around, name: field === 'name' ? value : undefined, source: 'book', rank })
    }
  return hits.sort((a, b) => a.rank - b.rank || Number(!!b.thing) - Number(!!a.thing) || a.value.localeCompare(b.value, locale)).slice(0, limit)
}
