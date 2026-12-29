import type * as Y from 'yjs'
import { partsOf, type AdrFacet } from './address'
import { addProp, getThing, liveThings, propsOf, propValue, setProp, softDeleteThing } from './ops'
import { liesIn, NAMED_BY, partKey, partTitle, type Part } from './placeLevels'
import { keptPlace, knownParts, partOfPlace, type KnownPart } from './placeParts'
import { livePlaces, type PlaceInfo } from './places'
import { KIND } from './schema'
import { copySources } from './sources'
import { distance, fold } from './text'

/*
 * Tidying places up (placeParts.ts). Two things can be left over, and both are only ever suggested:
 *
 * - Two spellings of probably the same place ("Koeln" and "Köln" in the same country, "Gartenweg"
 *   and "Garten-Weg" in the same town). Merging keeps one spelling: every address in the other one
 *   is rewritten, and what was kept about it (categories, notes, position) moves over.
 * - A place something is kept about that no address lies in any more.
 */

/** Levels whose names are words somebody can spell in two ways. Houses and postcodes differ by a digit and mean it. */
const WORDS: AdrFacet[] = ['street', 'neighbourhood', 'sublocality', 'cityDistrict', 'locality', 'county', 'region']
/** What two spellings must share to be compared at all: the town for what lies in one, else the country. */
const around = ({ facet, parts }: Part) => (['street', 'neighbourhood', 'sublocality', 'cityDistrict'].includes(facet) ? partKey('locality', parts) : partKey('country', parts)) ?? ''
/** A name without what people write differently: umlauts, hyphens, spaces, "Straße". */
const loose = (name: string) =>
  fold(name)
    .replace(/strasse|str\.?(?=$|[\s-])/g, 'str')
    .replace(/([aou])e/g, '$1')
    .replace(/[^\p{L}\p{N}]/gu, '')
/** Without what many streets end in: "Bergstraße" and "Burgstraße" are two streets, their difference is half the name. */
const stem = (name: string) => name.replace(/(str|weg|platz|allee|gasse|ring|damm|ufer)$/, '')
/** The same but for hyphens and umlauts, or one letter apart in a name long enough for that to be a typo. */
const alike = (a: string, b: string) => a === b || (Math.min(stem(a).length, stem(b).length) >= 7 && a.replace(/\D/g, '') === b.replace(/\D/g, '') && distance(a, b) === 1)

export type Twins = { key: string; /** the spelling more addresses use */ keep: KnownPart; other: KnownPart }
/** Places that are probably the same one, written in two ways. */
export function placeTwins(doc: Y.Doc): Twins[] {
  const groups = new Map<string, { k: KnownPart; name: string }[]>()
  for (const k of knownParts(doc).values()) {
    if (!WORDS.includes(k.part.facet)) continue
    const at = `${k.part.facet}|${around(k.part)}`
    groups.set(at, [...(groups.get(at) ?? []), { k, name: loose(partTitle(k.part)) }])
  }
  const out: Twins[] = []
  for (const all of groups.values())
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        if (!all[i].name || !alike(all[i].name, all[j].name)) continue
        const [keep, other] = [all[i].k, all[j].k].sort((a, b) => b.n - a.n || (a.part.key < b.part.key ? -1 : 1))
        out.push({ key: [keep.part.key, other.part.key].sort().join('~'), keep, other })
      }
  return out
}

/** Places something is kept about that no address lies in any more, and nothing else either. */
export function lonelyPlaces(doc: Y.Doc): PlaceInfo[] {
  const known = knownParts(doc)
  return livePlaces(doc).filter((p) => {
    const part = !p.name && partOfPlace(p), k = part ? known.get(part.key) : undefined
    return !!part && (!k || (!k.n && !k.inside.size && !k.spots.length))
  })
}

/** How many addresses a merge would rewrite. */
export const addressesToMove = (doc: Y.Doc, from: Part) => moving(doc, from).length
function moving(doc: Y.Doc, from: Part, but?: string) {
  const out: { t: NonNullable<ReturnType<typeof getThing>>; propId: string }[] = []
  for (const kind of [KIND.person, KIND.org, KIND.event, KIND.place])
    for (const [id, t] of liveThings(doc, kind)) if (id !== but) for (const [propId, prop] of propsOf(t, 'adr')) if (liesIn(partsOf(prop), from)) out.push({ t, propId })
  return out
}

/**
 * Makes two spellings one place: every address in `from` is written like `into` from now on, and what
 * was kept about `from` goes to `into`. Returns how many addresses changed.
 */
export function mergePlaces(doc: Y.Doc, user: string, from: Part, into: Part): number {
  if (from.facet !== into.facet || from.key === into.key) return 0
  let n = 0
  doc.transact(() => {
    const old = keptPlace(doc, from), stays = keptPlace(doc, into)
    // with nothing kept about the other spelling yet, what was kept simply moves with its address
    const all = moving(doc, from, stays ? old?.id : undefined)
    for (const { t, propId } of all) for (const k of NAMED_BY[from.facet]) setProp(doc, user, t, propId, k, into.parts[k] ?? '')
    n = all.length - (old && !stays ? 1 : 0)
    if (!old || !stays) return
    const has = (key: string, value: string) => propsOf(stays.t, key).some(([, p]) => propValue(p) === value)
    for (const [, p] of propsOf(old.t)) {
      const key = String(p.get('key')), value = propValue(p)
      if (!['orgCategory', 'note', 'geo'].includes(key) || !value.trim() || has(key, value) || (key === 'geo' && propsOf(stays.t, 'geo').length)) continue
      const extra = Object.fromEntries(['start', 'end', 'rough'].flatMap((k) => (p.get(k) ? [[k, String(p.get(k))]] : [])))
      const made = addProp(doc, user, stays.t, key, { value, text: key === 'note', extra })
      copySources(p, propsOf(stays.t).find(([x]) => x === made)![1])
    }
    softDeleteThing(doc, user, old.id)
    // whoever names the old one (a fact, a photo) means the other from now on
    old.t.set('mergedInto', stays.id)
  })
  return n
}
