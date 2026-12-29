import type * as Y from 'yjs'
import { displayName, getThing, kindOf, personSubInfo } from './ops'
import { textOf } from './filter'
import { orgSubInfo } from './orgTree'
import { categoriesOf } from './places'
import { KIND } from './schema'
import { fold } from './text'

/*
 * The search within one list of a page ("Verbindungen"): words, and what its entries have in common. Of
 * the same kind either is enough, of several kinds each has to fit.
 */

/** Something an entry has and others may have too. `of`: its kind, e.g. a label. */
export type Facet = { key: string; label: string; of: string; emoji?: string; color?: string; thing?: string }
export type About = { text: string; facets: Facet[] }

const same = (a: Facet, b: Facet) => a.of === b.of && a.key === b.key
const fits = (x: About, words: string[], chosen: Facet[]) => {
  const text = fold(x.text)
  return words.every((w) => text.includes(w)) && [...new Set(chosen.map((c) => c.of))].every((of) => chosen.some((c) => c.of === of && x.facets.some((f) => same(f, c))))
}
const wordsOf = (text: string) => fold(text).split(/\s+/).filter(Boolean)

/** Which of them the search leaves, by where they stand. */
export function findIn(list: About[], text: string, chosen: Facet[]): number[] {
  const words = wordsOf(text)
  return list.flatMap((x, i) => (fits(x, words, chosen) ? [i] : []))
}

/** What it can be narrowed down by further: what some of those that are left have, but not all. Most common first. */
export function facetsIn(list: About[], text: string, chosen: Facet[]): (Facet & { n: number })[] {
  const words = wordsOf(text), out: (Facet & { n: number })[] = []
  for (const of of new Set(list.flatMap((x) => x.facets.map((f) => f.of)))) {
    const left = list.filter((x) => fits(x, words, chosen.filter((c) => c.of !== of))), by = new Map<string, Facet & { n: number }>()
    for (const x of left) for (const key of new Set(x.facets.filter((f) => f.of === of).map((f) => f.key))) {
      const f = x.facets.find((y) => y.of === of && y.key === key)!
      by.set(key, { ...f, n: (by.get(key)?.n ?? 0) + 1 })
    }
    out.push(...[...by.values()].filter((f) => f.n < left.length && !chosen.some((c) => same(c, f))).sort((a, b) => b.n - a.n))
  }
  return out
}

/** What a person or organisation is found by: names, contact details, places, notes, and its labels. */
export function aboutThing(doc: Y.Doc, id: string): About {
  const t = getThing(doc, id)
  if (!t) return { text: '', facets: [] }
  return {
    text: [...textOf(doc, t), kindOf(t) === KIND.org ? orgSubInfo(doc, id, t) : personSubInfo(doc, id, t)].join('\n'),
    facets: categoriesOf(doc, t).map((c) => ({ of: 'labels', key: c.id, label: c.label, emoji: c.emoji })),
  }
}
/** Somebody a list says something about. */
export const aboutName = (doc: Y.Doc, id: string): Facet => ({ of: 'who', key: id, label: displayName(getThing(doc, id)), thing: id })
