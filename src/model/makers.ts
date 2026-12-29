import { hasPicture, sortTime, takenAt, type Media } from './media'
import { COLOR_LABELS, labelIds } from './mediaLabels'
import { isShot } from './screenshots'

/*
 * Who probably took a photo or filmed a video, learned from those of which somebody said so (`madeBy`)
 * or said that it was somebody else (`notBy`). Nothing of it is stored: every answer makes all other
 * guesses better at once. It is only arithmetic, and only ever a question (`askedMakers`, media.ts).
 *
 * - The camera counts most. Several people have the same model and everybody gets a new one now and then,
 *   so what was said about it counts by how near in time it was (`steep`: who has it now, `flat`: how far
 *   what is known reaches). Two of the same model are told apart by the number the camera gives its files.
 * - A selfie: whoever is on it probably took it. That says whose camera it is before anybody was asked.
 * - Who is on it: hardly anybody is on the photos of their own camera at the back, and everybody takes
 *   photos of other people.
 * - How it was taken: shape, lens, flash, kind of file and name, and what is on it (inside, nature, portrait ...).
 *
 * Runs everywhere: in the page while all photos are in memory, else in this browser's server
 * (mediaFind.ts), and for the API (src/api/actions).
 */

/** What counts of a photo; short, because there can be hundreds of thousands. */
export type MakerTraits = {
  id: string
  /** when: sorts them */
  at: number
  /** days since 1970; missing: nobody knows when */
  day?: number
  /** make and model; '' without */
  cam: string
  /** the number of the very camera */
  serial?: string
  /** "img_", 389: cameras count their files */
  series?: string
  n?: number
  /** which side of a phone; missing: nobody knows */
  side?: 'front' | 'back'
  /** everybody and everything on it */
  on: string[]
  /** only those with a head on it */
  heads: string[]
  /** how it was taken */
  style: string[]
  made?: string[]
  not?: string[]
  maybe?: string[]
  /** a screenshot or saved from somewhere: it says nothing, and nothing is learned from it */
  mute?: boolean
}

/** `camera`: whose camera it is. `selfie`: they are on it. `look`: everything else. `added`: they only added it. */
export type MakerWhy = 'camera' | 'selfie' | 'look' | 'added'
export type MakerGuess = { id: string; at: number; by: string[]; /** 0 to 1 */ sure: number; why: MakerWhy; cam: string; /** so many others they took with that camera */ like: number }
/** Those with the same answer, the newest first. */
export type MakerGroup = Omit<MakerGuess, 'id' | 'at' | 'sure'> & { ids: string[]; /** when the first and the last were taken */ from: number; to: number }
/** What a server that knows nothing of the address book is asked with; `now`: who somebody merged is by now. */
export type MakersOf = { now?: [string, string][] }

const DAY = 86_400_000
/** In several languages: phones write the name of the lens in theirs. */
const FRONT = /front|vorder|vorne|selfie|truedepth|avant|anterior|delantera|frontal/i
const SERIES = /^([a-z]{2,4}_?)(\d{4,5})(?!\d|_)/i

/** "iPhone 13 Pro"; '' where the file says nothing. */
export const cameraName = (m: Pick<Media, 'props'>) => {
  const { make = '', model = '' } = m.props.camera ?? {}
  return model && (make && !model.toLowerCase().startsWith(make.toLowerCase()) && !/^iphone|^ipad/i.test(model) ? `${make} ${model}` : model)
}

/** Which app or camera gives such names. */
function naming(name: string) {
  if (/-WA\d|whatsapp/i.test(name)) return 'whatsapp'
  if (/^signal/i.test(name)) return 'signal'
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(name)) return 'uuid'
  const [, begins] = /^([a-z]{2,4})[_-]?\d{4}/i.exec(name) ?? []
  return begins?.toLowerCase() ?? (/^\d{8}_/.test(name) ? 'date' : 'other')
}

function styleOf(m: Media, side: MakerTraits['side']): string[] {
  const { camera: c = {} } = m.props, out: string[] = [`name:${naming(m.name)}`, `type:${m.mime.split('/').pop()}`], mm = c.focal35
  if (m.w && m.h) {
    const long = Math.max(m.w, m.h) / Math.min(m.w, m.h)
    out.push(`shape:${m.w > m.h ? 'wide' : m.w < m.h ? 'tall' : 'square'}${long < 1.1 ? 1 : long < 1.4 ? 4 : long < 1.6 ? 3 : long < 1.9 ? 16 : 20}`)
  }
  if (side) out.push(`side:${side}`)
  if (mm) out.push(`lens:${mm < 20 ? 'ultrawide' : mm < 40 ? 'wide' : mm < 65 ? 'normal' : 'tele'}`)
  if (c.flash) out.push('flash')
  for (const id of labelIds(m).keys()) if (!COLOR_LABELS.has(id)) out.push(`label:${id}`)
  return out
}

/** undefined: nobody is asked about it. */
export function traitsOf(m: Media): MakerTraits | undefined {
  const { camera, madeBy, notBy, maybeBy, source, comment } = m.props
  if (!hasPicture(m) || m.deletedAt || m.purged || comment) return undefined
  const mute = !!source || isShot(m), day = takenAt(m).length >= 10 ? Math.floor(sortTime(m) / DAY) : undefined
  // nothing to learn and nothing to ask
  if (mute && !maybeBy?.length) return undefined
  const [, series, n] = SERIES.exec(m.name) ?? [], side = camera?.lens ? (FRONT.test(camera.lens) ? 'front' : 'back') : undefined
  const things = m.links.filter((l) => l.thing)
  return {
    id: m.id,
    at: sortTime(m),
    ...(day === undefined ? {} : { day }),
    cam: cameraName(m),
    ...(camera?.serial ? { serial: camera.serial } : {}),
    ...(n ? { series: series.toLowerCase(), n: Number(n) } : {}),
    ...(side ? { side } : {}),
    on: [...new Set(things.map((l) => l.thing))],
    heads: [...new Set(things.filter((l) => l.shape?.t === 'circle').map((l) => l.thing))],
    style: styleOf(m, side),
    ...(madeBy?.length ? { made: madeBy } : {}),
    ...(notBy?.length ? { not: notBy } : {}),
    ...(maybeBy?.length && !madeBy?.length ? { maybe: maybeBy } : {}),
    ...(mute ? { mute } : {}),
  }
}

/** From this on somebody is asked. */
export const ASK = 0.6
/** How little is known when nothing is: what a guess has to stand out against. */
const DOUBT = 0.1
/** What a selfie says about whose camera it is, compared with somebody saying so. */
const SELFIE = 0.35
/** How they look is only good enough by itself when it was learned from so many. */
const ENOUGH = 20
/** Days between two that count as far apart when nobody knows when one was taken, and up to which the camera's numbers are compared. */
const UNDATED = 365, COUNTED = 30

const steep = (days: number) => (1 + days / 30) ** -3
const flat = (days: number) => 1 / (1 + days / 30)
const between = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x))

/** What is known of a camera on one day: somebody's (`much` above 0) or not (below). */
type Known = { day?: number; who: string; much: number; count: number; serial?: string; numbers: Map<string, number[]> }
/** The same place on one card holds ten photos of one afternoon: they say hardly more than one. */
const weight = (k: Known) => k.much * (k.count <= 1 ? k.count : 1 + Math.log(k.count))
/** Who has the camera (`now`), and how much is known about that (`reach`). */
type Votes = Map<string, { now: number; reach: number }>

/** 1: could be the same camera by its numbers, or nobody can tell. */
function sameCounter(t: MakerTraits, k: Known, days: number) {
  const all = t.n !== undefined && t.series !== undefined && k.numbers.get(t.series)
  if (!all) return 1
  // they begin anew after 9999
  const off = Math.min(...all.map((n) => Math.min(Math.abs(n - t.n!), 10_000 - Math.abs(n - t.n!))))
  return off <= 100 + 150 * days ? 1.5 : 0.1
}

function votesFor(t: MakerTraits, all: Known[]): Votes {
  const out: Votes = new Map()
  for (const k of all) {
    if (t.serial && k.serial && t.serial !== k.serial) continue
    let days = t.day === undefined || k.day === undefined ? UNDATED : Math.abs(t.day - k.day), much = weight(k)
    if (t.serial && t.serial === k.serial) days /= 10
    else if (days <= COUNTED) much *= sameCounter(t, k, days)
    const v = out.get(k.who) ?? { now: 0, reach: 0 }
    v.now += much * steep(days)
    v.reach += much * flat(days)
    out.set(k.who, v)
  }
  return out
}

/** How often something is there among all, and among those of one person. */
type Seen = { n: number; of: Map<string, number> }
const count = (s: Seen, things: string[]) => {
  s.n++
  for (const x of things) s.of.set(x, (s.of.get(x) ?? 0) + 1)
}
type Maker = Seen & { /** those taken with that side of the phone, how many of them they are on, and on how many of others that somebody said are not theirs */ sides: Record<'front' | 'back' | 'none', [n: number, on: number, not: number]>; cams: Map<string, number> }

/** How much more often it is there with them than with all; near 1 while little is known. */
function ratio(maker: Seen, all: Seen, what: string) {
  const usual = ((all.of.get(what) ?? 0) + 1) / (all.n + 2)
  return between(((maker.of.get(what) ?? 0) + 10 * usual) / (maker.n + 10) / usual, 1 / 3, 3)
}
const nobody = (): Maker => ({ n: 0, of: new Map(), sides: { front: [0, 0, 0], back: [0, 0, 0], none: [0, 0, 0] }, cams: new Map() })
const NOBODY = nobody()

/** Everybody who may have taken one of these, the newest first; of each photo at most one guess. */
export function guessMakers(list: MakerTraits[], now: Map<string, string> = new Map()): MakerGuess[] {
  const who = (ids: string[] = []) => (now.size ? [...new Set(ids.map((id) => now.get(id) ?? id))] : ids)
  const all: Seen = { n: 0, of: new Map() }, makers = new Map<string, Maker>(), cameras = new Map<string, Map<string, Known>>()
  let said = 0
  const learn = (t: MakerTraits, id: string, much: number, share: number) => {
    if (!t.cam) return
    const of = cameras.get(t.cam) ?? cameras.set(t.cam, new Map()).get(t.cam)!, key = [t.day, id, much, t.serial].join(' ')
    const k = of.get(key) ?? of.set(key, { day: t.day, who: id, much, count: 0, serial: t.serial, numbers: new Map() }).get(key)!
    k.count += share
    if (t.series === undefined || t.n === undefined) return
    const numbers = k.numbers.get(t.series) ?? k.numbers.set(t.series, []).get(t.series)!
    if (numbers.length < 40) numbers.push(t.n)
  }
  const makerOf = (id: string) => makers.get(id) ?? makers.set(id, nobody()).get(id)!
  const traits = (t: MakerTraits) => [...t.style, ...who(t.on).map((x) => `on:${x}`)]
  for (const t of list) {
    if (t.mute) continue
    const features = traits(t), made = who(t.made), not = who(t.not).filter((x) => !made.includes(x))
    count(all, features)
    for (const id of not) {
      // it can still be their camera, which somebody else held
      if (t.side !== 'front' && who(t.on).includes(id)) makerOf(id).sides[t.side ?? 'none'][2]++
      else learn(t, id, -1, 1)
    }
    if (!made.length) {
      const heads = t.side === 'front' ? who(t.heads) : []
      for (const id of heads) if (!not.includes(id)) learn(t, id, SELFIE, 1 / heads.length)
      continue
    }
    said++
    for (const id of made) {
      const maker = makerOf(id), side = maker.sides[t.side ?? 'none']
      count(maker, features)
      side[0]++
      if (t.on.length && who(t.on).includes(id)) side[1]++
      maker.cams.set(t.cam, (maker.cams.get(t.cam) ?? 0) + 1)
      learn(t, id, 1, 1 / made.length)
    }
  }

  const known = new Map([...cameras].map(([cam, of]) => [cam, [...of.values()]])), votes = new Map<string, Votes>(), out: MakerGuess[] = []
  /**
   * How likely somebody who is on a photo took it themselves with their own camera: put it down or turned it
   * round. Mostly somebody else held it. What was said about others like this decides, however many photos
   * of other things they have taken: three times yes and nothing against it is enough to ask.
   */
  const byThemselves = (t: MakerTraits, id: string, on: string[]) => {
    if (t.side === 'front' || !on.includes(id)) return 1
    const [, yes, no] = (makers.get(id) ?? NOBODY).sides[t.side ?? 'none']
    return (yes + (t.side ? 0.2 : 1.3)) / (yes + no + 2)
  }
  /** How well it fits what is known of them, apart from the camera; 1: neither nor. */
  const fits = (t: MakerTraits, id: string, on: string[]) => {
    const maker = makers.get(id) ?? NOBODY, isOn = on.includes(id), [n, own] = maker.sides.front
    let self = 1
    if (t.side === 'front') self = isOn ? between((own + 6) / (n + 10) / 0.3, 0.3, 3) : t.heads.length ? 0.6 : 1
    if (!maker.n) return self
    let style = 0, others = 0
    for (const s of t.style) style += Math.log(ratio(maker, all, s))
    for (const x of on) if (x !== id) others += Math.log(ratio(maker, all, `on:${x}`))
    // much of it says the same twice
    return self * between(Math.exp(style * 0.5 + others * 0.7), 1 / 8, 8)
  }
  for (const t of list) {
    if (t.made?.length) continue
    const not = who(t.not), maybe = who(t.maybe).filter((x) => !not.includes(x)), on = who(t.on)
    let best: MakerGuess | undefined
    if (!t.mute) {
      const of = known.get(t.cam) ?? [], key = [t.cam, t.day, t.serial, t.series, t.n === undefined ? '' : t.n >> 4].join('|')
      const v = votes.get(key) ?? votes.set(key, votesFor(t, of)).get(key)!
      const mine = [...v].filter(([id, x]) => x.now > 0 && x.reach > 0 && !not.includes(id))
      const sum = mine.reduce((s, [, x]) => s + x.now, 0), reached = mine.reduce((s, [, x]) => s + x.reach, 0), reach = reached / (reached + DOUBT)
      const camera = new Map(mine.map(([id, x]) => [id, (reach * x.now) / sum]))
      let total = 1 - reach, most = 0
      for (const id of new Set([...camera.keys(), ...makers.keys(), ...maybe])) {
        if (not.includes(id)) continue
        const maker = makers.get(id), byCamera = camera.get(id) ?? 0, usual = (1 - reach) * ((maker && maker.n >= ENOUGH ? (0.3 * maker.n) / said : 0) + (maybe.includes(id) ? 0.3 : 0))
        const alone = byThemselves(t, id, on), much = (byCamera + usual) * alone * fits(t, id, on)
        // else somebody nobody knows had their camera
        total += much + (byCamera + usual) * (1 - alone)
        if (much <= most) continue
        most = much
        best = { id: t.id, at: t.at, by: [id], sure: much, why: t.side === 'front' && on.includes(id) ? 'selfie' : byCamera > usual ? 'camera' : maybe.includes(id) && usual ? 'added' : 'look', cam: t.cam, like: maker?.cams.get(t.cam) ?? 0 }
      }
      if (best) best.sure = most / total
    }
    if (best && best.sure >= ASK) out.push(best)
    else if (maybe.length) out.push({ id: t.id, at: t.at, by: maybe, sure: best && maybe.length === 1 && best.by[0] === maybe[0] ? best.sure : 0.5, why: 'added', cam: t.cam, like: 0 })
  }
  return out.sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1))
}

/** Those that are one question: the same person, for the same reason, with the same camera. The newest first. */
export function makerGroups(guesses: MakerGuess[]): MakerGroup[] {
  const by = new Map<string, MakerGroup>()
  for (const { id, at, by: who, why, cam, like } of guesses) {
    const key = [who.join(' '), why, cam].join('|'), g = by.get(key)
    if (!g) by.set(key, { by: who, why, cam, like, ids: [id], from: at, to: at })
    else {
      g.ids.push(id)
      g.from = Math.min(g.from, at)
      g.to = Math.max(g.to, at)
    }
  }
  return [...by.values()]
}

const kept = new WeakMap<Media, { traits?: MakerTraits }>()
/** The same for entries that are in memory anyway. */
export function guessMakersOf(list: Iterable<Media>, now?: Map<string, string>): MakerGuess[] {
  const all: MakerTraits[] = []
  for (const m of list) {
    let k = kept.get(m)
    if (!k) kept.set(m, (k = { traits: traitsOf(m) }))
    if (k.traits) all.push(k.traits)
  }
  return guessMakers(all, now)
}
