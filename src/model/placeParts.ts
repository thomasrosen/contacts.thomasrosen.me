import type * as Y from 'yjs'
import { hasParts, type AddressParts, type AdrFacet } from './address'
import { collator, createThing, fixedAddresses, getThing, kindOf, liveThings, memoDoc } from './ops'
import { above, chainOf, liesIn, partAt, partTitle, type Part } from './placeLevels'
import { createPlace, houseOf, livePlaces, PLACE_KEYS, placeInfo, placesAt, placeTitle, whereIs, type AddressEntry, type PlaceInfo } from './places'
import { KIND } from './schema'

/*
 * The places of the address book, of every size (placeLevels.ts), and what is kept about them.
 *
 * A place is there as long as an address lies in it. It becomes a thing (kind 'place') only when
 * somebody sets something about it: a category, a position, a note. A house is then the place with
 * that address (placesAt), anything larger has `part` ("street", "locality" …) and as its `adr`
 * the part itself and what it lies in. So nothing empty is ever left behind, and nothing has to be
 * tidied away when an address changes: the address then lies in other places, and what was set
 * about the old ones stays with them, under the name they had.
 *
 * A place with a name ("Alte Post") or only a spot is no part of an address: it lies in the most
 * exact place of its own address.
 */

/** What a kept place stands for: a house, or the part it says. Undefined: a place of its own (a name, a spot). */
export function partOfPlace(p: Pick<PlaceInfo, 'parts' | 'part'>): Part | undefined {
  if (p.part) return partAt(p.part, p.parts)
  return houseOf(p.parts) ? partAt('streetAddress', p.parts) : undefined
}

const keptParts = (doc: Y.Doc) =>
  memoDoc(doc, 'keptParts', { keys: PLACE_KEYS }, () => {
    const out = new Map<string, PlaceInfo>()
    // the oldest wins, as with houses: two can only come from two devices at once
    const all = livePlaces(doc).filter((p) => p.part).sort((a, b) => Number(a.t.get('createdAt') ?? 0) - Number(b.t.get('createdAt') ?? 0))
    for (const p of all) {
      const key = partOfPlace(p)?.key
      if (key && !out.has(key)) out.set(key, p)
    }
    return out
  })

/** What is kept about a place, if anything is. */
export const keptPlace = (doc: Y.Doc, p: Part): PlaceInfo | undefined => (p.facet === 'streetAddress' ? placesAt(doc, p.parts)[0] : keptParts(doc).get(p.key))

/** The thing of a place, made now if nothing was kept about it yet. */
export function keepPlace(doc: Y.Doc, user: string, p: Part): string {
  const there = keptPlace(doc, p)
  if (there) return there.id
  if (p.facet === 'streetAddress') return createPlace(doc, user, { parts: p.parts })
  return createThing(doc, user, KIND.place, [
    { key: 'adr', value: '', extra: { ...p.parts } as Record<string, string> },
    { key: 'part', value: p.facet },
  ])
}

export type KnownPart = { part: Part; /** how many addresses lie in it */ n: number; /** the places right below it, by key */ inside: Map<string, Part>; /** places with a name or only a spot that lie right in it */ spots: PlaceInfo[] }

const filled = (parts: AddressParts) => Object.values(parts).filter(Boolean).length

/** Every place there is, by key: all that an address lies in, and those something is kept about. */
export const knownParts = (doc: Y.Doc) =>
  memoDoc(doc, 'knownParts', { keys: PLACE_KEYS }, () => {
    const out = new Map<string, KnownPart>()
    /** an address and everything it lies in; the nearest place is returned */
    const take = (parts: AddressParts, n: number): KnownPart | undefined => {
      const chain = chainOf(parts)
      chain.forEach((part, i) => {
        const k = out.get(part.key) ?? { part, n: 0, inside: new Map(), spots: [] }
        // whoever knows most about where it lies says so for all
        if (filled(part.parts) > filled(k.part.parts)) k.part = part
        k.n += n
        if (i > 0) k.inside.set(chain[i - 1].key, chain[i - 1])
        out.set(part.key, k)
      })
      return chain[0] && out.get(chain[0].key)
    }
    for (const kind of [KIND.person, KIND.org, KIND.event])
      for (const [, t] of liveThings(doc, kind))
        for (const [, prop] of fixedAddresses(t)) {
          const { parts } = whereIs(doc, prop)
          if (hasParts(parts)) take(parts, 1)
        }
    for (const p of livePlaces(doc)) {
      if (!hasParts(p.parts)) continue
      const nearest = take(p.parts, 0)
      if (nearest && !partOfPlace(p)) nearest.spots.push(p)
    }
    return out
  })

/** A place with all that anybody knows about where it lies ("Köln" alone becomes Köln in Nordrhein-Westfalen, Deutschland). */
export function fullPart(doc: Y.Doc, facet: AdrFacet, parts: AddressParts): Part | undefined {
  const p = partAt(facet, parts)
  if (!p) return undefined
  const kept = keptPlace(doc, p), known = knownParts(doc).get(p.key)?.part
  const best = [kept && partAt(facet, kept.parts), known, p].filter((x): x is Part => !!x).sort((a, b) => filled(b.parts) - filled(a.parts))[0]
  return { ...best, key: p.key }
}

/** What a place lies in, the nearest first, each as full as it is known. */
export const liesInOf = (doc: Y.Doc, p: Part): Part[] => above(p).map((a) => fullPart(doc, a.facet, a.parts) ?? a)

/** The chain of a place of its own (a name, a spot): everything its address lies in. */
export const spotLiesIn = (doc: Y.Doc, parts: AddressParts): Part[] => chainOf(parts).map((a) => fullPart(doc, a.facet, a.parts) ?? a)

export type Inside = { part?: Part; place?: PlaceInfo; title: string; n: number }
/** What lies right in a place: the next smaller places that addresses name, and places with a name. */
export function insideOf(doc: Y.Doc, p: Part): Inside[] {
  const known = knownParts(doc).get(p.key)
  if (!known) return []
  const all = knownParts(doc)
  const parts = [...known.inside.values()].map((part): Inside => ({ part: all.get(part.key)?.part ?? part, place: keptPlace(doc, part), title: partTitle(part), n: all.get(part.key)?.n ?? 0 }))
  const spots = known.spots.map((place): Inside => ({ place, title: placeTitle(place), n: 0 }))
  return [...spots, ...parts].sort((a, b) => collator.compare(a.title, b.title))
}

/** Every address of a person, organisation or event that lies in a place. */
export function addressesIn(doc: Y.Doc, p: Part): AddressEntry[] {
  const out: AddressEntry[] = []
  for (const kind of [KIND.person, KIND.org, KIND.event])
    for (const [id, t] of liveThings(doc, kind))
      for (const [propId, prop] of fixedAddresses(t)) if (liesIn(whereIs(doc, prop).parts, p)) out.push({ id, t, propId, prop })
  return out
}

/** What a thing of kind place is: the part it stands for, with all that is known about where it lies. */
export function partOfThing(doc: Y.Doc, id: string): Part | undefined {
  const t = getThing(doc, id)
  if (!t || kindOf(t) !== KIND.place) return undefined
  const part = partOfPlace(placeInfo(doc, id, t))
  return part && (fullPart(doc, part.facet, part.parts) ?? part)
}
