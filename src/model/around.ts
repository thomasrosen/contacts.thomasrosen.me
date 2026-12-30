import type * as Y from 'yjs'
import { firstOf, firstOthers, tiesOf } from './closest'
import { documentsWith } from './documents'
import { factsOf, idsIn, mediaIn } from './facts'
import { identityOn } from './identities'
import { lifeOf, type LifeEntry } from './life'
import { hasPicture, isDocument, type Media } from './media'
import { mediaWith } from './mediaStore'
import { getThing, kindOf } from './ops'
import { orgsAbove, orgsBelow } from './orgTree'
import { KIND } from './schema'

/*
 * What stands around the picture at the top of a page: photos first, then files, places, organisations
 * and people that belong to it, each at a place of its own. The places are thrown like cards on a table,
 * but by the id of whose page it is, so they are the same every time. Where there is little, up to three
 * grey shapes fill it up; where there is nothing, nothing does.
 */

// ---------------------------------------------------------------- what

/** A grey shape that only stands for a kind of thing. */
export type Blank = 'photo' | 'person' | 'org' | 'file'
export type AroundItem =
  | { kind: 'photo'; m: Media }
  /** the way to all photos */
  | { kind: 'photos' }
  | { kind: 'file'; m: Media }
  /** a person, an organisation, a place, an event or a thing */
  | { kind: 'thing'; id: string }
  /** a station of their life that is only an address */
  | { kind: 'spot'; e: LifeEntry }
  | { kind: 'blank'; shape: Blank }

/** So many at most: what a wide page has room for. A narrower one shows the first of them. */
export const AROUND_MOST = 18
/** So many photos stand before anything else, after that the two take turns. */
const PHOTOS_FIRST = 5
/** With fewer than this, grey shapes fill it up: at most three. */
const FULL = 5, BLANKS_MOST = 3
const BLANKS: Blank[] = ['photo', 'person', 'org', 'file']

/** The photos this person, organisation or place is on; `as`: only in this identity. */
export const photosWith = (doc: Y.Doc, id: string, as?: string) => mediaWith(doc, id).filter((m) => !isDocument(m) && (as === undefined || identityOn(doc, m, id) === as))

/** One of each list in turn, so that no kind stands alone at the end. */
function inTurn<T>(lists: T[][]): T[] {
  const out: T[] = []
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i])
  return out
}

/** What else belongs to it, the nearest of each kind first. */
function othersOf(doc: Y.Doc, id: string, me: string): AroundItem[] {
  const kind = kindOf(getThing(doc, id))
  const files = documentsWith(doc, id).map((m): AroundItem => ({ kind: 'file', m }))
  const things = (ids: string[]) => [...new Set(ids)].filter((x) => x !== id && !!getThing(doc, x) && !getThing(doc, x)!.get('deletedAt')).map((x): AroundItem => ({ kind: 'thing', id: x }))
  if (kind === KIND.person) {
    const life = lifeOf(doc, id), { family, others } = tiesOf(doc, id)
    const stations = [...new Set([life.home, ...life.work, life.born, ...life.cv].filter((e) => !!e))]
    const orgs = things(stations.flatMap((e) => e.org ?? []))
    const spots = stations.filter((e) => !e.org && e.adr).slice(0, 3).map((e): AroundItem => ({ kind: 'spot', e }))
    const people = things([...firstOf(family, 3).map((t) => t.other), ...firstOthers(doc, others, me).map((x) => x.tie.other)])
    return inTurn([files, orgs, spots, people])
  }
  if (kind === KIND.org) {
    const { family, others } = tiesOf(doc, id)
    return inTurn([files, things([...family, ...others].map((t) => t.other)), things([...orgsAbove(doc, id), ...orgsBelow(doc, id)])])
  }
  // a thing: whoever and whatever the facts about it name
  return inTurn([files, things(factsOf(doc, id).flatMap((f) => idsIn(f).filter((x) => !mediaIn(x))))])
}

/** Everything around the picture of a page, in the order it gets its place. `shown`: the picture in the middle. */
export function aroundOf(doc: Y.Doc, id: string, { as, shown, me = '' }: { /** only in this identity */ as?: string; shown?: string; me?: string } = {}): AroundItem[] {
  const all = photosWith(doc, id, as).filter((m) => m.id !== shown && hasPicture(m))
  const photos = all.map((m): AroundItem => ({ kind: 'photo', m })), others = othersOf(doc, id, me)
  const real = [...photos.slice(0, PHOTOS_FIRST), ...inTurn([others, photos.slice(PHOTOS_FIRST)])]
  if (!real.length) return []
  // the way to all of them stands right after the first photos, where also a phone still shows it
  const at = Math.min(photos.length, PHOTOS_FIRST)
  const list = photos.length ? [...real.slice(0, at), { kind: 'photos' as const }, ...real.slice(at)] : real
  const random = seeded(id + '|blank')
  const blanks = Array.from({ length: Math.min(BLANKS_MOST, Math.max(0, FULL - real.length)) }, (): AroundItem => ({ kind: 'blank', shape: BLANKS[Math.floor(random() * BLANKS.length)] }))
  return [...list.slice(0, AROUND_MOST - blanks.length), ...blanks]
}

/** Photos are bigger than everything else. */
export const isBig = (x: AroundItem) => x.kind === 'photo' || (x.kind === 'blank' && x.shape === 'photo')

// ---------------------------------------------------------------- where

/** The same numbers for the same word, every time. */
export function seeded(seed: string) {
  let s = 2166136261
  for (let i = 0; i < seed.length; i++) s = Math.imul(s ^ seed.charCodeAt(i), 16777619)
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Where one stands: its middle from the middle of the picture, how big it is and how far it is turned (degrees). */
export type Spot = { x: number; y: number; size: number; turn: number }
/** The room there is, all in pixels. */
export type Room = {
  /** how wide the picture in the middle is, and whether it has corners (an organisation, a thing) */
  face: number
  square?: boolean
  /** free all around the picture */
  ring: number
  /** between two of them */
  gap: number
  /** how far above the picture they may stand, and how far below its lower edge (next to the name) */
  above: number
  below: number
  /** half of the width that stays free for the name and what is below it */
  text: number
  /** nothing stands further out than this */
  half: number
  /** how far one may stand from the nearest free place: more looks thrown, less packs tighter */
  loose: number
}

/** How much room one takes when it is turned a little. */
const TURNED = 1.1
const reach = (size: number) => (size / 2) * TURNED

/** How far a point is from the picture: a circle, or a square with round corners. */
function away(x: number, y: number, r: number, square = false) {
  if (!square) return Math.hypot(x, y) - r
  const round = r * 0.4, qx = Math.abs(x) - (r - round), qy = Math.abs(y) - (r - round)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - round
}

/**
 * A place for each of `sizes`, in their order: around the picture, not on each other, not on the name
 * and never below it. The first stand nearest, left and right in turn, so a narrow page that only has
 * room for the first few still shows the most important ones, where they always are.
 */
export function spotsAround(seed: string, sizes: number[], room: Room): Spot[] {
  const random = seeded(seed), r = room.face / 2, spots: Spot[] = []
  const top = -(r + room.above), bottom = r + room.below
  let left = 0, right = 0
  for (const size of sizes) {
    const mine = reach(size)
    let best: Spot | undefined, low = Infinity
    for (let i = 0; i < 600; i++) {
      const x = (random() * 2 - 1) * (room.half - mine), y = top + mine + random() * (bottom - top - 2 * mine), far = random() * room.loose
      // not on the picture, and round about it stays free
      if (away(x, y, r, room.square) < room.ring + size / 2) continue
      // not on the name: next to it or above it
      if (Math.abs(x) < room.text + mine && y + mine > r) continue
      if (spots.some((s) => Math.hypot(s.x - x, s.y - y) < reach(s.size) + mine + room.gap)) continue
      // near the picture, rather beside than above it, and on the side that has fewer
      const side = x < 0 ? left - right : right - left
      const score = Math.hypot(x / 1.5, y) + Math.max(0, side) * 48 + far
      if (score < low) [best, low] = [{ x: Math.round(x), y: Math.round(y), size, turn: 0 }, score]
    }
    if (!best) break
    // some lie straight, most a little askew
    const turn = random() < 0.25 ? 0 : Math.round((random() * 2 - 1) * 9)
    spots.push({ ...best, turn })
    if (best.x < 0) left++
    else right++
  }
  return spots
}

/** Has it room on a page this wide? */
export const fitsIn = (s: Spot, width: number, edge = 6) => Math.abs(s.x) + reach(s.size) <= width / 2 - edge
/** How much room those that are shown need above the picture and below its lower edge. */
export function roomOf(spots: Spot[], face: number): { above: number; below: number } {
  const r = face / 2
  return { above: Math.max(0, ...spots.map((s) => reach(s.size) - s.y - r)), below: Math.max(0, ...spots.map((s) => s.y + reach(s.size) - r)) }
}
