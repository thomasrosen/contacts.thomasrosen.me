import { ones, wordsOf } from './bits'
import { sortTime, takenAt, type Media } from './media'
import { labelIds } from './mediaLabels'
import { parseGeo, type LngLat } from './places'

/*
 * Which photos are most like one, by counting instead of by rules. Everything two of them have in common
 * is worth as many bits as it is rare among all photos: somebody who is on 4 of 100,000 says far more than
 * "outside". So it works out by itself whether the person, the place or the look is what matters.
 *
 * - who and what is on it, with whom together; labels, also colours
 * - the look (`seen.print`): how far above the likeness of any two photos of this library
 * - how few others were taken as near to it, and as close in time
 */

/** What a photo is compared by: one of the library, or a picture from anywhere (likePicture.ts). */
export type Like = { print?: string; tags: string[]; /** when it was taken */ at?: number; spot?: LngLat }
/** All photos there are, side by side. `tagged`: the places in the list of those that have a tag (`on:`, `label:`). */
export type Library = { ids: string[]; at: ArrayLike<number>; lng: ArrayLike<number>; lat: ArrayLike<number>; /** `WORDS` for each; all 0: nobody looked at it yet */ prints: Uint32Array; tagged: (tag: string) => ArrayLike<number> }

export const WORDS = 12
/** At least so many bits, and at least so much of what the most similar one has. */
const LEAST = 8, PART = 0.3
/** A look says no more than this: what looks the same is in one stack. */
const LOOK_MOST = 30
const DAY = 86_400_000
/** metres in which it is the same place, and beyond which it says nothing */
const HERE = 150, THERE = 3000

export const tagsFor = (m: Media) => [...new Set([...m.links.filter((l) => l.thing).map((l) => `on:${l.thing}`), ...[...labelIds(m).keys()].map((id) => `label:${id}`)])]
export function likeOf(m: Media): Like {
  return { print: m.props.seen?.print, tags: tagsFor(m), at: takenAt(m) ? sortTime(m) : undefined, spot: m.props.geo ? parseGeo(m.props.geo) : undefined }
}

/** The places in the list with their bits, the most similar first. */
export function similarIn(like: Like, lib: Library, skip = new Set<string>()): [index: number, bits: number][] {
  const n = lib.ids.length, bits = new Float64Array(n)
  if (!n) return []
  const rare = (many: number) => Math.log2(n / Math.max(1, many))
  // who is on it, together; and everything else it is labelled with
  const people = like.tags.filter((t) => t.startsWith('on:')), on = new Float64Array(n), many = new Uint16Array(n)
  for (const tag of like.tags) {
    const list = lib.tagged(tag), worth = rare(list.length), person = tag.startsWith('on:')
    if (worth < 0.5) continue
    for (let i = 0; i < list.length; i++) {
      if (person) {
        on[list[i]] += worth
        many[list[i]]++
      } else bits[list[i]] += worth
    }
  }
  // two of three are less than all three
  if (people.length) for (let i = 0; i < n; i++) if (many[i]) bits[i] += on[i] * (0.5 + (0.5 * many[i]) / people.length)
  const print = like.print ? wordsOf(like.print) : undefined
  if (print?.length === WORDS) {
    const same = new Float32Array(n)
    let sum = 0, squares = 0, seen = 0
    for (let i = 0, at = 0; i < n; i++, at += WORDS) {
      let other = 0, some = 0
      for (let w = 0; w < WORDS; w++) {
        const x = lib.prints[at + w]
        some |= x
        other += ones(x ^ print[w])
      }
      if (!some) continue
      const v = 1 - other / (WORDS * 32)
      same[i] = v
      sum += v
      squares += v * v
      seen++
    }
    // with few photos the spread of any two photos holds (measured)
    const mean = (sum + 0.58 * 50) / (seen + 50), spread = Math.sqrt(Math.max(1e-6, (squares + (0.58 ** 2 + 0.045 ** 2) * 50) / (seen + 50) - mean ** 2))
    for (let i = 0; i < n; i++) {
      const z = same[i] ? (same[i] - mean) / Math.min(0.06, spread) : 0
      if (z > 1) bits[i] += Math.min(LOOK_MOST, (z * z) / (2 * Math.LN2))
    }
  }
  if (like.spot) {
    const [lng, lat] = like.spot, k = Math.cos((lat * Math.PI) / 180), off = new Float32Array(n)
    let near = 0
    for (let i = 0; i < n; i++) {
      off[i] = lib.lng[i] === lib.lng[i] ? Math.hypot((lib.lng[i] - lng) * k, lib.lat[i] - lat) * 111_000 : Infinity
      if (off[i] <= HERE) near++
    }
    const worth = rare(near)
    for (let i = 0; i < n; i++) if (off[i] < THERE) bits[i] += worth * Math.max(0, Math.min(1, 1 - Math.log(off[i] / HERE) / Math.log(THERE / HERE)))
  }
  if (like.at !== undefined) {
    let near = 0
    for (let i = 0; i < n; i++) if (Math.abs(lib.at[i] - like.at) <= DAY / 2) near++
    const worth = rare(near) / 2
    for (let i = 0; i < n; i++) {
      const days = Math.abs(lib.at[i] - like.at) / DAY
      if (days < 2) bits[i] += worth * (1 - days / 2)
    }
  }
  let top = 0
  const out: [number, number][] = []
  for (let i = 0; i < n; i++) if (bits[i] >= 1 && !skip.has(lib.ids[i])) top = Math.max(top, bits[i])
  // of few photos none can be very rare
  const least = Math.max(Math.min(LEAST, Math.log2(n + 1) / 2), top * PART)
  for (let i = 0; i < n; i++) if (bits[i] >= least && !skip.has(lib.ids[i])) out.push([i, bits[i]])
  return out.sort((a, b) => b[1] - a[1] || lib.at[b[0]] - lib.at[a[0]])
}

/** Without tables: all photos are in memory (the actions). */
export function similarAmong(like: Like, all: Media[], skip?: Set<string>): Media[] {
  const by = new Map<string, number[]>(), prints = new Uint32Array(all.length * WORDS), spots = all.map((m) => (m.props.geo ? parseGeo(m.props.geo) : undefined))
  all.forEach((m, i) => {
    for (const t of tagsFor(m)) by.get(t)?.push(i) ?? by.set(t, [i])
    const p = m.props.seen?.print ? wordsOf(m.props.seen.print) : undefined
    if (p?.length === WORDS) prints.set(p, i * WORDS)
  })
  return similarIn(like, { ids: all.map((m) => m.id), at: all.map(sortTime), lng: spots.map((s) => s?.[0] ?? NaN), lat: spots.map((s) => s?.[1] ?? NaN), prints, tagged: (t) => by.get(t) ?? [] }, skip).map(([i]) => all[i])
}
