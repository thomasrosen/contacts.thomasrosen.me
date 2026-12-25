import type { Item, Journey, Leg } from './journey'
import type { Media } from './media'
import { onStraight } from './sheetDraw'
import { onSheet, toWorld, type LngLat, type XY } from './sheetFit'
import { sizeOf, type Laid } from './sheetLaid'

/*
 * The pictures of maps that tell where an event took place: those photographed there, and all
 * others that show enough of it. One that is about a single day stands at that day, one about
 * several of them before all days (JourneySheet.tsx).
 */

/** Something on the map: 0 to 1 from left to right and from top to bottom. */
export type Mark = { at: XY; item: Item }
export type JourneySheet = { l: Laid; marks: Mark[]; way: { by: string; from: XY; to: XY }[] }
export type JourneySheets = { all: JourneySheet[]; days: Map<string, JourneySheet[]> }

/** A day needs this much of what is on a map to have it for itself. */
const MOSTLY = 0.8
/** What was not photographed there has to show more than one spot: the way goes over this much of it. */
const SPREAD = 0.12
const MOST = 2

export function sheetsOf(journey: Journey, laid: Laid[]): JourneySheets {
  const out: JourneySheets = { all: [], days: new Map() }
  const maps = new Set(laid.map((l) => l.m.id)), took = new Map(journey.chapters.flatMap((c) => c.items.flatMap((x) => (x.k === 'photo' && maps.has(x.m.id) ? [[x.m.id, c.date] as const] : []))))
  const found = laid.flatMap((l) => {
    const { box, area, from } = l.fit, on = onStraight(l.fit)
    const lies = (at: LngLat) => {
      const w = toWorld(at)
      return w[0] >= box[0] && w[0] <= box[2] && w[1] >= box[1] && w[1] <= box[3] && onSheet(area, from(w))
    }
    const marks = journey.chapters.map((c) => ({ date: c.date, marks: c.items.flatMap((item): Mark[] => (item.spot && !(item.k === 'photo' && maps.has(item.m.id)) && lies(item.spot) ? [{ at: on(toWorld(item.spot)), item }] : [])) }))
    const count = marks.reduce((n, c) => n + c.marks.length, 0), most = marks.reduce((a, b) => (b.marks.length > a.marks.length ? b : a), marks[0]), day = took.get(l.m.id)
    if (!count && !day) return []
    const own = !count ? day : most.marks.length >= count * MOSTLY ? most.date : undefined
    const here = marks.flatMap((c) => (own && c.date !== own ? [] : c.marks))
    if (!day && spread(here.map((x) => x.at)) < SPREAD) return []
    const way = journey.legs.filter((leg: Leg) => (!own || leg.chapter === own) && (lies(leg.from) || lies(leg.to))).map((leg) => ({ by: leg.by, from: on(toWorld(leg.from)), to: on(toWorld(leg.to)) }))
    return [{ own, there: !!day, sheet: { l, marks: here, way } }]
  })
  found.sort((a, b) => Number(b.there) - Number(a.there) || b.sheet.marks.length - a.sheet.marks.length || sizeOf(a.sheet.l) - sizeOf(b.sheet.l))
  for (const { own, sheet } of found) {
    const there = own ? (out.days.get(own) ?? []) : out.all
    if (there.length >= MOST || there.some((x) => alike(x.l, sheet.l))) continue
    there.push(sheet)
    if (own) out.days.set(own, there)
  }
  return out
}
/** What is laid on the map next to it, on a day only what is about that day. */
export const laidOn = ({ all, days }: JourneySheets, day: string | null) => [...all, ...(day ? (days.get(day) ?? []) : [...days.values()].flat())].map((x) => x.l)

function spread(points: XY[]) {
  const x = points.map((p) => p[0]), y = points.map((p) => p[1])
  return points.length ? Math.max(Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)) : 0
}
/** Two pictures of about the same map. */
function alike({ fit: { box: a } }: Laid, { fit: { box: b } }: Laid) {
  const both = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
  const of = (c: number[]) => (c[2] - c[0]) * (c[3] - c[1])
  return both / (of(a) + of(b) - both) > 0.5
}

export type Print = { at: XY; list: Media[] }
/** Photos that would lie on top of each other are one stack. `near`: how close that is, for a map of w × h. */
export function stacks(marks: Mark[], w: number, h: number, near: number): Print[] {
  const out: Print[] = []
  for (const { at, item } of marks) {
    if (item.k !== 'photo') continue
    const there = out.find((p) => Math.hypot((p.at[0] - at[0]) * w, (p.at[1] - at[1]) * h) < near)
    if (there) there.list.push(item.m)
    else out.push({ at, list: [item.m] })
  }
  return out
}
