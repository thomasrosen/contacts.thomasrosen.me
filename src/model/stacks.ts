import { differ, wordsOf } from './bits'
import { isPicture, TAKEN, type Media, type MediaDate, type MediaPatch } from './media'
import { labelIds } from './mediaLabels'
import { stays } from './mediaFar'
import { NO_PRINT } from './photoPrint'

/*
 * Photos that look like one stack: the same picture more than once (RAW and JPEG, copies, other colours or
 * sizes) and several tries in a row. Each stays an entry of its own. No stack is stored anywhere, only on
 * each photo what speaks for one: its fingerprint, the camera's number of a series, and what somebody said
 * by hand (`with`, `apart`). Whoever has the same photos comes to the same stacks.
 *
 * Here is what decides, without knowing where the photos are kept: src/server/mediaStacks.ts keeps the
 * bonds of a whole library in a table.
 *
 * The limits were measured with 48 photos and copies of them: other colours, brightness, sizes, a little
 * cut off, a little moved. Two different photos never were as alike as `NEAR` asks.
 */

/** What is compared of a photo. */
export type Look = {
  id: string
  /** minutes; the photo says when it was taken, to the minute */
  at?: number
  /** its width by its height */
  ratio: number
  dhash?: Uint32Array
  print?: Uint32Array
  vector?: string
  burst?: string
  hash: string
  /** a page or a receipt: they all look alike */
  paper: boolean
  /** all photos of the sheet of paper it shows a part of (paperJoin.ts) */
  piece: string[]
  with: string[]
  apart: string[]
}
const PAPER = ['org-category-document', 'org-category-receipt']
/** Videos, maps and what is in the trash are in no stack. */
export const canStack = (m: Media) => isPicture(m) && !m.deletedAt && !m.purged && !stays(m)

/** When it was taken, in minutes; undefined: not known that exactly. */
export const minuteOf = (m: Pick<Media, 'props'>) => {
  const p = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec((m.props.dates?.find((d) => d.label === TAKEN) ?? m.props.dates?.[0])?.value ?? '')
  return p ? Date.UTC(+p[1], +p[2] - 1, +p[3], +p[4], +p[5]) / 60_000 : undefined
}
/** A photo or just a file, as far as this needs it. */
export type Pictured = Pick<Media, 'hash' | 'w' | 'h' | 'props'> & { id?: string }
export function lookOf(m: Pictured): Look {
  const { seen, dhash, burst } = m.props, labels = labelIds({ links: [], name: '', mime: '', ...m } as unknown as Media)
  return { id: m.id ?? '', at: minuteOf(m), ratio: m.w && m.h ? m.w / m.h : 0, dhash: dhash && dhash !== NO_PRINT ? wordsOf(dhash) : undefined, print: seen?.print ? wordsOf(seen.print) : undefined, vector: seen?.vector, burst, hash: m.hash, paper: PAPER.some((l) => labels.has(l)), piece: m.props.piece?.all ?? [], with: m.props.with ?? [], apart: m.props.apart ?? [] }
}

/** How much two photos look alike, 0 to 1; undefined: nobody looked at one of them yet. */
const alike = (a: Look, b: Look) => (a.print && b.print ? 1 - differ(a.print, b.print) / (a.print.length * 32) : undefined)
const parts = (v: string) => Uint8Array.from(atob(v), (c) => c.charCodeAt(0))
/** The same, finer. */
function closer(a: Look, b: Look): number | undefined {
  if (!a.vector || !b.vector || a.vector.length !== b.vector.length) return
  const x = parts(a.vector), y = parts(b.vector)
  let sum = 0, xx = 0, yy = 0
  for (let i = 0; i < x.length; i++)
    for (const shift of [0, 4]) {
      const p = ((x[i] >> shift) & 15) - 7.5, q = ((y[i] >> shift) & 15) - 7.5
      sum += p * q
      xx += p * p
      yy += q * q
    }
  return sum / Math.sqrt(xx * yy)
}

/** Minutes between two tries, */
export const SERIES = 2
/** and between two files of the same moment, whose clocks or saving may differ a little. */
const MOMENT = 10
/** The fingerprints of the same picture differ in at most so many of 256 bits: taken at the same time, */
export const NEAR = { bits: 44, alike: 0.8, closer: 0.82 }
/** at any other time or nobody knows when, */
export const FAR = { bits: 32, alike: 0.86, closer: 0.88 }
/** and as long as nobody looked at what is on them, or they are pages. */
const ALONE = 14
const TRY = { alike: 0.8, closer: 0.85 }

/** `hand`: somebody said so. `same`: the same picture. `series`: another try. `much`: the more the surer. */
export type Bond = { kind: 'hand' | 'same' | 'series'; much: number }
/** Why two photos belong together; undefined: they don't. What somebody said against it is not asked here. */
export function bond(a: Look, b: Look): Bond | undefined {
  if (a.with.includes(b.id) || b.with.includes(a.id)) return { kind: 'hand', much: 9 }
  // parts of one sheet of paper
  if (a.piece.includes(b.id) && b.piece.includes(a.id)) return { kind: 'series', much: 5 }
  // very big files are only known by their ends
  if (a.hash === b.hash && a.hash.length >= 64) return { kind: 'same', much: 4 }
  const off = a.at !== undefined && b.at !== undefined ? Math.abs(a.at - b.at) : Infinity
  const looks = alike(a, b), sameShape = Math.abs(a.ratio - b.ratio) <= 0.04 * Math.max(a.ratio, b.ratio)
  if (a.dhash && b.dhash && sameShape) {
    const bits = differ(a.dhash, b.dhash), limit = off <= MOMENT ? NEAR : FAR
    const fits = looks === undefined || a.paper || b.paper ? bits <= ALONE && (looks ?? 1) >= (a.paper || b.paper ? 0.93 : 0) : bits <= limit.bits && looks >= limit.alike && (closer(a, b) ?? 1) >= limit.closer
    if (fits) return { kind: 'same', much: 3 - bits / 256 }
  }
  if (a.burst && a.burst === b.burst) return { kind: 'series', much: 2 }
  if (off <= SERIES && !a.paper && !b.paper && looks !== undefined && looks >= TRY.alike && (closer(a, b) ?? 1) >= TRY.closer) return { kind: 'series', much: looks }
}

/** Two photos (the smaller id first) and how surely they belong together; below 0: never. */
export type Edge = [a: string, b: string, much: number]
const key = (a: string, b: string) => (a < b ? `${a} ${b}` : `${b} ${a}`)

/**
 * The stacks these bonds make. The surest come first, and two stacks only become one when at least half of
 * their photos belong together directly: else a long walk with a photo at every step would end up as one.
 */
export function stacksOf(edges: Edge[]): string[][] {
  const never = new Set<string>(), known = new Set<string>(), of = new Map<string, string[]>(), good: Edge[] = []
  for (const e of edges) {
    if (e[2] < 0) never.add(key(e[0], e[1]))
    else good.push(e)
  }
  for (const [a, b] of good) known.add(key(a, b))
  good.sort((x, y) => y[2] - x[2] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : 1))
  for (const [a, b, much] of good) {
    const one = of.get(a) ?? [a], two = of.get(b) ?? [b]
    if (one === two) continue
    let together = 0, parted = false
    for (const x of one) for (const y of two) {
      const k = key(x, y)
      if (never.size && never.has(k)) parted = true
      if (known.has(k)) together++
    }
    if (parted || (much < 9 && together * 2 < one.length * two.length)) continue
    const all = one.length < two.length ? [...two, ...one] : [...one, ...two]
    for (const id of all) of.set(id, all)
  }
  return [...new Set(of.values())]
}
/** The bonds among these. */
export function edgesOf(looks: Look[]): Edge[] {
  const out: Edge[] = []
  for (let i = 0; i < looks.length; i++) for (let j = 0; j < i; j++) out.push(...edgesOfTwo(looks[i], looks[j]))
  return out
}
export function edgesOfTwo(a: Look, b: Look): Edge[] {
  const [x, y] = a.id < b.id ? [a.id, b.id] : [b.id, a.id]
  if (a.apart.includes(b.id) || b.apart.includes(a.id)) return [[x, y, -1]]
  const found = bond(a, b)
  return found ? [[x, y, found.much]] : []
}

// ---------------------------------------------------------------- which one lies on top

/** What decides it: the labels it has, how much is known about it, when it was taken. */
export type Rank = { id: string; labels: string[]; info: number; at: number }
/** How much is known: who is on it, where it is from, what it is called. */
export const infoOf = (m: Media) => new Set(m.links.filter((l) => l.thing).map((l) => l.thing)).size + (m.props.geo ? 1 : 0) + (m.props.title ? 1 : 0)
/** The best first: most of the labels that count (`front`), then most known about it, then the newest. */
export function byRank(front: Set<string>) {
  const n = (r: Rank) => r.labels.reduce((sum, l) => sum + (front.has(l) ? 1 : 0), 0)
  return (a: Rank, b: Rank) => n(b) - n(a) || b.info - a.info || b.at - a.at || (a.id < b.id ? -1 : 1)
}

// ---------------------------------------------------------------- one stack, without a table (the actions)

/** The stack of a photo among all there are, in no order; only itself when it is in none. */
export function stackAround(m: Media, all: Media[]): Media[] {
  const looks = new Map<string, Look>(), able = all.filter((x) => x.id !== m.id && canStack(x)), by = new Map([m, ...able].map((x) => [x.id, x]))
  if (!canStack(m)) return [m]
  const look = (x: Media) => looks.get(x.id) ?? looks.set(x.id, lookOf(x)).get(x.id)!
  // those it belongs with, and those they belong with
  const found = new Set([m.id])
  for (const id of found) for (const x of able) if (!found.has(x.id) && edgesOfTwo(look(by.get(id)!), look(x)).some((e) => e[2] > 0)) found.add(x.id)
  const mine = stacksOf(edgesOf([...found].map((id) => look(by.get(id)!)))).find((s) => s.includes(m.id))
  return (mine ?? [m.id]).map((id) => by.get(id)!)
}

// ---------------------------------------------------------------- said by hand

const without = (list: string[] | undefined, ids: string[]) => (list ?? []).filter((x) => !ids.includes(x))
const patch = (by: string, m: Media, set: Pick<Media['props'], 'with' | 'apart'>): [string, MediaPatch][] =>
  (['with', 'apart'] as const).some((k) => JSON.stringify(m.props[k] ?? []) !== JSON.stringify(set[k] ?? [])) ? [[m.id, { by, props: { with: set.with?.length ? set.with : null, apart: set.apart?.length ? set.apart : null } }]] : []
/** These belong together, whatever they look like. `around`: what is in a stack with them already, which nobody says any more they don't belong to. */
export function joinPatches(by: string, list: Media[], around: Media[] = []): [string, MediaPatch][] {
  const ids = list.map((m) => m.id), rest = around.filter((m) => !ids.includes(m.id)), all = [...ids, ...rest.map((m) => m.id)]
  return [
    ...list.flatMap((m, i) => patch(by, m, { apart: without(m.props.apart, all), with: [...new Set([...(m.props.with ?? []), ...(i ? [ids[0]] : [])])] })),
    ...rest.flatMap((m) => patch(by, m, { apart: without(m.props.apart, ids), with: m.props.with })),
  ]
}
/** It does not belong to these. */
export function partPatches(by: string, m: Media, others: Media[]): [string, MediaPatch][] {
  const ids = others.filter((x) => x.id !== m.id).map((x) => x.id)
  return [...patch(by, m, { with: without(m.props.with, ids), apart: [...new Set([...(m.props.apart ?? []), ...ids])] }), ...others.filter((x) => ids.includes(x.id)).flatMap((x) => patch(by, x, { with: without(x.props.with, [m.id]), apart: x.props.apart }))]
}

// ---------------------------------------------------------------- a better date

const takenOf = (m: Media) => m.props.dates?.find((d) => d.label === TAKEN)
/** How much a date can be trusted: a camera wrote it down, it is exact. */
const trust = (m: Media) => {
  const d = takenOf(m)
  return !d?.value ? 0 : (m.props.camera?.model || m.props.camera?.make ? 2 : 0) + (/T\d\d:\d\d/.test(d.value) ? 1 : 0) + 1
}
export type DateHint = { photo: Media; date: MediaDate }
/** The same picture is there with a date that is probably the right one: the camera's, else the earlier one. */
export function dateHint(m: Media, others: Media[]): DateHint | undefined {
  const mine = takenOf(m), look = lookOf(m), not = m.props.notWhen ?? []
  // several tries were not taken at the same moment
  const same = others.filter((o) => o.id !== m.id && !not.includes(o.id) && takenOf(o)?.value && bond(look, lookOf(o))?.kind === 'same')
  const best = same.sort((a, b) => trust(b) - trust(a) || (takenOf(a)!.value < takenOf(b)!.value ? -1 : 1))[0], date = best && takenOf(best)!
  if (!best || !date || mine?.value === date.value) return
  // the same day said less exactly is no other date, unless it can be more exact now
  const better = trust(best) - trust(m)
  return better > 0 || (better === 0 && !!mine && date.value < mine.value) ? { photo: best, date } : undefined
}
/** Takes that date over. */
export const datePatch = (by: string, m: Media, { date }: DateHint): MediaPatch => ({ by, props: { dates: [{ ...date, id: takenOf(m)?.id ?? date.id }, ...(m.props.dates ?? []).filter((d) => d !== takenOf(m))] } })
