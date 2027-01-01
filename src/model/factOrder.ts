import type * as Y from 'yjs'
import { asPlace } from './factPlaces'
import type { Reading } from './factRead'
import { knownNames } from './factNames'
import { factsOf, idsIn, liveFacts, type Fact } from './facts'
import type { GridSort } from './gridOrder'
import { likelyPeople, matters, soonOf } from './matters'
import { collator, getThing, kindOf } from './ops'
import { KIND } from './schema'
import { fold } from './text'

/*
 * The order facts are shown in. "Relevanz" is the one of all lists (matters.ts): when the fact is about, how much
 * everybody and everything it names matters now, and how new it is. Only facts have this besides:
 * - who takes part in an event that is close, most of all where a fact names two of them
 * - whose birthday is close: what they wish for and like
 */

export type FactSort = { by: 'relevant' | 'created' | 'changed' | 'text'; desc: boolean }

/** How relevant each fact is now; `page`: whose page they stand on, that they name it says nothing there. */
export function factScore(doc: Y.Doc, me: string, page = ''): (f: Fact) => number {
  const now = matters(doc, me), events = page && page !== me ? [...now.events, ...soonOf(doc, page, now.at)] : now.events
  return (f) => {
    const ids = [...new Set(idsIn(f))]
    const met = Math.max(0, ...events.map((e) => {
      const n = ids.filter((id) => e.people.has(id)), who = n.length > 1 ? 2.5 : n.some((id) => id !== me) ? 1.2 : 0
      return e.near * (who && f.stance === 'avoid' ? who + 0.5 : who)
    }))
    const gift = f.stance === 'wish' ? 2 : f.stance === 'like' ? 1 : 0
    return (
      now.fact(f, page) +
      met +
      (gift && gift * Math.max(0, ...f.about.map(now.birthday))) +
      // whoever is only mentioned counts less
      (page && f.about.includes(page) ? 0.3 : 0) +
      (f.stance === 'wish' || f.stance === 'avoid' ? 0.2 : 0)
    )
  }
}

/** The same order in the views that list everything (gridOrder.ts). */
export const gridSortOf = ({ by, desc }: FactSort): GridSort => ({ by: ({ relevant: 'relevant', created: 'created', changed: 'updated', text: 'name' } as const)[by], desc })

/** Facts in the order one asked for; `page`: whose page they stand on. */
export function sortFacts(doc: Y.Doc, facts: Fact[], { by, desc }: FactSort, me: string, page = ''): Fact[] {
  let out: Fact[]
  if (by === 'created') out = [...facts].sort((a, b) => b.at - a.at)
  else if (by === 'changed') out = [...facts].sort((a, b) => (b.changed?.at ?? b.at) - (a.changed?.at ?? a.at))
  else if (by === 'text') out = [...facts].sort((a, b) => collator.compare(b.text, a.text))
  else {
    const score = factScore(doc, me, page)
    out = facts.map((f) => ({ f, n: score(f) })).sort((a, b) => b.n - a.n || b.f.at - a.f.at).map(({ f }) => f)
  }
  return desc ? out : out.reverse()
}

/** The facts that name all of `on`: the page of one, or of a couple. */
export const sortedFactsOf = (doc: Y.Doc, on: string[], sort: FactSort, me: string) => {
  const [id, ...others] = on.map((x) => asPlace(doc, x))
  return sortFacts(doc, factsOf(doc, id).filter((f) => others.every((x) => idsIn(f).includes(x))), sort, me, id)
}

/** Who may be meant by words, the most likely first: those of that name or relation, then whom the last facts were about, then family. */
export function likelyFor(doc: Y.Doc, user: string, words: string, r: Reading, max = 5): string[] {
  const out = new Set<string>()
  for (const m of r.mentions) if (m.words === words) for (const id of [...(m.id ? [m.id] : []), ...(m.maybe ?? [])]) out.add(id)
  const same = knownNames(doc).find((k) => k.person && fold(k.name) === fold(words))
  for (const id of same?.ids ?? []) out.add(id)
  for (const f of liveFacts(doc)) {
    if (out.size >= max) break
    for (const id of f.about) if (kindOf(getThing(doc, id)) === KIND.person) out.add(id)
  }
  if (out.size < max) for (const id of likelyPeople(doc, user, max, out)) out.add(id)
  return [...out].slice(0, max)
}
