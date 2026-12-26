import type * as Y from 'yjs'
import { eventOf, eventPeople, eventPlace, eventsOf } from './events'
import { asPlace } from './factPlaces'
import { factsOf, idsIn, liveFacts, type Fact } from './facts'
import { collator, dateWithLabel, getThing, kindOf, liveThings, memoDoc, resolveWho } from './ops'
import { daysInMonth, parseDateParts } from './period'
import { KIND } from './schema'
import { fold } from './text'
import { stem, topicNames } from './topics'
import { relevance, usageLoaded } from './usage'

/*
 * The order facts are shown in. "Relevanz" asks what matters to the reader now, from what is known anyway:
 * - when the fact is about: soon, or going on
 * - what such facts and events that are close name: other facts about the same come along ("Narnia")
 * - who takes part in an event that is close, most of all where a fact names two of them
 * - whose birthday is close: what they wish for and like
 * - how much the reader has to do with who and what is in it, and a little how new it is
 * Everything that is the same for all facts is worked out once and kept until something changes.
 */

export type FactSort = { by: 'relevant' | 'created' | 'changed' | 'text'; desc: boolean }

const DAY = 86_400_000
/** The first and the last moment of a stored date; without a year the next time it comes round. */
function spanOf(s: string, now: number): [number, number] | null {
  const { y, m, d } = parseDateParts(s)
  if (!y && !(m && d)) return null
  const year = y ?? new Date(now).getFullYear()
  const ends = (x: number): [number, number] => [new Date(x, (m ?? 1) - 1, d ?? 1).getTime(), new Date(x, (m ?? 12) - 1, (d ?? daysInMonth(m ?? 12, x)) + 1).getTime()]
  return y || ends(year)[1] > now ? ends(year) : ends(year + 1)
}
/** 1: now, 0: far away. The shorter the time that is meant, the more it says. */
function closeness(start: string, end: string, now: number, days = 30): number {
  const a = start ? spanOf(start, now) : null, b = end ? spanOf(end, now) : null
  // "seit 2021" says nothing about now, "bis März" is close when that is over
  const from = a?.[0] ?? b?.[0], to = b?.[1] ?? (a && a[0] > now ? a[1] : undefined)
  if (from === undefined || to === undefined) return 0
  const wide = Math.max(0.3, 1 / (1 + (to - from) / DAY / 180))
  if (now < from) return wide * Math.exp((now - from) / DAY / days)
  return now < to ? wide : 0.5 * Math.exp((to - now) / DAY / 7)
}

type Soon = { people: Set<string>; near: number }
type Now = { at: number; events: Soon[]; /** things and places that matter now */ things: Map<string, number>; bond: (id: string) => number; birthday: (id: string) => number }

/** The events somebody has in the next weeks, and what their titles and places name. */
function soonFor(doc: Y.Doc, who: string, at: number, things?: Map<string, number>): Soon[] {
  return eventsOf(doc, who).flatMap(({ event: e }) => {
    const near = closeness(e.start.slice(0, 10), (e.end || e.start).slice(0, 10), at, 14)
    if (near < 0.05) return []
    const t = getThing(doc, e.id)!
    if (things) {
      const up = (id: string) => id && things.set(id, Math.max(things.get(id) ?? 0, near))
      up(resolveWho(doc, eventPlace(t)))
      const words = new Set(eventOf(e.id, t).title.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem))
      if (words.size) for (const [id, topic] of liveThings(doc, KIND.topic)) if (topicNames(topic).some((n) => fold(n).split(/[ -]/).every((w) => words.has(stem(w))))) up(id)
    }
    return [{ near, people: new Set((['host', 'guest'] as const).flatMap((r) => eventPeople(doc, t, r).map((p) => p.id))) }]
  })
}

function nowOf(doc: Y.Doc, me: string): Now {
  const today = new Date(), name = `factNow:${me}:${today.toDateString()}:${usageLoaded()}`
  return memoDoc(doc, name, { keys: ['text', 'about', 'mention', 'date', 'host', 'guest', 'adr', 'title', 'label'] }, () => {
    const at = today.getTime(), things = new Map<string, number>()
    const events = soonFor(doc, me, at, things)
    for (const f of liveFacts(doc)) {
      const near = closeness(f.start, f.end, at)
      if (near > 0.1) for (const id of idsIn(f)) if (kindOf(getThing(doc, id)) !== KIND.person) things.set(id, Math.max(things.get(id) ?? 0, near * 0.7))
    }
    const keep = (of: (id: string) => number) => {
      const known = new Map<string, number>()
      return (id: string) => {
        if (!known.has(id)) known.set(id, of(id))
        return known.get(id)!
      }
    }
    return {
      at,
      events,
      things,
      bond: keep((id) => ((n) => n / (n + 30))(relevance(doc, id, me))),
      birthday: keep((id) => {
        const { m, d } = parseDateParts(String(dateWithLabel(getThing(doc, id), 'Geburtstag')?.[1].get('value') ?? ''))
        const day = m && d ? `--${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : ''
        return day ? closeness(day, day, at, 14) : 0
      }),
    }
  })
}

/** Facts in the order one asked for; `page`: whose page they stand on, that they name it says nothing there. */
export function sortFacts(doc: Y.Doc, facts: Fact[], { by, desc }: FactSort, me: string, page = ''): Fact[] {
  let out: Fact[]
  if (by === 'created') out = [...facts].sort((a, b) => b.at - a.at)
  else if (by === 'changed') out = [...facts].sort((a, b) => (b.changed?.at ?? b.at) - (a.changed?.at ?? a.at))
  else if (by === 'text') out = [...facts].sort((a, b) => collator.compare(b.text, a.text))
  else {
    const now = nowOf(doc, me), events = page && page !== me ? [...now.events, ...soonFor(doc, page, now.at)] : now.events
    const score = (f: Fact) => {
      const ids = [...new Set(idsIn(f))], max = (of: (id: string) => number, list = ids) => Math.max(0, ...list.map(of))
      const met = Math.max(0, ...events.map((e) => {
        const n = ids.filter((id) => e.people.has(id)), who = n.length > 1 ? 2.5 : n.some((id) => id !== me) ? 1.2 : 0
        return e.near * (who && f.stance === 'avoid' ? who + 0.5 : who)
      }))
      const gift = f.stance === 'wish' ? 2 : f.stance === 'like' ? 1 : 0
      return (
        3 * closeness(f.start, f.end, now.at) +
        2 * max((id) => now.things.get(id) ?? 0) +
        met +
        (gift && gift * max(now.birthday, f.about)) +
        max(now.bond, ids.filter((id) => id !== page && id !== me)) +
        // whoever is only mentioned counts less
        (page && f.about.includes(page) ? 0.3 : 0) +
        (f.stance === 'wish' || f.stance === 'avoid' ? 0.2 : 0) +
        0.5 * Math.exp((f.at - now.at) / DAY / 14)
      )
    }
    out = facts.map((f) => ({ f, n: score(f) })).sort((a, b) => b.n - a.n || b.f.at - a.f.at).map(({ f }) => f)
  }
  return desc ? out : out.reverse()
}

/** The facts that name all of `on`: the page of one, or of a couple. */
export const sortedFactsOf = (doc: Y.Doc, on: string[], sort: FactSort, me: string) => {
  const [id, ...others] = on.map((x) => asPlace(doc, x))
  return sortFacts(doc, factsOf(doc, id).filter((f) => others.every((x) => idsIn(f).includes(x))), sort, me, id)
}
