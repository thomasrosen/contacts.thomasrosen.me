import type * as Y from 'yjs'
import { tr } from '../i18n'
import { eventPeople, eventsAbove, liveEvents } from './events'
import { idsIn, liveFacts } from './facts'
import type { GraphAnchor } from './graphAnchors'
import { isDocument, type Media } from './media'
import { kindOf } from './ops'
import { getRoots, KIND } from './schema'

/**
 * What people went through together pulls them together in the graph, without being drawn: the same
 * event, the same fact, the same document, the same photo. Compared to a connection (1) each counts
 * little, and more the more often it happened, but never more than one connection.
 */
export const TOGETHER_WEIGHT = { event: 0.35, fact: 0.3, document: 0.25, photo: 0.2 }
type Kind = keyof typeof TOGETHER_WEIGHT
/** However often: never more than a connection. */
const MOST = 1
/** A picture of a whole year at school says little about who belongs together. */
export const CROWD = 12
/** So many groups at most, the strongest: each is one more thing the layout has to hold. */
const GROUPS = 400

/** The same people, however often and wherever they were together, are one group. `media`: the photos and files the device knows. */
export function togetherAnchors(doc: Y.Doc, people: Set<string>, media: Media[]): GraphAnchor[] {
  const { things } = getRoots(doc)
  const isPerson = new Map<string, boolean>()
  const person = (id: string) => {
    if (!isPerson.has(id)) isPerson.set(id, people.has(id) && kindOf(things.get(id)) === KIND.person)
    return isPerson.get(id)!
  }
  const groups = new Map<string, { members: string[]; n: Partial<Record<Kind, number>>; label: string }>()
  const add = (kind: Kind, ids: string[], label = '') => {
    const members = [...new Set(ids)].filter(person).sort()
    if (members.length < 2 || members.length > CROWD) return
    const key = members.join(',')
    const g = groups.get(key) ?? { members, n: {}, label: '' }
    g.n[kind] = (g.n[kind] ?? 0) + 1
    g.label ||= label
    groups.set(key, g)
  }
  // an event and its parts are one
  const whole = new Map<string, { title: string; ids: string[] }>()
  for (const e of liveEvents(doc)) {
    const top = eventsAbove(doc, e).at(-1) ?? e
    const w = whole.get(top.id) ?? { title: top.title, ids: [] }
    for (const role of ['host', 'guest'] as const) for (const p of eventPeople(doc, e.t, role)) w.ids.push(p.id)
    whole.set(top.id, w)
  }
  for (const w of whole.values()) add('event', w.ids, w.title)
  for (const f of liveFacts(doc)) add('fact', idsIn(f))
  for (const m of media) if (!m.deletedAt && !m.props.fact) add(isDocument(m) ? 'document' : 'photo', m.links.map((l) => l.thing))
  return [...groups.entries()]
    .map(([key, g]) => ({
      id: 'with:' + key,
      label: g.label || tr('graph.together-name'),
      weight: Math.min(MOST, Math.round((Object.entries(g.n) as [Kind, number][]).reduce((s, [kind, n]) => s + TOGETHER_WEIGHT[kind] * (1 + Math.log(n)), 0) * 100) / 100),
      members: g.members,
    }))
    .sort((a, b) => b.weight - a.weight || (a.id < b.id ? -1 : 1))
    .slice(0, GROUPS)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
}
