import { number, tr } from '../i18n'
import type * as Y from 'yjs'
import { eventOf, eventPeople, eventsAbove } from './events'
import { isFamily, kinName, kinText } from './kinship'
import { isDocument, type Media } from './media'
import { stays, type Counts } from './mediaFar'
import { categoryOf, collator, dateVal, displayName, getThing, isDeleted, kindOf, linkApprox, linkEnded, linksBetween, linksOf, liveThings, memoDoc, resolveWho, type Link } from './ops'
import { periodRange } from './period'
import { KIND } from './schema'

/*
 * What people have in common without being connected themselves: organisations they are in at the
 * same time, photos that show both, events both were at. Orders the connections of a person and
 * gives the list "Relevante Personen" (people they are not connected with).
 */

export type Together = { orgs: string[]; photos: number; events: number }
/** One number for all of it: every organisation, photo and event counts the same. */
export const togetherCount = (x: Together | undefined) => (x ? x.orgs.length + x.photos + x.events : 0)

export const otherEnd = (l: Link, id: string) => (l.from === id ? l.to : l.from)

/** Whether two connections can have held at the same time; unknown dates never rule it out. */
function overlap(a: Link, b: Link) {
  const [x, y] = [a, b].map((l) => periodRange(dateVal(l.t, 'start'), dateVal(l.t, 'end'), linkApprox(l)))
  return x[0] <= y[1] && y[0] <= x[1]
}

/** The organisations and events shared with others: other person → ids. */
function inDocument(doc: Y.Doc, id: string) {
  return memoDoc(doc, `together:${id}`, { links: true, keys: ['date', 'host', 'guest', 'partOf'] }, () => {
    const orgs = new Map<string, Set<string>>(), events = new Map<string, Set<string>>()
    const add = (map: Map<string, Set<string>>, other: string, what: string) => {
      if (other !== id) map.set(other, (map.get(other) ?? new Set()).add(what))
    }
    for (const mine of linksOf(doc, id)) {
      const org = otherEnd(mine, id)
      if (kindOf(getThing(doc, org)) !== KIND.org) continue
      for (const l of linksOf(doc, org)) {
        const other = otherEnd(l, org)
        if (kindOf(getThing(doc, other)) === KIND.person && overlap(mine, l)) add(orgs, other, org)
      }
    }
    for (const [eid, t] of liveThings(doc, KIND.event)) {
      const people = new Set((['host', 'guest'] as const).flatMap((role) => eventPeople(doc, t, role).map((p) => p.id)))
      if (!people.has(id)) continue
      // an event and its parts are one
      const whole = eventsAbove(doc, eventOf(eid, t)).at(-1)?.id ?? eid
      for (const other of people) if (kindOf(getThing(doc, other)) === KIND.person) add(events, other, whole)
    }
    return { orgs, events }
  })
}

/** Everyone a person has something in common with; `media`: the pictures they are on. `far`: who is on them how often, as the database says when not all are in memory (useAlsoOn, mediaMany.ts). */
export function togetherWith(doc: Y.Doc, id: string, media: Media[], far?: Counts): Map<string, Together> {
  const { orgs, events } = inDocument(doc, id)
  const out = new Map<string, Together>()
  const of = (other: string) => {
    let x = out.get(other)
    if (!x) out.set(other, (x = { orgs: [], photos: 0, events: 0 }))
    return x
  }
  for (const [other, ids] of orgs) of(other).orgs = [...ids]
  for (const [other, ids] of events) of(other).events = ids.size
  const seen = (other: string, n: number) => {
    const t = getThing(doc, other)
    if (other !== id && kindOf(t) === KIND.person && !isDeleted(t)) of(other).photos += n
  }
  for (const [other, n] of far ?? []) seen(resolveWho(doc, other), n)
  for (const m of media) if (!isDocument(m) && !(far && !stays(m))) for (const other of new Set(m.links.map((l) => resolveWho(doc, l.thing)))) seen(other, 1)
  return out
}

const FAMILY_TYPES = ['parent', 'child', 'sibling', 'relative']
/** A couple now, then family, then everybody else. */
function closeness(doc: Y.Doc, id: string, other: string) {
  const links = linksBetween(doc, id, other).map((l) => ({ l, type: categoryOf(doc, l.category).type }))
  if (links.some(({ l, type }) => type === 'couple' && !linkEnded(l))) return 0
  return links.some(({ type }) => type && FAMILY_TYPES.includes(type)) || isFamily(doc, id, other) ? 1 : 2
}

/** Whom a person has most to do with first: couple, family, then by how much they have in common. The same much: 0. */
export function byTogether(doc: Y.Doc, id: string, all: Map<string, Together>, others: string[]) {
  const rank = new Map(others.map((x) => [x, { close: closeness(doc, id, x), n: togetherCount(all.get(x)) }]))
  return (a: string, b: string) => rank.get(a)!.close - rank.get(b)!.close || rank.get(b)!.n - rank.get(a)!.n
}

/** People a person has something in common with but no connection to, those with the most first. */
export function relevantPeople(doc: Y.Doc, id: string, media: Media[], far?: Counts): { id: string; together: Together }[] {
  const all = togetherWith(doc, id, media, far)
  const connected = new Set(linksOf(doc, id).map((l) => otherEnd(l, id)))
  const ids = [...all.keys()].filter((x) => !connected.has(x))
  const order = byTogether(doc, id, all, ids)
  const name = (x: string) => displayName(getThing(doc, x))
  return ids.sort((a, b) => order(a, b) || collator.compare(name(a), name(b))).map((x) => ({ id: x, together: all.get(x)! }))
}

/** A list that comes most relevant first, the way it was asked for. */
export function sortPeople<T>(list: T[], { by, desc }: { by: 'relevant' | 'name'; desc: boolean }, name: (x: T) => string): T[] {
  const sorted = by === 'name' ? list.map((x) => ({ x, name: name(x) })).sort((a, b) => collator.compare(a.name, b.name)).map(({ x }) => x) : [...list]
  return desc === (by === 'relevant') ? sorted : sorted.reverse()
}

/** Why somebody is listed: "Onkel/Tante · Volt Berlin · 3 Fotos · 1 Termin"; several organisations are only counted. */
export const togetherText = (doc: Y.Doc, id: string, other: string, { orgs, photos, events }: Together) =>
  [kinText(kinName(doc, other, id) ?? ''), orgs.length === 1 ? displayName(getThing(doc, orgs[0])) : !!orgs.length && tr('together.n-orgs', { n: orgs.length }), !!photos && tr('together.n-photos', { n: number(photos) }), !!events && tr('together.n-events', { n: number(events) })].filter(Boolean).join(' · ')
