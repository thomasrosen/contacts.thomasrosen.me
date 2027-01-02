import type { Pixels } from './sheetAlign'
import { apply, inverse, type XY } from './sheetFit'
import { isSheet, paperFrom, ratioOf, seenFrom, type Corners, type Paper } from './paperFit'

/*
 * Finds a sheet of paper in a photo, in three steps: a small model sees its four corners
 * (DocAligner), a bigger one how it is bent between them (UVDoc), and its edge is then followed
 * from spot to spot, because that one only knows it roughly. Runs in paper.worker.ts, which has the
 * models; what is here only calculates.
 */

/** The models: numbers in, numbers out. */
export type Models = {
  /** a square picture of 256 px, colours 0 to 1 one after the other → four maps of 128 × 128, one for each corner */
  corners: (input: Float32Array) => Promise<Float32Array>
  /** 496 × 720 px → x and y (-1 to 1) for 31 × 45 spots, one after the other */
  bends: (input: Float32Array) => Promise<Float32Array>
}
export const CORNERS_IN = 256, BENDS_IN = [496, 720] as const
const HEAT = 128, GW = 31, GH = 45

/** A part of a picture as the models want it: `from` says where a pixel of it comes from. Outside is black. */
export function sample({ w, h, data }: Pixels, W: number, H: number, from: (x: number, y: number) => XY): Float32Array {
  const n = W * H, out = new Float32Array(3 * n), mid = from(W / 2, H / 2), a = from(W / 2 + 1, H / 2), b = from(W / 2, H / 2 + 1)
  // as many looks as pixels of the picture go into one
  const fine = Math.max(1, Math.min(6, Math.round(Math.max(Math.hypot(a[0] - mid[0], a[1] - mid[1]), Math.hypot(b[0] - mid[0], b[1] - mid[1]))))), all = fine * fine * 255
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, l = 0
      for (let j = 0; j < fine; j++)
        for (let i = 0; i < fine; i++) {
          const [u, v] = from(x + (i + 0.5) / fine, y + (j + 0.5) / fine), px = Math.floor(u), py = Math.floor(v)
          if (px < 0 || py < 0 || px >= w || py >= h) continue
          const at = (py * w + px) * 4
          r += data[at]
          g += data[at + 1]
          l += data[at + 2]
        }
      const at = y * W + x
      out[at] = r / all
      out[n + at] = g / all
      out[2 * n + at] = l / all
    }
  return out
}

/** Air around the picture: a corner right at its edge is seen better. Several ways of looking, the best one counts. */
const AIR = [0.06, 0.12, 0, 0.25]
/** With air around it the photo itself looks like a sheet: its own corners count less. */
const RIM = 2, RIM_COUNTS = 0.75
/** How sure the model is of a corner, 0 to 1. Right ones are nearly always above 0.6, wrong ones and photos without paper below 0.1. */
const SURE = 0.3
/** Then it need not look again. */
const ENOUGH = 0.8
/** The four corners in pixels, and how sure the least sure one is. */
export async function findCorners(p: Pixels, models: Pick<Models, 'corners'>): Promise<{ corners: Corners; sure: number } | undefined> {
  let best: { corners: Corners; sure: number } | undefined
  for (const air of AIR) {
    const pad = air * Math.max(p.w, p.h), W = p.w + 2 * pad, H = p.h + 2 * pad
    const heat = await models.corners(sample(p, CORNERS_IN, CORNERS_IN, (x, y) => [(x / CORNERS_IN) * W - pad, (y / CORNERS_IN) * H - pad]))
    const spots = [0, 1, 2, 3].map((c) => peak(heat.subarray(c * HEAT * HEAT, (c + 1) * HEAT * HEAT)))
    const corners = spots.map(({ x, y }): XY => [(x / HEAT) * W - pad, (y / HEAT) * H - pad]) as Corners, percent = corners.map(([x, y]): XY => [(x / p.w) * 100, (y / p.h) * 100])
    const sure = Math.min(...spots.map((s, i) => s.sure * (percent[i].every((v) => v < RIM || v > 100 - RIM) ? RIM_COUNTS : 1)))
    if (sure > (best?.sure ?? SURE) && isSheet(percent, p.w / p.h)) best = { corners, sure }
    if ((best?.sure ?? 0) > ENOUGH) break
  }
  return best
}
/** The middle of the brightest spot of a map. */
function peak(heat: Float32Array) {
  let top = 0
  for (let i = 1; i < heat.length; i++) if (heat[i] > heat[top]) top = i
  const sure = heat[top], tx = top % HEAT, ty = Math.floor(top / HEAT)
  let x = 0, y = 0, all = 0
  for (let j = Math.max(0, ty - 5); j <= Math.min(HEAT - 1, ty + 5); j++)
    for (let i = Math.max(0, tx - 5); i <= Math.min(HEAT - 1, tx + 5); i++) {
      const v = heat[j * HEAT + i]
      if (v < sure * 0.3) continue
      x += (i + 0.5) * v
      y += (j + 0.5) * v
      all += v
    }
  return { x: x / all, y: y / all, sure }
}

/** So much is seen around the corners when the bends are looked for. */
const MARGIN = 0.07
/** From the flat sheet (0 to 1, a bit beyond it too) to pixels. */
type Way = (u: number, v: number) => XY

/** How the sheet is bent between its corners. */
async function bendsBetween(p: Pixels, corners: Corners, models: Pick<Models, 'bends'>): Promise<Way | undefined> {
  const m = seenFrom(corners)
  if (!m) return undefined
  const [W, H] = BENDS_IN, room = 1 - 2 * MARGIN, flat = (x: number, y: number): XY => [(x / W - MARGIN) / room, (y / H - MARGIN) / room]
  const grid = await models.bends(sample(p, W, H, (x, y) => apply(m, flat(x, y)))), n = GW * GH
  const us = new Float32Array(n), vs = new Float32Array(n)
  for (let i = 0; i < n; i++) [us[i], vs[i]] = flat(((grid[i] + 1) / 2) * W, ((grid[n + i] + 1) / 2) * H)
  return (u, v) => {
    const x = u * (GW - 1), y = v * (GH - 1), i = Math.max(0, Math.min(GW - 2, Math.floor(x))), j = Math.max(0, Math.min(GH - 2, Math.floor(y))), s = x - i, t = y - j
    const at = (g: Float32Array) => {
      const k = j * GW + i
      return (g[k] * (1 - s) + g[k + 1] * s) * (1 - t) + (g[k + GW] * (1 - s) + g[k + GW + 1] * s) * t
    }
    return apply(m, [at(us), at(vs)])
  }
}

/** So far out and in the edge is looked for, as a share of the sheet, and in how many steps. */
const REACH = 0.07, STEPS = 57, ALONG = 61
/** What a step to the side costs the line, and being somewhere else than it was thought. */
const SIDEWAYS = 1.1, AWAY = 0.35
/** Paper and what is around it have to differ by this much (of 255) to be told apart. */
const DIFFERENT = 14
/** How far the edge is from where it was thought to be, along one side: positive is further in. */
function edgeOf(p: Pixels, at: (along: number, into: number) => XY): Float32Array {
  const look = (along: number, into: number): number[] | undefined => {
    const [x, y] = at(along, into), px = Math.floor(x), py = Math.floor(y)
    if (px < 0 || py < 0 || px >= p.w || py >= p.h) return undefined
    const i = (py * p.w + px) * 4
    return [p.data[i], p.data[i + 1], p.data[i + 2]]
  }
  const intoOf = (s: number) => ((s / (STEPS - 1)) * 2 - 1) * REACH, cost: Float32Array[] = []
  const mid = (STEPS - 1) / 2
  for (let a = 0; a < ALONG; a++) {
    const along = a / (ALONG - 1), wide = 1 / (ALONG - 1)
    // three looks beside each other: one alone may hit a letter
    const strip = Array.from({ length: STEPS }, (_, s) => {
      const c = [-0.3, 0, 0.3].map((d) => look(along + d * wide, intoOf(s)))
      return c.some((v) => !v) ? undefined : [0, 1, 2].map((k) => c.reduce((sum, v) => sum + v![k], 0) / 3)
    })
    // the paper is the brighter part of what lies inside, so letters don't count
    const inner = Array.from({ length: 14 }, (_, k) => look(along, 0.03 + k * 0.012)).filter((c): c is number[] => !!c).sort((c, d) => c[0] + c[1] + c[2] - d[0] - d[1] - d[2])
    const paper = inner[Math.floor(inner.length * 0.75)], outer = strip.slice(0, mid).filter((c): c is number[] => !!c).slice(0, 7)
    const ground = outer.length ? [0, 1, 2].map((k) => outer.reduce((sum, c) => sum + c[k], 0) / outer.length) : undefined
    const far = paper && ground ? Math.hypot(...paper.map((v, k) => v - ground[k])) : 0, weight = Math.min(1, Math.max(0, (far - DIFFERENT) / 40))
    // how much each spot is paper: 1, ground: -1
    const is = strip.map((c) => {
      if (!c) return -1
      if (!paper || !ground || !weight) return 0
      const along = c.reduce((sum, v, k) => sum + (v - ground[k]) * (paper[k] - ground[k]), 0) / (far * far)
      return Math.max(-1, Math.min(1, along * 2 - 1)) * weight
    })
    const one = new Float32Array(STEPS)
    let paperOutside = 0, groundInside = is.reduce((sum, v) => sum + Math.max(0, -v), 0)
    for (let s = 0; s < STEPS; s++) {
      one[s] = paperOutside + groundInside + AWAY * (Math.abs(s - mid) / 8)
      paperOutside += Math.max(0, is[s])
      groundInside -= Math.max(0, -is[s])
    }
    cost.push(one)
  }
  // the line through all of them that costs the least
  const sum = cost.map((c) => c.slice()), from = cost.map(() => new Int16Array(STEPS))
  for (let a = 1; a < ALONG; a++)
    for (let s = 0; s < STEPS; s++) {
      let best = Infinity
      for (let d = -3; d <= 3; d++) {
        const q = s + d
        if (q < 0 || q >= STEPS) continue
        const c = sum[a - 1][q] + SIDEWAYS * Math.abs(d)
        if (c < best) [best, from[a][s]] = [c, q]
      }
      sum[a][s] += best
    }
  let s = sum[ALONG - 1].reduce((b, v, i, all) => (v < all[b] ? i : b), 0)
  const out = new Float32Array(ALONG)
  for (let a = ALONG - 1; a >= 0; a--) {
    out[a] = intoOf(s)
    s = from[a][s]
  }
  // its steps are no corners
  return out.map((_, i) => [-2, -1, 0, 1, 2].reduce((all, d) => all + out[Math.max(0, Math.min(ALONG - 1, i + d))], 0) / 5)
}
/** Its own edge is no shade of a letter or a finger: a little is cut off, so nothing of the table is left. */
const INSIDE = 0.0025
function toEdge(p: Pixels, way: Way): Way {
  const sides = [
    edgeOf(p, (a, into) => way(into, a)),
    edgeOf(p, (a, into) => way(1 - into, a)),
    edgeOf(p, (a, into) => way(a, into)),
    edgeOf(p, (a, into) => way(a, 1 - into)),
  ]
  const on = (line: Float32Array, a: number) => {
    const x = Math.max(0, Math.min(1, a)) * (ALONG - 1), i = Math.min(ALONG - 2, Math.floor(x))
    return line[i] + (line[i + 1] - line[i]) * (x - i) + INSIDE
  }
  const [left, right, top, bottom] = sides
  return (u, v) => way(u + on(left, v) * (1 - u) - on(right, v) * u, v + on(top, u) * (1 - v) - on(bottom, u) * v)
}

/** With corners this sure it may be a folded map as well. */
export const SURE_PAPER = 0.8
/** So much of a side has to lie this close to one line (as a share of the sheet), or it is bent. Less is enough (`SOME`) where not much else than a board is likely: a title or a leaf over its edge pulls some of it away. */
const STRAIGHT = 0.6, SOME = 0.3, CLOSE = 0.004
/** The line most of a side lies on: where it begins, and how far it is from that at its end; undefined: it is bent. */
function lineOf(side: Float32Array, least: number): [start: number, more: number] | undefined {
  let best: [number, number] | undefined, most = ALONG * least
  for (let a = 0; a < ALONG; a += 2)
    for (let b = a + 15; b < ALONG; b += 2) {
      const more = ((side[b] - side[a]) / (b - a)) * (ALONG - 1), start = side[a] - (more * a) / (ALONG - 1)
      const near = side.reduce((n, v, i) => n + (Math.abs(start + (more * i) / (ALONG - 1) - v) < CLOSE ? 1 : 0), 0)
      if (near > most) [best, most] = [[start, more], near]
    }
  return best
}
/** How often it looks different on both sides of an edge (0 to 1); where the picture ends counts as different. */
function contrast(p: Pixels, at: (along: number, into: number) => XY): number {
  const mean = (a: number, from: number) => {
    const sum = [0, 0, 0]
    let n = 0
    for (const d of [0, 1, 2, 3]) {
      const [x, y] = at(a, from + d * Math.sign(from) * 0.004).map(Math.floor)
      if (x < 0 || y < 0 || x >= p.w || y >= p.h) continue
      for (const c of [0, 1, 2]) sum[c] += p.data[(y * p.w + x) * 4 + c]
      n++
    }
    return n ? sum.map((v) => v / n) : undefined
  }
  let other = 0
  for (let i = 0; i < ALONG; i++) {
    const a = (i + 0.5) / ALONG, inside = mean(a, 0.008), outside = mean(a, -0.008)
    if (!inside || !outside || Math.hypot(...inside.map((v, c) => v - outside[c])) > 2 * DIFFERENT) other++
  }
  return other / ALONG
}
/** The corners of a board: nothing of it is bent, so each side is one straight line, whatever is drawn beside it. `clear`: how much of its least clear side is an edge, 0 to 1. Undefined: it is no board. */
function boardOf(p: Pixels, corners: Corners, least: number): { corners: Corners; clear: number } | undefined {
  let now = corners, best: { corners: Corners; clear: number; all: number } | undefined
  for (let i = 0; i < 4; i++) {
    const m = seenFrom(now)
    if (!m) break
    const way: Way = (u, v) => apply(m, [u, v])
    const sides: ((along: number, into: number) => XY)[] = [(a, into) => way(into, a), (a, into) => way(1 - into, a), (a, into) => way(a, into), (a, into) => way(a, 1 - into)]
    // the first ones are only about where it is
    if (i) {
      const clear = sides.map((at) => contrast(p, at)), all = clear.reduce((sum, c) => sum + c, 0)
      if (!best || all > best.all + 0.02) best = { corners: now, clear: Math.min(...clear), all }
    }
    const [left, right, top, bottom] = i < 3 ? sides.map((at) => lineOf(edgeOf(p, at), least)) : []
    if (!left || !right || !top || !bottom) break
    /** where x = a + b y and y = c + d x meet */
    const meet = ([a, b]: [number, number], [c, d]: [number, number]): XY => {
      const x = (a + b * c) / (1 - b * d)
      return way(x, c + d * x)
    }
    const r: [number, number] = [1 - right[0], -right[1]], b: [number, number] = [1 - bottom[0], -bottom[1]]
    now = [meet(left, top), meet(r, top), meet(r, b), meet(left, b)]
  }
  return best
}

/** A line of text: where its middle is and which way it is read, in pixels; `long`: how many letters. */
export type Reading = { at: XY; to: XY; long: number }
/** By how many quarters the corners have to go on, so that the text stands upright. */
export function upright(corners: Corners, lines: Reading[]): number {
  const m = seenFrom(corners)
  if (!m) return 0
  const back = inverse(m), votes = [0, 0, 0, 0]
  for (const { at, to, long } of lines) {
    const a = apply(back, at), b = apply(back, to), x = b[0] - a[0], y = b[1] - a[1]
    if (a[0] < 0 || a[1] < 0 || a[0] > 1 || a[1] > 1) continue
    votes[Math.abs(x) > Math.abs(y) ? (x > 0 ? 0 : 2) : y > 0 ? 1 : 3] += long
  }
  const best = votes.indexOf(Math.max(...votes))
  return votes[best] > votes[0] * 1.3 ? best : 0
}

/** So far from it somebody may put a corner by hand, as a share of the picture. */
export const ROUGH = 0.12

export type FoundPaper = { paper: Paper; /** how sure the least sure corner is, 0 to 1 */ sure: number; /** how much of the picture it covers, 0 to 1 */ share: number; /** of a board: how much of its least clear side is an edge, 0 to 1 */ clear?: number }
/** The sheet of paper in a picture. `lines`: what is written in it, if that is known. `near`: its corners (percent), if somebody said so. `board`: it may be a board, which is never bent. */
export async function findPaper(p: Pixels, models: Models, { lines = [], near, board }: { lines?: Reading[]; near?: Corners; board?: boolean } = {}): Promise<FoundPaper | undefined> {
  const own = await findCorners(p, models), hand = near?.map(([x, y]) => [(x / 100) * p.w, (y / 100) * p.h]) as Corners | undefined
  // said by hand only roughly: the same sheet, if that is the one that is found there
  const same = own && hand && own.sure > SURE && own.corners.every((c) => Math.min(...hand.map((h) => Math.hypot(c[0] - h[0], c[1] - h[1]))) < ROUGH * Math.hypot(p.w, p.h))
  const seen = hand && !same ? { corners: hand, sure: 1 } : own
  if (!seen) return undefined
  const quarters = upright(seen.corners, lines), corners = seen.corners.map((_, i) => seen.corners[(i + quarters) % 4]) as Corners
  const stiff = board && boardOf(p, corners, seen.sure > SURE_PAPER ? STRAIGHT : SOME), plain = stiff && seenFrom(stiff.corners), way: Way | undefined = plain ? (u, v) => apply(plain, [u, v]) : await bendsBetween(p, corners, models)
  if (!way) return undefined
  const good = plain ? way : toEdge(p, way), percent = ([x, y]: XY): XY => [Math.max(0, Math.min(100, (x / p.w) * 100)), Math.max(0, Math.min(100, (y / p.h) * 100))]
  const found = paperFrom((u, v) => percent(good(u, v)))
  if (!found || !isSheet(found.corners, p.w / p.h)) return undefined
  const [a, b, c, d] = found.corners, share = Math.abs((a[0] - c[0]) * (b[1] - d[1]) - (a[1] - c[1]) * (b[0] - d[0])) / 2 / 1e4
  return { paper: { ...found, ratio: ratioOf(found, p.w, p.h), auto: true }, sure: seen.sure, share, ...(plain && { clear: stiff.clear }) }
}

