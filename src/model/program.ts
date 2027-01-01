import type * as Y from 'yjs'
import { addressLines, linesToText, partsOf } from './address'
import { eventAddress } from './eventTime'
import { endOf, mainEventOf, momentOf, type EventInfo } from './events'
import { propValue } from './ops'
import { linkedPlace, placeTitle } from './places'
import type { YProp } from './schema'

/*
 * The parts of an event as its program. How they are shown follows from how many take place at the same
 * time (src/components/Program.tsx): one after the other on a line, up to three side by side like a day in the
 * calendar, more of them in rows along the hours, as those can grow as far as they like.
 *
 * They are only told apart by place where something is on at several places at once (`split`); what is for
 * everybody stands across all of them.
 */

export type ProgramView = 'line' | 'columns' | 'rows'
/** In minutes since 1970, as the clocks show it there. `open`: when it ends isn't known. */
export type Part = { e: EventInfo; from: number; to: number; open: boolean; place: string }
/** A time without a pause in which the parts overlap. `lanes`: parts at the same place at the same time each have one of their own. */
export type Stretch = { from: number; to: number; split: boolean; across: number; places: { name: string; lanes: Part[][] }[] }
export type Program = { view: ProgramView; /** what stands above the others: it goes on beside most of them; where there are hours, also what has none or only holds other parts together */ beside: EventInfo[]; stretches: Stretch[] }

/** More than these side by side can't be read on a phone. */
const COLUMNS = 3
const HOUR = 60, DAY = 24 * HOUR
const minutes = (moment: string) => Date.parse(`${moment}Z`) / 60_000

/** What a part calls its place, next to that of the main event: a room there is only named by itself. */
function nameOf(doc: Y.Doc, prop: YProp | undefined, main = ''): string {
  if (!prop) return main
  const parts = partsOf(prop), room = parts.extended?.trim() ?? ''
  const name = propValue(prop).trim().split('\n')[0] || (linkedPlace(doc, prop)?.name ?? '') || linesToText(addressLines({ ...parts, extended: undefined }).slice(0, 1))
  if (!room) return name || main
  return !name || name === main ? room : `${name}, ${room}`
}
/** Where a part is: its own place, else that of the event it belongs to. `''`: not known. */
export const partPlace = (doc: Y.Doc, e: EventInfo, main: EventInfo) => {
  const at = eventAddress(doc, main), all = at && (propValue(at).trim().split('\n')[0] || placeTitle({ name: linkedPlace(doc, at)?.name ?? '', parts: partsOf(at) }))
  return nameOf(doc, eventAddress(doc, e), all)
}

const touch = (a: Part, b: Part) => a.from < b.to && b.from < a.to

/** The parts of one day. `main`: the event they all belong to. */
export function programOf(doc: Y.Doc, events: EventInfo[], main: EventInfo): Program {
  // what only holds others together would stand beside each of them
  const holds = new Set(events.map((e) => mainEventOf(doc, e)?.id)), whole: EventInfo[] = []
  let parts = events.flatMap((e): Part[] => {
    const start = momentOf(e.start), end = momentOf(endOf(e)), from = minutes(start), to = end ? minutes(end) : NaN
    if (!start || holds.has(e.id) || to - from >= DAY) return (whole.push(e), [])
    return [{ e, from, to: to > from ? to : from, open: !(to > from), place: partPlace(doc, e, main) }]
  })
  // without an end: an hour, but never into what comes next
  for (const p of parts) if (p.open) p.to = Math.min(p.from + HOUR, ...parts.map((x) => x.from).filter((x) => x > p.from))
  parts.sort((a, b) => a.from - b.from || a.to - b.to)
  // an exhibition that is open all day would set apart everything that is for all
  const length = Math.max(...parts.map((p) => p.to)) - Math.min(...parts.map((p) => p.from)), here = partPlace(doc, main, main)
  const along = parts.filter((p) => p.to - p.from > length * 0.7 && p.place !== here && parts.filter((x) => x !== p && touch(x, p)).length > 2 && parts.some((x) => x.place === here && touch(x, p)))
  parts = parts.filter((p) => !along.includes(p))

  const found: Part[][] = []
  let until = -Infinity
  for (const p of parts) {
    if (p.from < until) found[found.length - 1].push(p)
    else found.push([p])
    until = Math.max(until, p.to)
  }
  const order = [...new Set(parts.map((p) => p.place))].sort((a, b) => Number(b === here) - Number(a === here))
  const stretches = found.map((list): Stretch => {
    const places = order.flatMap((name) => {
      const lanes: Part[][] = []
      for (const p of list.filter((x) => x.place === name)) {
        const free = lanes.find((l) => l[l.length - 1].to <= p.from)
        if (free) free.push(p)
        else lanes.push([p])
      }
      return lanes.length ? [{ name, lanes }] : []
    })
    return { from: list[0].from, to: Math.max(...list.map((p) => p.to)), split: places.length > 1, across: places.reduce((n, p) => n + p.lanes.length, 0), places }
  })
  const most = Math.max(1, ...stretches.map((s) => s.across))
  const view = most === 1 ? 'line' : most <= COLUMNS ? 'columns' : 'rows'
  return { view, beside: [...(view === 'line' ? [] : whole), ...along.map((p) => p.e)], stretches }
}
