import { AWAY, GX, GY, inGrid, N, settled, smoothRows, wayThrough, type Row } from './paperBend'
import { drawFrom } from './paperDraw'
import { onGrid, paperFrom, paperMap, paperSize, turnPaper, type Paper } from './paperFit'
import { belongs, linesOn, overlapOf, wholePhoto, wordsOn, type Line, type Overlap, type Page } from './paperWords'
import type { Pixels } from './sheetAlign'
import { apply, bestMatrix, inverse, matrixFor, times, type Matrix, type Pair, type XY } from './sheetFit'

/*
 * Puts photos of parts of one sheet of paper together: a receipt too long for one photo, a letter taken from
 * close by in four. What was read in them says about how they overlap (paperWords.ts). Here it is found out
 * exactly, and only then is it sure that they do:
 *
 * - Both are drawn flat, and for many small pieces with something on them it is looked where they are in the other one.
 * - Then all photos are bent a little, all at once, so that what is the same lies on the same spot, edges of the
 *   sheet lie on one line, and everything else stays as smooth as it was.
 *
 * Nothing is drawn for good here. Each photo only gets to know which part of the whole sheet it shows, and how that part lies
 * in it (`Piece`), the same way a sheet lies in a single photo. The picture of it all: paperWhole.ts.
 */

/** A part of a sheet, as it is kept with each of the photos it is put together from. */
export type Piece = Pick<Paper, 'corners' | 'bend'> & {
  /** all photos of it, this one too; the same list with each */
  all: string[]
  /** width by height of the whole sheet */
  ratio: number
  /** which part of the whole sheet `corners` are around: left, top, right, bottom, 0 to 1 */
  box: [number, number, number, number]
  /** how high a line of text is, as a share of the width of the whole sheet */
  line: number
  /** a device found it, nobody asked for it */
  auto?: boolean
}

/** The whole sheet turned clockwise by so many quarters. */
export function turnPiece(p: Piece, quarters: number): Piece {
  let { box: [l, t, r, b], ratio, line } = p
  for (let n = ((quarters % 4) + 4) % 4; n; n--) {
    ;[l, t, r, b] = [1 - b, l, 1 - t, r]
    line *= ratio
    ratio = 1 / ratio
  }
  const { corners, bend } = turnPaper({ corners: p.corners, bend: p.bend, ratio: 1 }, quarters), near = (v: number) => Math.round(v * 1e5) / 1e5
  return { ...p, corners, bend, box: [near(l), near(t), near(r), near(b)], ratio: quarters % 2 ? Math.round(ratio * 1e6) / 1e6 : p.ratio, line: near(line) }
}

/** A photo: its pixels, what was read in it and how the sheet lies in it, if that was found. */
export type Shot = Page & { pixels: Pixels }
/** Two photos that overlap, by their number: about from the flat map of `a` to that of `b`, and some spots that are the same in both. */
type Link = Pick<Overlap, 'matrix' | 'pairs' | 'least' | 'most'> & { a: number; b: number }

// ---------------------------------------------------------------- exactly where

/** A line of text is drawn so many pixels high to compare it. */
const HIGH = 13
/** What is compared: half its width and height, and how far around it is looked for it, in such pixels: first only the words say where, then what was found. */
const HALF: XY = [22, 14], REACH: XY[] = [[20, 12], [8, 6]]
/** So many spots for each two photos at most. */
const SPOTS = 420
/** How alike (-1 to 1) a spot has to be there, and how much more than anywhere else around. */
const ALIKE = 0.6, CLEARLY = 0.06
/** So few spots don't say how two photos lie to each other. */
const FEW = 6
/** So little difference between light and dark is nothing to compare. */
const PLAIN = 9

/** One plane, how bright it is. `seen`: where the photo shows it. */
type Gray = { v: Float32Array; seen: Uint8Array }
function grayOf({ pixels }: Shot, w: number, h: number, at: (x: number, y: number) => XY): Gray {
  const { data } = drawFrom(pixels, w, h, at, true), v = new Float32Array(w * h), seen = new Uint8Array(w * h)
  for (let i = 0; i < v.length; i++) {
    v[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.6 + data[i * 4 + 2] * 0.1
    seen[i] = data[i * 4 + 3] ? 1 : 0
  }
  return { v, seen }
}

/** The same spot in two photos, each in its flat map. */
type Same = { a: XY; b: XY; sure: number }

/** Where small pieces of one photo are in the other. `line`: how high a line of text is in the first. `share`: how many of them were found, 0 to 1. */
function sameSpots(one: Shot, two: Shot, { matrix, pairs }: Link, line: number): { spots: Same[]; share: number } {
  let found: { spots: Same[]; share: number } = { spots: [], share: 0 }
  for (const [round, reach] of REACH.entries()) {
    const way = round ? wayThrough(found.spots.map((s) => ({ from: s.a, to: s.b })), matrix, one.paper?.ratio ?? one.pixels.w / one.pixels.h, line) : wayThrough(pairs, matrix, one.paper?.ratio ?? one.pixels.w / one.pixels.h, line)
    found = spotsAlong(one, two, matrix, way, line, reach)
    if (found.spots.length < FEW) break
  }
  return found
}
function spotsAlong(one: Shot, two: Shot, matrix: Matrix, way: (at: XY) => XY, line: number, reach: XY): { spots: Same[]; share: number } {
  const A = one.paper ?? wholePhoto(one.pixels.w / one.pixels.h), B = two.paper ?? wholePhoto(two.pixels.w / two.pixels.h), a = paperMap(A), b = paperMap(B)
  if (!a || !b) return { spots: [], share: 0 }
  const k = HIGH / line, high = 1 / A.ratio
  // only the part of the first both show
  const back = inverse(matrix), rim = Array.from({ length: 40 }, (_, i): XY => { const t = (i % 10) / 10, s = Math.floor(i / 10); return s === 0 ? [t, 0] : s === 1 ? [1, t] : s === 2 ? [1 - t, 1] : [0, 1 - t] }).map(([u, v]) => apply(back, [u, v / B.ratio]))
  const x0 = Math.max(0, Math.min(...rim.map((p) => p[0]))), x1 = Math.min(1, Math.max(...rim.map((p) => p[0]))), y0 = Math.max(0, Math.min(...rim.map((p) => p[1]))), y1 = Math.min(high, Math.max(...rim.map((p) => p[1])))
  const w = Math.round((x1 - x0) * k), h = Math.round((y1 - y0) * k)
  if (w < 2 * HALF[0] || h < 2 * HALF[1] || w * h > 2e7) return { spots: [], share: 0 }
  const own = (x: number, y: number): XY => [x0 + x / k, y0 + y / k]
  const ga = grayOf(one, w, h, (x, y) => { const [u, v] = own(x, y); return a(u, v * A.ratio) })
  const gb = grayOf(two, w, h, (x, y) => { const [u, v] = way(own(x, y)); return b(u, v * B.ratio) })
  // ---- spots with something on them, spread over all of it
  const [hw, hh] = HALF, every = Math.max(hh, Math.sqrt((w * h) / (SPOTS * 1.6))), all: { x: number; y: number }[] = []
  for (let y = hh; y < h - hh; y += every) for (let x = hw; x < w - hw; x += every) all.push({ x: Math.round(x), y: Math.round(y) })
  const spots: (Same & { dx: number; dy: number })[] = []
  let asked = 0
  for (const { x, y } of all) {
    const t: number[] = [], spot: number[] = []
    let sum = 0, squares = 0, whole = true
    for (let j = -hh; j <= hh && whole; j += 2) for (let i = -hw; i <= hw; i += 2) {
      const n = (y + j) * w + x + i
      if (!ga.seen[n]) { whole = false; break }
      t.push(ga.v[n])
      spot.push(j * w + i)
      sum += ga.v[n]
      squares += ga.v[n] ** 2
    }
    const n = t.length, mean = sum / n, spread = Math.sqrt(Math.max(0, squares / n - mean * mean))
    if (!whole || spread < PLAIN || !gb.seen[y * w + x]) continue
    const score = (dx: number, dy: number, half = false): number => {
      const cx = x + dx, cy = y + dy
      if (cx - hw < 0 || cy - hh < 0 || cx + hw >= w || cy + hh >= h) return -2
      const at = cy * w + cx
      if (!gb.seen[at + spot[0]] || !gb.seen[at + spot[n - 1]] || !gb.seen[at - hh * w + hw] || !gb.seen[at + hh * w - hw]) return -2
      let s = 0, q = 0, m = 0
      const jump = half ? 2 : 1
      let c = 0
      for (let i = 0; i < n; i += jump) { const v = gb.v[at + spot[i]]; s += v; q += v * v; m += v * (t[i] - mean); c++ }
      const own = Math.sqrt(Math.max(1e-6, q / c - (s / c) ** 2))
      return m / c / own / spread
    }
    // every second pixel first, then all around the best one
    let best = -2, bx = 0, by = 0, other = -2
    const rough: [number, number, number][] = []
    for (let dy = -reach[1]; dy <= reach[1]; dy += 2) for (let dx = -reach[0]; dx <= reach[0]; dx += 2) rough.push([dx, dy, score(dx, dy, true)])
    for (const [dx, dy, s] of rough) if (s > best) [best, bx, by] = [s, dx, dy]
    if (best === -2) continue
    asked++
    for (const [dx, dy, s] of rough) if (Math.abs(dx - bx) + Math.abs(dy - by) > 6) other = Math.max(other, s)
    best = -2
    for (let dy = by - 1, cy = by, cx = bx; dy <= cy + 1; dy++) for (let dx = cx - 1; dx <= cx + 1; dx++) { const s = score(dx, dy); if (s > best) [best, bx, by] = [s, dx, dy] }
    if (best < ALIKE || best - other < CLEARLY) continue
    // between two pixels
    const part = (l: number, r: number) => { const d = l + r - 2 * best; return l > -2 && r > -2 && d < -1e-6 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * d))) : 0 }
    const fx = bx + part(score(bx - 1, by), score(bx + 1, by)), fy = by + part(score(bx, by - 1), score(bx, by + 1))
    spots.push({ a: own(x, y), b: way(own(x + fx, y + fy)), sure: best, dx: fx, dy: fy })
  }
  // ---- those that went another way than most around them took something else for the same
  const near = spots.map((s) => {
    const around = spots.map((o) => ({ o, d: (o.a[0] - s.a[0]) ** 2 + (o.a[1] - s.a[1]) ** 2 })).sort((p, q) => p.d - q.d).slice(0, 11).map(({ o }) => o), mid = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1]
    return Math.hypot(mid(around.map((o) => o.dx)) - s.dx, mid(around.map((o) => o.dy)) - s.dy) < HIGH * 0.3
  })
  const good = spots.filter((_, i) => near[i])
  return { spots: good.map(({ a, b, sure }) => ({ a, b, sure })), share: asked ? good.length / asked : 0 }
}

// ---------------------------------------------------------------- where the sheet itself ends

const SIDES = ['left', 'top', 'right', 'bottom'] as const
type Side = (typeof SIDES)[number]
/** Where a side is, a bit further in or out. */
const onSide = (side: Side, t: number, into: number): XY => (side === 'left' ? [into, t] : side === 'right' ? [1 - into, t] : side === 'top' ? [t, into] : [t, 1 - into])
/** Which sides of a sheet in a photo are its own edge, and not only where the photo ends: beside them something else is to be seen. */
function edgesOf({ pixels: p, paper }: Shot): Record<Side, boolean> {
  const at = paper && paperMap(paper), look = (u: number, v: number) => {
    const [x, y] = at!(u, v), px = Math.floor((x / 100) * p.w), py = Math.floor((y / 100) * p.h)
    if (px < 1 || py < 1 || px >= p.w - 1 || py >= p.h - 1) return undefined
    return [0, 1, 2].map((c) => p.data[(py * p.w + px) * 4 + c])
  }
  return Object.fromEntries(SIDES.map((side) => {
    let other = 0
    for (let i = 0; i < 40 && at; i++) {
      const t = (i + 0.5) / 40, k = side === 'top' || side === 'bottom' ? paper.ratio : 1, out = [0.012, 0.018, 0.025].map((d) => look(...onSide(side, t, -d * k))), into = [0.01, 0.018, 0.026].map((d) => look(...onSide(side, t, d * k)))
      if (out.some((c) => !c) || into.some((c) => !c)) continue
      const mid = (c: number, of: (number[] | undefined)[]) => of.map((v) => v![c]).sort((a, b) => a - b)[1]
      if (Math.hypot(...[0, 1, 2].map((c) => mid(c, out) - mid(c, into))) > 26) other++
    }
    return [side, other >= 24]
  })) as Record<Side, boolean>
}

// ---------------------------------------------------------------- all of them at once

/** What it costs when edges of the sheet don't lie on one line. */
const EDGE = 1.5
/** So much of what both show has to be the same in the pictures; and that together with how much of what was read is. Two receipts of one shop have a lot in common: about 0.5 and 0.6. */
const SHARE = 0.35, TOGETHER = 1.2, HAND = 0.25
/** Photos of all of it from about as far add nothing. */
const MORE = 1.12, NEARER = 1.25

export type Joined = { /** numbers of the photos */ of: number[]; pieces: Omit<Piece, 'all' | 'auto'>[] }
/** Puts those together that belong together. Those are left out that don't, or of which one shows as much by itself. `hand`: whether somebody said of two that they do. */
export function joinPages(shots: Shot[], hand: (a: number, b: number) => boolean = () => false): Joined[] {
  const asTies = (of: Shot[], only?: Set<number>): Tie[] => {
    const words = of.map(wordsOn), high = words.map((w) => w.map((o) => o.high).sort((a, b) => a - b)[w.length >> 1])
    return of.flatMap((one, a) => of.flatMap((two, b): Tie[] => {
      if (b <= a || (only && !only.has(a) && !only.has(b))) return []
      const o = overlapOf(one, two, [words[a], words[b]])
      if (!belongs(o, hand(a, b))) return []
      const l: Link = { a, b, matrix: o.matrix, pairs: o.pairs, least: o.least, most: o.most }
      return [{ ...l, ...sameSpots(one, two, l, high[a]) }]
    }))
  }
  let now = shots, ties = asTies(shots)
  // ---- where a sheet goes on beyond the photo its bends are sometimes only made up: then it fits better without them
  const bad = new Set(ties.filter((t) => t.share < UNSURE).flatMap((t) => [t.a, t.b]).filter((i) => shots[i].paper?.bend))
  if (bad.size) {
    const flat = shots.map((s, i): Shot => (bad.has(i) ? { ...s, paper: { corners: s.paper!.corners, ratio: s.paper!.ratio } } : s)), again = [...ties.filter((t) => !bad.has(t.a) && !bad.has(t.b)), ...asTies(flat, bad)]
    const all = (of: Tie[]) => of.reduce((sum, t) => sum + t.share, 0)
    if (all(again) > all(ties) * 1.15) [now, ties] = [flat, again]
  }
  const found = ties.filter((t) => t.spots.length >= FEW && (hand(t.a, t.b) ? t.share >= HAND : t.share >= SHARE && t.share + (t.least + t.most) / 2 >= TOGETHER))
  // ---- which of them make one sheet
  const group = shots.map((_, i) => i)
  for (const l of found) { const from = group[l.a], to = group[l.b]; group.forEach((g, i) => g === from && (group[i] = to)) }
  return [...new Set(group)].flatMap((g) => {
    const of = group.flatMap((x, i) => (x === g ? [i] : []))
    return (of.length > 1 && joinedOf(now, of, found.filter((l) => of.includes(l.a)), of.some((a) => of.some((b) => a < b && hand(a, b))))) || []
  })
}
/** So little of them the same: perhaps they only aren't flat as it was thought. */
const UNSURE = 0.5
type Tie = Link & { spots: Same[]; share: number }
/** What it costs when a line of text isn't level, and when words both photos have don't lie on each other. */
const LEVEL = 2, WORD = 0.12
/** So much of a photo, to each side, the spots have to cover to say all about how it is stretched. */
const COVERED = 0.6
/** Steeper (in radians) it is no line that should be level. */
const STEEP = 0.25
function joinedOf(shots: Shot[], of: number[], ties: Tie[], hand: boolean): Joined | undefined {
  const papers = shots.map((s) => s.paper ?? wholePhoto(s.ratio)), text = new Map(of.map((i) => [i, linesOn(shots[i])]))
  // ---- how they lie to each other, about: from the one that shows the most
  const onto = (l: Tie, child: number): Matrix => {
    const pairs = l.spots.map(({ a, b }): Pair => (child === l.a ? { from: a, to: b } : { from: b, to: a })), long = (c: 0 | 1) => { const all = pairs.map((p) => p.from[c]); return Math.max(...all) - Math.min(...all) }
    // only of one that lies nearly all in the other one it is known how it has to be stretched
    const all = long(0) > COVERED && long(1) * papers[child].ratio > COVERED
    return (all && bestMatrix(pairs, 1, 1 / papers[child].ratio)) || matrixFor(pairs, papers[l.a] === shots[l.a].paper && papers[l.b] === shots[l.b].paper ? 'same' : 'seen')!
  }
  const placed = (from: number) => {
    const at = new Map<number, Matrix>([[from, levelOf(text.get(from)!)]]), order = ties.slice().sort((x, y) => y.spots.length - x.spots.length)
    for (;;) {
      const next = order.find((l) => at.has(l.a) !== at.has(l.b))
      if (!next) return at
      const child = at.has(next.b) ? next.a : next.b
      at.set(child, times(at.get(child === next.a ? next.b : next.a)!, onto(next, child)))
    }
  }
  const sizeIn = (m: Matrix, i: number) => { const [o, x, y] = ([[0.5, 0.5], [0.51, 0.5], [0.5, 0.51]] as XY[]).map(([u, v]) => apply(m, [u, v / papers[i].ratio])); return (Math.hypot(x[0] - o[0], x[1] - o[1]) * Math.hypot(y[0] - o[0], y[1] - o[1])) * 1e4 }
  const some = placed(of[0]), first = of.reduce((best, i) => (sizeIn(some.get(i)!, i) > sizeIn(some.get(best)!, best) ? i : best)), about = placed(first)
  // ---- each bent a little: [photo, spot of its grid]
  const nth = new Map(of.map((id, n) => [id, n])), line = text.get(first)!.map((l) => l.high).sort((a, b) => a - b)[text.get(first)!.length >> 1], edges = new Map(of.map((i) => [i, edgesOf(shots[i])]))
  const spotOf = (i: number, [x, y]: XY) => inGrid(x, y * papers[i].ratio, nth.get(i)! * N)
  const ends = of.length * N, all = ends + 4
  const solved = ([0, 1] as const).map((c) => {
    const rows: Row[] = []
    for (const i of of) {
      rows.push(...smoothRows(nth.get(i)! * N, i === first ? AWAY * 20 : AWAY))
      // edges of the sheet: all on one line, wherever that is
      for (const [n, side] of SIDES.entries()) {
        if (n % 2 !== c || !edges.get(i)![side]) continue
        for (let t = 0.05; t < 1; t += 0.1) {
          const [u, v] = onSide(side, t, 0), p: XY = [u, v / papers[i].ratio], { at, k } = spotOf(i, p)
          rows.push({ at: [...at, ends + n], k: [...k, -1], is: -apply(about.get(i)!, p)[c], w: EDGE })
        }
      }
    }
    // lines of text: level
    const level = (i: number, from: XY, to: XY, much = 1): Row[] => {
      const p = apply(about.get(i)!, from), q = apply(about.get(i)!, to), a = spotOf(i, from), b = spotOf(i, to)
      if (Math.abs(Math.atan2(q[1] - p[1], q[0] - p[0])) < STEEP && q[0] - p[0] > 3 * line) return [{ at: [...a.at, ...b.at], k: [...a.k, ...b.k.map((v) => -v)], is: q[1] - p[1], w: much * LEVEL * Math.min(1, 30 / text.get(i)!.length) }]
      return []
    }
    if (c) for (const i of of) for (const l of text.get(i)!) if (l.sure) rows.push(...level(i, l.from, l.to))
    for (let n = 0; n < 4; n++) rows.push({ at: [ends + n], k: [1], is: 0, w: 1e-6 })
    const same = ties.flatMap((l) => l.spots.map((s): Row => {
      const a = spotOf(l.a, s.a), b = spotOf(l.b, s.b)
      return { at: [...a.at, ...b.at], k: [...a.k, ...b.k.map((v) => -v)], is: apply(about.get(l.b)!, s.b)[c] - apply(about.get(l.a)!, s.a)[c], w: (s.sure ** 2 * 60) / Math.max(60, l.spots.length) }
    }))
    // the words as well, where the pictures say nothing. How far along its line one is was only counted
    if (c) for (const l of ties) for (const p of l.pairs) {
      const a = spotOf(l.a, p.from), b = spotOf(l.b, p.to)
      same.push({ at: [...a.at, ...b.at], k: [...a.k, ...b.k.map((v) => -v)], is: apply(about.get(l.b)!, p.to)[c] - apply(about.get(l.a)!, p.from)[c], w: WORD })
    }
    if (!c) return settled(rows, same, all, line * 0.12)
    // and so is what stands in one row, like the things on a receipt and their prices. Which those are is only clear once all is about level: until then the short ones help that were only taken for level
    const short = of.map((i) => text.get(i)!.flatMap((l) => (l.sure ? [] : level(i, l.from, l.to, 0.4))))
    const once = settled([...rows, ...short.flat()], same, all, line * 0.12)
    const beside = rowsOf(of.map((i) => text.get(i)!.map((l) => {
      const to = (p: XY): XY => { const { at, k } = spotOf(i, p), [x, y] = apply(about.get(i)!, p); return [x, y + at.reduce((sum, m, j) => sum + k[j] * once[m], 0)] }
      return { line: l, from: to(l.from), to: to(l.to) }
    })), line).map((found, n) => (found.length < 4 ? short[n] : found.flatMap(([a, b]) => level(of[n], a, b))))
    return settled([...rows, ...beside.flat()], same, all, line * 0.12)
  })
  const grids = of.map((_, n) => Float32Array.from({ length: N * 2 }, (_, i) => solved[i % 2][n * N + (i >> 1)]))
  /** From the flat map of a photo to the whole sheet, in widths of the first. */
  const to = (i: number, [x, y]: XY): XY => {
    const [dx, dy] = onGrid(grids[nth.get(i)!], GX, GY, 2, Math.max(-0.2, Math.min(1.2, x)), Math.max(-0.2, Math.min(1.2, y * papers[i].ratio))), [u, v] = apply(about.get(i)!, [x, y])
    return [u + dx, v + dy]
  }
  const backs = new Map(of.map((i) => [i, inverse(about.get(i)!)])), from = (i: number, p: XY): XY => {
    let at = apply(backs.get(i)!, p)
    for (let n = 0; n < 8; n++) {
      const [dx, dy] = onGrid(grids[nth.get(i)!], GX, GY, 2, Math.max(-0.2, Math.min(1.2, at[0])), Math.max(-0.2, Math.min(1.2, at[1] * papers[i].ratio)))
      at = apply(backs.get(i)!, [p[0] - dx, p[1] - dy])
    }
    return at
  }

  // ---- the whole sheet: its own edges where they are seen, else as far as the photos go
  const rims = new Map(of.map((i) => {
    // past its corners a photo shows a bit more of a sheet that goes on beyond it
    const e = edges.get(i)!, room = Object.fromEntries(SIDES.map((s) => [s, e[s] ? 0 : spare(shots[i], papers[i], s)])) as Record<Side, number>
    return [i, ([[-room.left, -room.top], [1 + room.right, -room.top], [1 + room.right, 1 + room.bottom], [-room.left, 1 + room.bottom]] as XY[]).map(([u, v]): XY => to(i, [u, v / papers[i].ratio]))]
  }))
  const whole = SIDES.map((side, n) => {
    if (of.some((i) => edges.get(i)![side])) return solved[n % 2][ends + n]
    const sheets = of.filter((i) => shots[i].paper), ends_ = (sheets.length ? sheets : of).flatMap((i) => rims.get(i)!.map((p) => p[n % 2]))
    return n < 2 ? Math.min(...ends_) : Math.max(...ends_)
  })
  const [left, top, right, bottom] = whole, wide = right - left, high = bottom - top, every = SIDES.every((s) => of.some((i) => edges.get(i)![s]))
  if (!(wide > 0.3 && high > 0)) return undefined
  const raw = wide / high, pieces = of.map((i) => {
    const r = rims.get(i)!, part = (v: number) => Math.max(0, Math.min(1, v)), xs = r.map((p) => (p[0] - left) / wide), ys = r.map((p) => (p[1] - top) / high)
    const box: Piece['box'] = [part(Math.min(...xs)), part(Math.min(...ys)), part(Math.max(...xs)), part(Math.max(...ys))], at = paperMap(papers[i])!
    const sheet = paperFrom((s, t) => {
      const [x, y] = from(i, [left + (box[0] + (box[2] - box[0]) * s) * wide, top + (box[1] + (box[3] - box[1]) * t) * high])
      return at(x, y * papers[i].ratio)
    })
    return sheet && { ...sheet, ratio: every ? paperSize(raw) : Math.round(raw * 1000) / 1000, box: box.map((v) => Math.round(v * 1e5) / 1e5) as Piece['box'], line: Math.round((line / wide) * 1e4) / 1e4 }
  })
  if (pieces.some((p) => !p)) return undefined
  // ---- is that more than one of them shows by itself
  const area = (b: Piece['box']) => (b[2] - b[0]) * (b[3] - b[1]), areas = pieces.map((p) => area(p!.box)), sharp = pieces.map((p, n) => pixelsOf(shots[of[n]].pixels, p!))
  const largest = areas.indexOf(Math.max(...areas))
  if (!hand && 1 / areas[largest] < MORE && !sharp.some((s) => s > sharp[largest] * NEARER)) return undefined
  return { of, pieces: pieces as Joined['pieces'] }
}

/** So many lines one side of the sheet may seem to be higher than the other, in such steps. */
const LEAN = 1.2, LEANS = 25
type Placed = { /** as it is on the photo */ line: Line; /** where it lies on the whole sheet, about */ from: XY; to: XY }
/**
 * For each photo the middles of two pieces of text that stand in one row, with nothing between them.
 *
 * Words are short, and what is a bit off at one side is a whole line off at the other: then the next price seems to
 * be the right one. So how much the rows lean is found for the whole sheet at once. It changes only slowly from the top
 * to the bottom, and where it is right the most of them have something beside them.
 */
function rowsOf(photos: Placed[][], high: number): [XY, XY][][] {
  const mid = (a: XY, b: XY): XY => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], lean = (k: number) => ((k / (LEANS - 1)) * 2 - 1) * LEAN * high
  // letters that stand below each other were read as one word, like the same one at the end of every row: in no row at all
  const all = photos.map((list) => list.filter((p) => p.to[0] - p.from[0] > p.line.high * 0.8 || p.line.text.length < 2).map((p) => ({ ...p, mid: mid(p.from, p.to) })))
  type One = (typeof all)[number][number]
  /** How far from level these two are, in lines, should the sheet lean like that. */
  const off = (l: One, o: One, k: number) => (o.mid[1] - l.mid[1] - lean(k) * (o.mid[0] - l.mid[0])) / high
  const beside = all.map((list) => new Map(list.map((l) => [l, list.filter((o) => o.from[0] > l.to[0] && Math.abs(o.mid[1] - l.mid[1]) < (LEAN + 0.5) * high)])))
  const ys = all.flat().map((l) => l.mid[1]), top = Math.min(...ys), rows = Math.round((Math.max(...ys) - top) / high) + 1, row = (l: One) => Math.round((l.mid[1] - top) / high)
  if (!(rows > 0)) return photos.map(() => [])
  const good = Array.from({ length: rows }, () => new Float64Array(LEANS))
  for (const [n, list] of all.entries()) for (const l of list) for (let k = 0; k < LEANS; k++) {
    const best = Math.min(...beside[n].get(l)!.map((o) => Math.abs(off(l, o, k)))), long = l.to[0] - l.from[0]
    if (best < 0.3) good[row(l)][k] += 1 - (best / 0.3) ** 2
    // a long line says itself how it lies
    if (l.line.sure) good[row(l)][k] -= Math.min(1, (long / 0.5) ** 2) * Math.min(1, (((l.to[1] - l.from[1] - lean(k) * long) / high) / 0.3) ** 2)
  }
  // the best way from the top to the bottom
  const came: Int8Array[] = []
  let sum = good[0]
  for (let r = 1; r < rows; r++) {
    const from = new Int8Array(LEANS), last = sum
    sum = good[r].map((g, k) => {
      for (let j = 0; j < LEANS; j++) if (last[j] - Math.abs(j - k) * 0.5 > last[from[k]] - Math.abs(from[k] - k) * 0.5) from[k] = j
      return g + last[from[k]] - Math.abs(from[k] - k) * 0.5
    })
    came.push(from)
  }
  const leans = new Int8Array(rows)
  leans[rows - 1] = sum.indexOf(Math.max(...sum))
  for (let r = rows - 1; r > 0; r--) leans[r - 1] = came[r - 1][leans[r]]
  return all.map((list, n) => list.flatMap((l): [XY, XY][] => {
    const k = leans[row(l)], o = beside[n].get(l)!.filter((o) => Math.abs(off(l, o, k)) < 0.3).sort((a, b) => a.from[0] - b.from[0])[0]
    return o ? [[mid(l.line.from, l.line.to), mid(o.line.from, o.line.to)]] : []
  }))
}

/** Turns a flat map so that what is written on it is level. */
function levelOf(text: Line[]): Matrix {
  const all = text.filter((l) => l.sure).map(({ from, to }) => ({ a: Math.atan2(to[1] - from[1], to[0] - from[0]), long: Math.hypot(to[0] - from[0], to[1] - from[1]) })).filter(({ a }) => Math.abs(a) < STEEP), sum = all.reduce((s, l) => s + l.long, 0), a = sum ? -all.reduce((s, l) => s + l.a * l.long, 0) / sum : 0
  return [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1]
}

/** How much further than the corners that were found a photo goes on at a side, as a share of the sheet. */
function spare({ pixels: p }: Shot, paper: Paper, side: Side): number {
  const at = paperMap(paper)!
  let most = 0
  for (const t of [0.05, 0.25, 0.5, 0.75, 0.95])
    for (let d = 0.01; d <= 0.14; d += 0.01) {
      const [x, y] = at(...onSide(side, t, -d))
      if (x < 0 || y < 0 || x > 100 || y > 100) break
      most = Math.max(most, d)
    }
  return p.w ? most : 0
}

/** Pixels of the photo in one width of the whole sheet, in the middle of what it shows. */
export function pixelsOf({ w, h }: { w: number; h: number }, { corners, bend, box }: Pick<Piece, 'corners' | 'bend' | 'box'>): number {
  const at = paperMap({ corners, bend })
  if (!at) return 0
  const a = at(0.4, 0.5), b = at(0.6, 0.5)
  return Math.hypot(((a[0] - b[0]) / 100) * w, ((a[1] - b[1]) / 100) * h) / 0.2 / (box[2] - box[0])
}
