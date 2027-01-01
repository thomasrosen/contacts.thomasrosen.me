import type * as Y from 'yjs'
import { closest, eventAddress, eventArea, eventTime, inArea, kmBetween, photoTest, type Area, type Sight } from './eventArea'
import { addDays, allSubEvents, eventPeople, eventsAbove, isFullDate, liveEvents, splitWhen, startsAt, type EventInfo } from './events'
import type { GeoTarget, LngLat } from './geoData'
import { placeOf } from './geoPeople'
import { hasPicture, sortTime, type Media } from './media'
import { library } from './mediaStore'
import { addressTypeOf, displayName, endedBy, getThing, kindOf, propsOf, propValue, resolveWho } from './ops'
import { allPlaces, parseGeo, placeTitle, whereIs } from './places'
import { KIND, type YProp } from './schema'

/*
 * All that belongs to an event, in the order it happened: its photos, its parts, other events and
 * visited places in its time and area, notes of single days. Shown as the page of the event
 * (EventPage.tsx), next to a map with the way that was taken.
 *
 * A day ends where nothing happened for longest between evening and noon, not at midnight: what
 * goes on until two belongs to the evening before.
 */

type Base = { key: string; at: number; /** only its day is known */ allDay?: boolean; spot?: LngLat; /** how close to look at the spot, if it is not exact */ zoom?: number }
export type Item = Base & ({ k: 'photo'; m: Media; by: string } | { k: 'event'; e: EventInfo; part: boolean } | { k: 'visit'; who: string[]; prop: YProp; name: string; place?: string })
/** Photos taken one after the other at about the same spot, or one of the others. */
export type Stop = { k: 'photos'; key: string; at: number; to: number; photos: Media[]; name: string } | Exclude<Item, { k: 'photo' }>
export type Note = { propId: string; prop: YProp }
/** `date`: the day it began */
export type Chapter = { date: string; stops: Stop[]; items: Item[]; notes: Note[] }
export type Leg = { chapter: string; by: string; from: LngLat; to: LngLat }
export type Journey = {
  area?: Area
  /** what the map shows of the place itself */
  sight?: Sight
  /** the address to look up before it is known what belongs here */
  target?: GeoTarget
  /** the place the map draws in colour (GeoEntry.key) */
  focus?: string
  photos: Media[]
  /** whose photos these are, most first */
  by: string[]
  chapters: Chapter[]
  legs: Leg[]
}

/** The ways of several people on the map, most photos first. */
export const WAY_COLORS = ['#0a84ff', '#ff9f0a', '#30b157', '#bf5af2']

const HOUR = 3600_000
const pad = (n: number) => String(n).padStart(2, '0')
export const dayOf = (at: number) => {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const onDay = (date: string, hour: number) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, hour).getTime()
}

/** The day each moment belongs to; `times` in order. */
export function daySplit(times: number[]) {
  const ends = new Map<string, number>()
  /** when the day is over: in the middle of the longest pause, those at night count more */
  const endOfDay = (date: string) => {
    const known = ends.get(date)
    if (known !== undefined) return known
    const next = addDays(date, 1), from = onDay(date, 20), to = onDay(next, 12)
    const marks = [from, ...times.filter((t) => t > from && t < to), to]
    let end = from, best = -1
    for (let i = 1; i < marks.length; i++) {
      const a = marks[i - 1], b = marks[i], night = Math.max(0, Math.min(b, onDay(next, 7)) - Math.max(a, onDay(date, 23)))
      const score = b - a + 2 * night
      if (score > best) [best, end] = [score, (a + b) / 2]
    }
    ends.set(date, end)
    return end
  }
  return (at: number) => {
    const date = dayOf(at), before = addDays(date, -1)
    return at < endOfDay(before) ? before : at >= endOfDay(date) ? addDays(date, 1) : date
  }
}

const spotOf = (doc: Y.Doc, prop: YProp | undefined): Pick<Base, 'spot' | 'zoom'> => {
  if (!prop) return {}
  const { parts, geo } = whereIs(doc, prop)
  if (geo) return { spot: geo }
  const at = placeOf(parts)
  // the middle of a country is nowhere one has been
  return at && at.entry.kind !== 'country' && at.entry.kind !== 'region' ? { spot: at.entry.center, zoom: closest(at.entry.kind) } : {}
}

/** Whoever added a photo stands for who took it. `by`: only what this person has to show. */
export function journeyOf(doc: Y.Doc, event: EventInfo, by = ''): Journey {
  const { area, sight, target, focus } = eventArea(doc, event), time = eventTime(event)
  const belongs = photoTest(doc, event)
  const all = library().live.filter((m) => hasPicture(m) && belongs(m))
  const count = new Map<string, number>()
  for (const m of all) {
    const who = resolveWho(doc, m.createdBy)
    count.set(who, (count.get(who) ?? 0) + 1)
  }
  const whose = [...count].sort((a, b) => b[1] - a[1]).map(([id]) => id)
  const items: Item[] = all.flatMap((m): Item[] => {
    const who = resolveWho(doc, m.createdBy)
    return by && who !== by ? [] : [{ k: 'photo', key: m.id, at: sortTime(m), m, by: who, spot: m.props.geo ? parseGeo(m.props.geo) : undefined }]
  })

  const put = (e: EventInfo, part: boolean) => {
    const at = startsAt(e), { date, time: t } = splitWhen(e.start)
    if (at === null || !isFullDate(date)) return false
    items.push({ k: 'event', key: e.id, at, allDay: t?.h === undefined, e, part, ...spotOf(doc, propsOf(e.t, 'adr')[0]?.[1]) })
    return true
  }
  const parts = allSubEvents(doc, event.id), known = new Set([event.id, ...parts.map((e) => e.id), ...eventsAbove(doc, event).map((e) => e.id)])
  for (const e of parts) put(e, true)
  // on a journey also what else took place there, and where somebody went
  const long = !!time && time.to - time.from > 40 * HOUR
  if (long && area) {
    for (const e of liveEvents(doc)) {
      const at = startsAt(e), { spot } = spotOf(doc, eventAddress(doc, e))
      if (!known.has(e.id) && at !== null && at >= time.from && at <= time.to && spot && inArea(area, spot)) put(e, false)
    }
    const visits = new Map<string, Extract<Item, { k: 'visit' }>>()
    for (const who of new Set([...eventPeople(doc, event.t, 'guest').map((p) => p.id), resolveWho(doc, event.t.get('createdBy') as string)]))
      for (const [propId, prop] of propsOf(getThing(doc, who), 'adr')) {
        const date = String(prop.get('start') ?? '')
        if (!isFullDate(date) || addressTypeOf(doc, prop.get('label')) !== 'visit') continue
        const at = onDay(date, 0), { spot, zoom } = spotOf(doc, prop)
        if (at < time.from || at > time.to || !spot || !inArea(area, spot)) continue
        const { place, parts } = whereIs(doc, prop), name = propValue(prop).trim() || placeTitle(place ?? { name: '', parts })
        const key = `${date}|${place?.id ?? spot.join()}`, there = visits.get(key)
        if (there) there.who.push(who)
        else visits.set(key, { k: 'visit', key: propId, at, allDay: true, spot, zoom, who: [who], prop, name, place: place?.id })
      }
    items.push(...visits.values())
  }

  items.sort((a, b) => a.at - b.at)
  const day = daySplit(items.filter((x) => !x.allDay).map((x) => x.at))
  const days = new Map<string, Chapter>()
  const chapter = (date: string) => {
    if (!days.has(date)) days.set(date, { date, stops: [], items: [], notes: [] })
    return days.get(date)!
  }
  for (const x of items) chapter(x.allDay ? dayOf(x.at) : day(x.at)).items.push(x)
  for (const [propId, prop] of propsOf(event.t, 'note')) {
    const date = String(prop.get('day') ?? '')
    if (isFullDate(date)) chapter(date).notes.push({ propId, prop })
  }
  const chapters = [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
  const nameAt = placeNames(doc)
  for (const c of chapters) c.stops = stopsOf(c.items, nameAt)
  return { area, sight, target, focus, photos: items.flatMap((x) => (x.k === 'photo' ? [x.m] : [])), by: whose, chapters, legs: legsOf(chapters) }
}

/** What somebody called the spot, or a place right there. */
function placeNames(doc: Y.Doc) {
  const known = allPlaces(doc).flatMap((p) => {
    const name = p.name || p.here.filter((e) => !endedBy(String(e.prop.get('end') ?? ''))).map((e) => (kindOf(e.t) === KIND.org ? displayName(e.t) : '')).find(Boolean)
    const at = p.place?.geo ?? placeOf(p.parts)?.entry
    const spot = Array.isArray(at) ? at : at?.kind === 'house' ? at.center : undefined
    return name && spot ? [{ name, spot }] : []
  })
  return (at: LngLat) => {
    let best = '', near = 0.4
    for (const p of known) {
      if (Math.abs(p.spot[1] - at[1]) > 0.01) continue
      const km = kmBetween(p.spot, at)
      if (km < near) [best, near] = [p.name, km]
    }
    return best
  }
}

/** A pause this long, or this far away, begins a new group of photos. */
const PAUSE = 3 * HOUR, APART = 3

function stopsOf(items: Item[], nameAt: (at: LngLat) => string): Stop[] {
  const out: Stop[] = []
  /** where the last photo of the open group was taken, as far as that is known */
  let near: LngLat | undefined
  for (const x of items) {
    const open = out[out.length - 1]
    if (x.k !== 'photo') out.push(x)
    else if (open?.k === 'photos' && x.at - open.to < PAUSE && !(near && x.spot && kmBetween(near, x.spot) > APART)) {
      open.photos.push(x.m)
      open.to = x.at
      if (x.spot) {
        near = x.spot
        open.name ||= nameAt(x.spot)
      }
    } else {
      near = x.spot
      out.push({ k: 'photos', key: x.m.id, at: x.at, to: x.at, photos: [x.m], name: x.spot ? nameAt(x.spot) : '' })
    }
  }
  return out
}

/** The way everybody took, from spot to spot; what was planned for all is on everybody's way. */
function legsOf(chapters: Chapter[]): Leg[] {
  const legs: Leg[] = [], people = new Set(chapters.flatMap((c) => c.items.flatMap((x) => (x.k === 'photo' && x.spot ? [x.by] : []))))
  for (const by of people.size ? people : ['']) {
    let from: LngLat | undefined
    for (const c of chapters)
      for (const x of c.items) {
        if (!x.spot || (x.k === 'photo' && x.by !== by)) continue
        // walking around at one place is not a way
        if (from && kmBetween(from, x.spot) < 0.15) continue
        if (from) legs.push({ chapter: c.date, by, from, to: x.spot })
        from = x.spot
      }
  }
  return legs
}
