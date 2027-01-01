import type * as Y from 'yjs'
import { notes, recipes } from './documents'
import { eventPeople, isFullDate, liveEvents, splitWhen, startsAt } from './events'
import { idsIn, liveFacts } from './facts'
import { addressSpot } from './geoPeople'
import { takenAt, sortTime } from './media'
import { noted } from './mediaFilter'
import { labelsOn } from './mediaLabels'
import { mentionedBy } from './mentions'
import { displayName, fixedAddresses, linksOf, liveThings, propsOf } from './ops'
import type { Taken } from './pileUnits'
import { categoriesOf, linkedPlace, livePlaces, placeTitle } from './places'
import { KIND, type YThing } from './schema'
import { eventsOfTask, liveTasks, responsibleFor } from './tasks'

/*
 * Everything that is no file, and the notes, as the stacks of the grid (piles.ts) need it. The server that works them out knows
 * nothing of the address book, so it is told with the question.
 */

const label = (doc: Y.Doc, t: YThing) => categoriesOf(doc, t).map((c) => `label:${c.id}`)
const on = (ids: Iterable<string>) => [...new Set(ids)].map((id) => `on:${id}`)
/** Its day is only known when somebody wrote all of it. */
const dayKnown = (when: string) => isFullDate(splitWhen(when).date)
/** What has no date of its own: when it was added says nothing about it. */
const undated = (t: YThing) => ({ at: (t.get('createdAt') as number | undefined) ?? 0, day: false, dateless: true })

/** `things`: each entry, of a recipe only what it is, as the server knows all files; `linked`: what belongs to which event. */
export function pileThings(doc: Y.Doc): { things: Taken[]; linked: Map<string, string[]> } {
  const things: Taken[] = [], linked = new Map<string, string[]>()
  const events = new Set(liveEvents(doc).map((e) => e.id))
  const put = (event: string, id: string) => void (linked.get(event)?.push(id) ?? linked.set(event, [id]))

  for (const kind of [KIND.person, KIND.org] as const)
    for (const [id, t] of liveThings(doc, kind)) {
      const homes = fixedAddresses(t).map(([, p]) => p), spots = homes.map((p) => addressSpot(doc, p)).filter((s) => s !== 'unknown')
      const known = homes.flatMap((p) => linkedPlace(doc, p)?.id ?? [])
      things.push({ id, ...undated(t), type: kind, title: displayName(t), spot: spots.find((s) => s)?.at, tags: [...on([id, ...linksOf(doc, id).flatMap((l) => [l.from, l.to]), ...known]), ...label(doc, t)] })
    }
  for (const p of livePlaces(doc)) things.push({ id: p.id, ...undated(p.t), type: 'place', title: placeTitle(p), spot: p.geo, tags: [...on([p.id]), ...label(doc, p.t)] })
  for (const e of liveEvents(doc)) {
    const at = startsAt(e), where = propsOf(e.t, 'adr').flatMap(([, p]) => linkedPlace(doc, p)?.id ?? [])
    put(e.id, e.id)
    things.push({ id: e.id, ...(at === null ? undated(e.t) : { at, day: dayKnown(e.start || e.end) }), type: 'event', title: e.title, tags: [...on([e.id, ...(['host', 'guest'] as const).flatMap((role) => eventPeople(doc, e.t, role).map((p) => p.id)), ...where]), ...label(doc, e.t)] })
  }
  for (const x of liveTasks(doc)) {
    const at = x.due ? startsAt({ start: x.due, end: '', startApprox: '', endApprox: '' }) : null, of = eventsOfTask(doc, x.t).map((e) => e.id)
    for (const e of of) put(e, x.id)
    things.push({ id: x.id, ...(at === null ? undated(x.t) : { at, day: dayKnown(x.due) }), type: 'task', title: x.title, tags: [...on([...responsibleFor(doc, x), ...of]), ...label(doc, x.t)] })
  }
  for (const f of liveFacts(doc)) {
    const ids = idsIn(f)
    for (const id of new Set(ids)) if (events.has(id)) put(id, f.id)
    things.push({ id: f.id, at: f.at, day: true, type: 'fact', tags: [...on(ids), ...label(doc, f.t)] })
  }
  for (const [id, t] of liveThings(doc, KIND.topic)) things.push({ id, ...undated(t), type: 'topic', title: displayName(t), tags: [...on([id]), ...label(doc, t)] })
  for (const m of notes()) {
    const ids = [...m.links.flatMap((l) => l.thing || []), ...noted(doc, m), ...mentionedBy(doc, m.id)]
    for (const id of new Set(ids)) if (events.has(id)) put(id, m.id)
    things.push({ id: m.id, at: sortTime(m), day: !takenAt(m) || takenAt(m).length >= 10, type: 'note', title: m.props.title?.trim(), tags: [...on(ids), ...labelsOn(doc, m).map((l) => `label:${l.id}`)] })
  }
  for (const m of recipes()) things.push({ id: m.id, at: 0, day: false, type: 'recipe' })
  return { things, linked }
}
