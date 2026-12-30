import type * as Y from 'yjs'
import { areaWords } from './areaNames'
import { areasIn } from './areas/list'
import { countryCodeOf } from './address'
import { factPlaceNames, placeCalled } from './factPlaces'
import type { Files, Inside, Node, SearchIndex } from './searchIndex'
import { alikeness, searchIndex } from './searchIndex'
import { all, readFormal, type Query } from './searchLanguage'
import { readSearch, type Known, type Understood } from './searchRules'
import { runSearch, searchTest, type RunOptions, type World } from './searchRun'
import { labelWords } from './mediaLabels'
import { liveCategories } from './ops'
import { orgCategories } from './places'
import type { SpecialDay } from './specialDays'
import { dayText } from './specialDays'
import { fold } from './text'
import type { Token } from './token'
import { monthOf } from './events'
import { textsOf } from './words'

/*
 * What the search knows of the address book it searches: the names in it, the files of the library and
 * the map on this device, and which things are left by the filter. Runs on the server too, there
 * without files and map (a device says what it has with `giveDevice`, searchHere.ts).
 */

type Device = { files: () => Files; inside: Inside; world: World }
let device: Device | undefined
export const giveDevice = (d: Device) => void (device = d)

/** Everything there is, as it is now. */
export const indexNow = (doc: Y.Doc, files?: Files) => searchIndex(doc, files ?? device?.files())
export const onDevice = (): RunOptions => (device ? { inside: device.inside, world: device.world } : {})

// ---------------------------------------------------------------- names

const kept = new WeakMap<SearchIndex, Known>()
/** Names as the rules ask for them. */
export function knownNames(doc: Y.Doc, ix: SearchIndex): Known {
  const before = kept.get(ix)
  if (before) return before
  const who = new Set<string>(), places = new Set(factPlaceNames(doc).map((p) => fold(p.name))), labels = new Set<string>()
  for (const n of ix.nodes) {
    if (n.kind === 'person' || n.kind === 'org' || n.kind === 'event' || n.kind === 'topic') for (const x of n.names) who.add(x)
    if (n.kind === 'place') for (const x of n.names) places.add(x)
  }
  for (const c of orgCategories(doc)) for (const x of [c.label, ...Object.values(textsOf(doc, c.name))]) labels.add(fold(x))
  const relations = new Map<string, string>()
  for (const c of liveCategories(doc))
    for (const [name, label] of [[c.name, c.label], [c.namePast, c.labelPast]])
      if (name) for (const way of [label, ...Object.values(textsOf(doc, name))]) {
        const x = fold(way).trim(), bare = x.replace(/^(?:ist|war|is|was) (?:ein |eine |a |an )?/, '')
        // "kennt", "Freund:in von"
        for (const y of [x, bare, bare.replace(/:in\b/, ''), bare.replace(/:in\b/, 'in')]) if (y && !relations.has(y)) relations.set(y, name)
      }
  /** The longest beginning of the words that is one of the names. */
  const longest = (names: Set<string>, also?: (x: string) => boolean) => {
    let list: string[] | undefined
    return (words: string[], begun: boolean) => {
      for (let n = words.length; n > 0; n--) {
        const x = words.slice(0, n).join(' ')
        if (names.has(x) || also?.(x)) return n
        if (begun && n === words.length && x.length > 1 && (list ??= [...names]).some((y) => y.startsWith(x))) return n
      }
      // typed in a hurry
      const [first] = words
      return first && first.length > 3 && (list ??= [...names]).some((y) => Math.abs(y.length - first.length) < 3 && alikeness(first, y) > 0) ? 1 : 0
    }
  }
  const known: Known = { who: longest(who), place: longest(places, (x) => x.length > 3 && !!(countryCodeOf(x) || placeCalled(doc, x))), label: longest(labels), area: longest(new Set(areasIn(doc).flatMap((a) => areaWords(doc, a)))), relations }
  kept.set(ix, known)
  return known
}

/** What somebody typed, understood with the names of this address book. */
export const understand = (doc: Y.Doc, text: string, ix = indexNow(doc), today?: Date): Understood => readSearch(text, knownNames(doc, ix), today)

// ---------------------------------------------------------------- the filter

/** What was typed without the formal version, as words. */
const wordsOf = (text: string): Query | null => {
  const words = text.split(/\s+/).filter(Boolean)
  return words.length ? all(words.map((word) => ({ word }))) : null
}
/** What the chips of the search and what is being typed ask for together; null: nothing of the kind. */
export function asked(doc: Y.Doc, tokens: Token[], query = ''): Query | null {
  const parts = tokens.flatMap((t) => (t.k === 'text' ? (wordsOf(t.id) ?? []) : t.k === 'query' ? (readFormal(t.id) ?? wordsOf(t.id) ?? []) : []))
  const typed = query.trim() ? understand(doc, query).q : null
  const both = [...parts, ...(typed ? [typed] : [])]
  return both.length ? all(both) : null
}

const found = new WeakMap<SearchIndex, Map<string, Set<string>>>()
/** The ids of everything these leave (files: `media:…`); null: they ask for nothing. */
export function matching(doc: Y.Doc, tokens: Token[], query = '', files?: Files): Set<string> | null {
  const q = asked(doc, tokens, query)
  if (!q) return null
  const ix = indexNow(doc, files), key = JSON.stringify([q, device?.world.me]), sets = found.get(ix) ?? new Map<string, Set<string>>()
  let ids = sets.get(key)
  if (!ids) {
    ids = new Set(runSearch(doc, ix, q, { ...onDevice(), strict: true }).map((h) => ix.nodes[h.i].id))
    if (sets.size > 20) sets.clear()
    sets.set(key, ids)
    found.set(ix, sets)
  }
  return ids
}

/** The same for days of any year, which are not in the index. */
export function matchingDays(doc: Y.Doc, tokens: Token[], query: string, days: SpecialDay[]): SpecialDay[] {
  const q = asked(doc, tokens, query)
  if (!q || !days.length) return days
  const ix = indexNow(doc), fits = searchTest(doc, ix, q, { ...onDevice(), strict: true })
  return days.filter((d) => {
    const node: Node = { id: d.id, kind: 'day', names: [], text: fold([d.title, dayText(doc, d.what), monthOf(d)].join(' \n')), next: d.who.flatMap((id) => (ix.at.has(id) ? [ix.at.get(id)!, 1] : [])), day: { start: d.start, kind: d.kind, who: d.who, title: d.title, what: d.what } }
    return fits(node, -1)
  })
}
/** Other words a label is found by begin like this. */
export const labelsLike = (doc: Y.Doc, q: string) => orgCategories(doc).filter((c) => labelWords(doc, c).some((w) => w.startsWith(q)))
