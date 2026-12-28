import type * as Y from 'yjs'
import { eventPeople, eventsOnDay } from './events'
import { lookalikes } from './faceMatch'
import { isVideo, sortTime, takenAt, type Media, type Shape } from './media'
import type { Find } from './mediaFar'
import { library, want } from './mediaStore'
import { getThing, isDeleted, kindOf, resolveWho } from './ops'
import { KIND } from './schema'

const HOURS = 6 * 3_600_000
const MAX = 8

/** What was taken at about the same time. */
export const around = (m: Media): Find => ({ from: sortTime(m) - HOURS * 2, to: sortTime(m) + HOURS * 2, dated: true })

/**
 * Who may be at a spot of a picture, most likely first: whom the face looks like, those connected
 * with the picture who have no spot yet, then who was at an event that day or is on pictures taken around the same time.
 */
export function likelyOn(doc: Y.Doc, m: Media, kind: string, at?: Shape): string[] {
  const id = (thing: string) => resolveWho(doc, thing)
  const placed = new Set((isVideo(m) ? [] : m.links).filter((l) => l.shape && l.thing).map((l) => id(l.thing)))
  const out = new Set<string>()
  const add = (thing: string) => {
    const t = getThing(doc, thing)
    if (out.size < MAX && !placed.has(thing) && t && !isDeleted(t) && kindOf(t) === kind) out.add(thing)
  }
  if (at && kind === KIND.person) lookalikes(doc, m, at).slice(0, 3).forEach(add)
  for (const l of m.links) if (l.thing && !l.shape) add(id(l.thing))
  // when exactly: only with a time of day
  const taken = takenAt(m), exact = taken.length > 10
  if (taken.length < 10) return [...out]
  if (kind === KIND.person) for (const e of eventsOnDay(doc, taken.slice(0, 10))) for (const role of ['host', 'guest'] as const) for (const p of eventPeople(doc, e.t, role)) add(p.id)
  const when = sortTime(m)
  want(around(m), 'around')
  const often = new Map<string, number>()
  for (const x of library().live) {
    if (x.id === m.id || (exact ? Math.abs(sortTime(x) - when) > HOURS || takenAt(x).length <= 10 : takenAt(x).slice(0, 10) !== taken)) continue
    for (const l of x.links) if (l.thing) often.set(id(l.thing), (often.get(id(l.thing)) ?? 0) + 1)
  }
  for (const [thing] of [...often].sort((a, b) => b[1] - a[1])) add(thing)
  return [...out]
}
