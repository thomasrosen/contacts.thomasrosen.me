import type * as Y from 'yjs'
import { eventPeople, eventsOnDay } from './events'
import { sortTime, takenAt, type Media } from './media'
import { library } from './mediaStore'
import { getThing, isDeleted, kindOf, resolveWho } from './ops'
import { KIND } from './schema'

const HOURS = 6 * 3_600_000
const MAX = 8

/**
 * Who may be at a spot of a picture, most likely first: those connected with it who have no spot
 * yet, then who was at an event that day or is on pictures taken around the same time.
 */
export function likelyOn(doc: Y.Doc, m: Media, kind: string = KIND.person): string[] {
  const id = (thing: string) => resolveWho(doc, thing)
  const placed = new Set(m.links.filter((l) => l.shape && l.thing).map((l) => id(l.thing)))
  const out = new Set<string>()
  const add = (thing: string) => {
    const t = getThing(doc, thing)
    if (out.size < MAX && !placed.has(thing) && t && !isDeleted(t) && kindOf(t) === kind) out.add(thing)
  }
  for (const l of m.links) if (l.thing && !l.shape) add(id(l.thing))
  // when exactly: only with a time of day
  const taken = takenAt(m), exact = taken.length > 10
  if (taken.length < 10) return [...out]
  if (kind === KIND.person) for (const e of eventsOnDay(doc, taken.slice(0, 10))) for (const role of ['host', 'guest'] as const) for (const p of eventPeople(doc, e.t, role)) add(p.id)
  const at = sortTime(m), often = new Map<string, number>()
  for (const x of library().live) {
    if (x.id === m.id || (exact ? Math.abs(sortTime(x) - at) > HOURS || takenAt(x).length <= 10 : takenAt(x).slice(0, 10) !== taken)) continue
    for (const l of x.links) if (l.thing) often.set(id(l.thing), (often.get(id(l.thing)) ?? 0) + 1)
  }
  for (const [thing] of [...often].sort((a, b) => b[1] - a[1])) add(thing)
  return [...out]
}
