import { RATE } from './voiceFeatures'

/*
 * Who speaks when in a recording. Two small models do the listening (voices.worker.ts); here is what
 * is made of their answers:
 *
 * - the first one hears ten seconds at a time and says which of at most three people speak when, also
 *   several at once. It does not know them again in the next ten seconds, so these overlap by half and
 *   are put together where the same person speaks in both (`Listener`)
 * - what somebody says is cut at every little pause, and each piece gets a print of the second one: a few
 *   numbers that are close to each other for the same voice. The first one misses changes between two
 *   people who sound alike, that is how they are noticed
 * - pieces that sound alike are the same person (`gather`)
 */

/** Seconds; `who` counts from 0 in the order in which they are first heard. */
export type Turn = { from: number; to: number; who: number }
export type Ears = {
  /** WINDOW samples in, for each of FRAMES frames how likely each of the 7 groups speaks (logarithms) */
  hear: (sound: Float32Array) => Promise<Float32Array>
  /** what a voice sounds like, of length 1 */
  print: (sound: Float32Array) => Promise<Float32Array>
}

export const WINDOW = 10 * RATE
/** what the first model does with it: a frame for every 270 samples, the first in the middle of 991 */
const FRAMES = 589, FRAME = 270, HALF = 496
/** half a window, in frames */
const HOP = 296
/** which of the three speak in each of the 7 groups */
const GROUPS = [[], [0], [1], [2], [0, 1], [0, 2], [1, 2]]
const ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
const seconds = (frame: number) => (frame * FRAME + HALF) / RATE
const frames = (s: number) => Math.round((s * RATE) / FRAME)
/** a pause cuts, after a break it is a new turn; a shorter sound is nobody */
const PAUSE = frames(0.15), BREAK = frames(0.4), SHORT = frames(0.15)
/** as long is a piece at most, with somebody else speaking over it or not */
const LONG = frames(5)
/** less than this alone says nothing about whose voice it is, and less than that is not sure */
const LITTLE = 0.5 * RATE, SURE = 1.4 * RATE

type Heard = { from: number; to: number; /** which of the three it was */ slot: number; /** pieces of one turn have the same */ turn: number; sound: Float32Array[]; length: number; print?: Float32Array }

/** Takes a recording piece by piece, so that not all of it has to be in memory. */
export class Listener {
  private ears: Ears
  /** sound that is still needed; `start`: which sample its first one is */
  private kept = new Float32Array(0)
  private start = 0
  private end = 0
  private window = 0
  /** the second half of the last window, for each of the three */
  private before: Float32Array[] | null = null
  private open: (Heard | null)[] = [null, null, null]
  private done: Heard[] = []
  private turns = 0
  /** where each of the three was heard last, in which turn */
  private last = [0, 1, 2].map(() => ({ to: -Infinity, turn: 0 }))

  constructor(ears: Ears) {
    this.ears = ears
  }

  async push(sound: Float32Array) {
    const all = new Float32Array(this.kept.length + sound.length)
    all.set(this.kept)
    all.set(sound, this.kept.length)
    this.kept = all
    this.end += sound.length
    while (this.end - this.window * HOP * FRAME >= WINDOW) await this.next()
  }

  async finish(): Promise<{ turns: Turn[]; prints: (Float32Array | null)[] }> {
    // the rest, with silence behind it
    while (this.window * HOP * FRAME < this.end) await this.next()
    if (this.before) await this.settle(this.before, this.window * HOP)
    for (let slot = 0; slot < 3; slot++) await this.close(slot)
    const end = this.end / RATE
    return gather(this.done.map((h) => ({ from: seconds(h.from), to: Math.min(end, seconds(h.to)), slot: h.slot, turn: h.turn, sure: h.length >= SURE, print: h.print })))
  }

  private piece(from: number, length: number) {
    const out = new Float32Array(length)
    out.set(this.kept.subarray(from - this.start, from - this.start + length))
    return out
  }

  private async next() {
    const at = this.window * HOP, likely = await this.ears.hear(this.piece(at * FRAME, WINDOW))
    const now = [0, 1, 2].map((who) => Float32Array.from({ length: FRAMES }, (_, f) => GROUPS.reduce((sum, g, i) => (g.includes(who) ? sum + Math.exp(likely[f * GROUPS.length + i]) : sum), 0)))
    let first = now.map((p) => p.subarray(0, HOP))
    if (this.before) {
      // whoever speaks at the same time in both is the same
      const before = this.before, both = FRAMES - HOP
      const alike = (a: Float32Array, b: Float32Array) => {
        let sum = 0
        for (let f = 0; f < both; f++) sum += a[f] * b[f] - Math.abs(a[f] - b[f]) / 2
        return sum
      }
      const table = before.map((b) => now.map((n) => alike(b, n)))
      const order = ORDERS.reduce((best, o) => (o.reduce((s, x, i) => s + table[i][x], 0) > best.reduce((s, x, i) => s + table[i][x], 0) ? o : best))
      now.splice(0, 3, ...order.map((i) => now[i]))
      first = now.map((n, i) => Float32Array.from({ length: HOP }, (_, f) => (f < both ? (n[f] + before[i][f]) / 2 : n[f])))
    }
    await this.settle(first, at)
    this.before = now.map((n) => n.subarray(HOP))
    this.window++
    // turns took what they need already
    const over = this.window * HOP * FRAME - this.start
    this.kept = this.kept.slice(over)
    this.start += over
  }

  /** What is known for good now: turns go on, begin and end. */
  private async settle(likely: Float32Array[], at: number) {
    const speaks = likely.map((p) => p.map((v) => (v > 0.5 ? 1 : 0)))
    for (let f = 0; f < likely[0].length; f++) {
      const count = speaks[0][f] + speaks[1][f] + speaks[2][f]
      for (let slot = 0; slot < 3; slot++) {
        const turn = this.open[slot]
        if (!speaks[slot][f]) {
          if (turn && at + f - turn.to > PAUSE) await this.close(slot)
          continue
        }
        if (turn && at + f - turn.from >= LONG) await this.close(slot)
        const last = this.last[slot], now = (this.open[slot] ??= { from: at + f, to: at + f, slot, turn: at + f - last.to > BREAK ? ++this.turns : last.turn, sound: [], length: 0 })
        now.to = at + f + 1
        this.last[slot] = { to: now.to, turn: now.turn }
        if (count !== 1) continue
        const from = (at + f) * FRAME + HALF - FRAME / 2 - this.start
        if (from + FRAME > this.kept.length) continue
        now.sound.push(this.kept.slice(from, from + FRAME))
        now.length += FRAME
      }
    }
  }

  private async close(slot: number) {
    const turn = this.open[slot]
    this.open[slot] = null
    if (!turn || turn.to - turn.from < SHORT) return
    if (turn.length >= LITTLE) turn.print = await this.ears.print(joined(turn.sound, turn.length))
    turn.sound = []
    this.done.push(turn)
  }
}

function joined(parts: Float32Array[], length: number) {
  const out = new Float32Array(length)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

// ---------------------------------------------------------------- the same voice

/** Two groups of turns that are at least so alike are the same person. */
export const SAME_VOICE = 0.43
/** whoever is heard for less than this altogether is rather somebody else, badly heard */
const RARE = 2.5
/** who has less than this part of all speech is compared less strictly */
const PART = 0.12, HARDLY = 0.4
/** so much better must it fit that somebody else goes on within a turn */
const CHANGE = 0.3
/** pieces that are compared each with each other */
const MOST = 2500
/** the same person after a shorter break: one turn */
const JOIN = 0.6

type Known = { from: number; to: number; slot: number; turn: number; sure: boolean; print?: Float32Array }
const dot = (a: Float32Array, b: Float32Array) => {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i]
  return sum
}
export function unit(v: Float32Array): Float32Array {
  const long = Math.sqrt(dot(v, v)) || 1
  return v.map((x) => x / long)
}
const long = (t: { from: number; to: number }) => t.to - t.from
const both = (a: Known, b: Known) => Math.min(a.to, b.to) - Math.max(a.from, b.from)

/** Which turns are by the same person, and what each of them sounds like (null: too little to say). */
export function gather(turns: Known[], same = SAME_VOICE): { turns: Turn[]; prints: (Float32Array | null)[] } {
  turns = [...turns].sort((a, b) => a.from - b.from)
  type Group = { sum: Float32Array; weight: number; list: Known[]; seconds: number }
  const add = (g: Group, t: Known) => {
    // a long turn counts more, but not as much as it is long
    const w = Math.sqrt(Math.min(6, long(t)))
    g.sum = g.sum.map((x, i) => x + w * t.print![i])
    g.weight += w
    g.list.push(t)
    g.seconds += long(t)
  }
  const make = (t: Known) => {
    const g: Group = { sum: new Float32Array(t.print!.length), weight: 0, list: [], seconds: 0 }
    add(g, t)
    return g
  }
  const clear = turns.filter((t) => t.sure && t.print)
  // of hours the longest pieces are enough to find out who there is
  let groups = (clear.length > MOST ? [...clear].sort((a, b) => long(b) - long(a)).slice(0, MOST) : clear).map(make)
  // the two most alike become one, again and again; whoever speaks at the same time is hardly the same,
  // but the first model is wrong at times, so that only counts against it
  const apart = (a: Group, b: Group) => a.list.some((x) => b.list.some((y) => both(x, y) > 0.5))
  const alike = (a: Group, b: Group) => dot(a.sum, b.sum) / (a.weight * b.weight)
  const n = groups.length, table = groups.map((a, i) => Float32Array.from({ length: n }, (_, j) => (i === j ? -9 : alike(a, groups[j]) - (apart(a, groups[j]) ? 1 : 0))))
  const alive = new Set(groups.keys()), best = groups.map((_, i) => nearest(table[i], alive))
  for (;;) {
    let a = -1
    for (const i of alive) if (best[i] >= 0 && (a < 0 || table[i][best[i]] > table[a][best[a]])) a = i
    if (a < 0 || table[a][best[a]] < same) break
    const b = best[a], into = groups[a], from = groups[b]
    alive.delete(b)
    for (const j of alive) {
      if (j === a) continue
      // average of all pairs of the two
      const v = (table[a][j] * into.weight + table[b][j] * from.weight) / (into.weight + from.weight)
      table[a][j] = table[j][a] = v
    }
    into.sum = into.sum.map((x, i) => x + from.sum[i])
    into.weight += from.weight
    into.seconds += from.seconds
    into.list.push(...from.list)
    best[a] = nearest(table[a], alive)
    for (const j of alive) if (j !== a && (best[j] === a || best[j] === b)) best[j] = nearest(table[j], alive)
      else if (j !== a && table[j][a] > table[j][best[j]]) best[j] = a
  }
  groups = [...alive].map((i) => groups[i])
  // nobody was heard for long enough: whatever there is
  if (!groups.length) {
    const only = turns.filter((t) => t.print).sort((a, b) => long(b) - long(a))[0]
    if (only) groups = [make(only)]
  }
  const all = groups.reduce((s, g) => s + g.seconds, 0), kept = groups.filter((g) => g.seconds >= Math.min(RARE, all / 3))
  if (kept.length) groups = kept
  // somebody heard only now and then is mostly one of the others, farther away from the microphone
  for (;;) {
    const small = groups.filter((g) => g.seconds < all * PART).sort((a, b) => a.seconds - b.seconds), of = (g: Group) => unit(g.sum)
    const pair = small.map((g) => {
      const mine = of(g), to = groups.filter((x) => x !== g).map((x) => ({ x, much: dot(of(x), mine) })).sort((a, b) => b.much - a.much)[0]
      return { g, ...to }
    }).find((p) => p.x && p.much >= HARDLY)
    if (!pair) break
    pair.x.sum = pair.x.sum.map((v, i) => v + pair.g.sum[i])
    pair.x.weight += pair.g.weight
    pair.x.seconds += pair.g.seconds
    groups = groups.filter((g) => g !== pair.g)
  }
  const sounds = groups.map((g) => unit(g.sum)), who = new Map<Known, Group>()
  // once more, now that it is known who there is: each turn piece by piece, a change only where it sounds like one
  const whole = new Map<number, Known[]>()
  for (const t of turns) if (t.print) whole.set(t.turn, [...(whole.get(t.turn) ?? []), t])
  for (const list of whole.values()) {
    let ways = groups.map((_, i) => ({ sum: 0, way: [] as number[], i }))
    for (const t of list) {
      const fits = sounds.map((s) => dot(s, t.print!) * Math.sqrt(Math.min(5, long(t))))
      ways = ways.map(({ i }) => {
        const from = ways.reduce((a, b) => (b.sum - (b.i === i ? 0 : CHANGE) > a.sum - (a.i === i ? 0 : CHANGE) ? b : a))
        return { i, sum: from.sum - (from.i === i || !from.way.length ? 0 : CHANGE) + fits[i], way: [...from.way, i] }
      })
    }
    const best = ways.reduce((a, b) => (b.sum > a.sum ? b : a), ways[0])
    list.forEach((t, n) => best && who.set(t, groups[best.way[n]]))
  }
  // "mhm": the same of the three as just before or after, else whoever is next to it
  const known = [...who.keys()]
  for (const t of turns) {
    if (who.has(t)) continue
    const near = known.filter((x) => away(x, t) < 30).sort((a, b) => away(a, t) - away(b, t))
    const next = near.find((x) => x.slot === t.slot && away(x, t) < 4) ?? near.find((x) => x.slot !== t.slot && both(x, t) <= 0.1) ?? near[0]
    if (next) who.set(t, who.get(next)!)
  }
  const order: Group[] = [], out: Turn[] = []
  for (const t of turns) {
    const g = who.get(t)
    if (!g) continue
    if (!order.includes(g)) order.push(g)
    const w = order.indexOf(g), last = out.findLast((x) => x.who === w)
    if (last && t.from - last.to < JOIN) last.to = Math.max(last.to, t.to)
    else out.push({ from: t.from, to: t.to, who: w })
  }
  return { turns: out, prints: order.map((g) => (g.weight ? unit(g.sum) : null)) }
}
const away = (a: Known, b: Known) => Math.max(a.from - b.to, b.from - a.to, 0)
function nearest(row: Float32Array, alive: Set<number>) {
  let best = -1
  for (const j of alive) if (row[j] > -9 && (best < 0 || row[j] > row[best])) best = j
  return best
}
