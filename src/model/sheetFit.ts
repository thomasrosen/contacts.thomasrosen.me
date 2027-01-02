import type { Sheet } from './media'
import { onPaper, paperMap, type Paper } from './paperFit'
import { projectionsFor, type Projection } from './projections'

/*
 * How a picture of a map (a photographed board, a scan, a screenshot) lies on the world: from
 * points known in both follows where every spot of the picture is, and the other way round.
 *
 * The world is in Web Mercator here, 0 to 1 from west to east and from north to south, like the
 * tiles. A picture seen at an angle fits by a perspective; what is left over at the points (hand
 * drawn maps are never exact) is bent away softly between them. Where the edge of the board or the
 * sheet is known (`paper`), the picture is made straight and flat first: then two points are enough. Maps of countries and the whole
 * world may be made flat in another way than this one (projections.ts).
 */

export type XY = [x: number, y: number]
export type LngLat = [lng: number, lat: number]
/** Row by row, for [x, y, 1]. */
export type Matrix = number[]
export type Pair = { from: XY; to: XY }

export const toWorld = ([lng, lat]: LngLat): XY => {
  const s = Math.sin((lat * Math.PI) / 180)
  return [(lng + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)]
}
export const fromWorld = ([x, y]: XY): LngLat => [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI]
/** Metres in one unit of the world at this height. */
export const metresAt = (y: number) => 40_075_017 / Math.cosh(Math.PI * (1 - 2 * y))

export const apply = (m: Matrix, [x, y]: XY): XY => {
  const w = m[6] * x + m[7] * y + m[8]
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]
}
export const times = (a: Matrix, b: Matrix): Matrix => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]))
export function inverse([a, b, c, d, e, f, g, h, i]: Matrix): Matrix {
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det)
}

/** Solves A x = b; undefined when there is no single answer. */
export function solve(A: number[][], b: number[]): number[] | undefined {
  const n = b.length, m = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let best = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r
    if (Math.abs(m[best][c]) < 1e-11) return undefined
    ;[m[c], m[best]] = [m[best], m[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const k = m[r][c] / m[c][c]
      if (k) for (let j = c; j <= n; j++) m[r][j] -= k * m[c][j]
    }
  }
  return m.map((row, i) => row[n] / row[i])
}
/** The best answer for more equations than unknowns. */
function leastSquares(rows: number[][], values: number[]) {
  const n = rows[0].length
  const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => rows.reduce((s, r) => s + r[i] * r[j], 0)))
  return solve(A, Array.from({ length: n }, (_, i) => rows.reduce((s, r, k) => s + r[i] * values[k], 0)))
}

/** Moves points around their middle and makes them about 1 big: numbers one can calculate with. */
function centred(points: XY[]): Matrix {
  const mx = points.reduce((s, p) => s + p[0], 0) / points.length, my = points.reduce((s, p) => s + p[1], 0) / points.length
  const size = Math.sqrt(points.reduce((s, p) => s + (p[0] - mx) ** 2 + (p[1] - my) ** 2, 0) / points.length) || 1
  return [1 / size, 0, -mx / size, 0, 1 / size, -my / size, 0, 0, 1]
}

/** same: moved, turned, bigger · slanted: also pulled in one direction · seen: also seen at an angle */
export type Kind = 'same' | 'slanted' | 'seen'
const LEAST: Record<Kind, number> = { same: 2, slanted: 3, seen: 4 }

/** The way from one to the other that fits the pairs best. */
export function matrixFor(pairs: Pair[], kind: Kind): Matrix | undefined {
  if (pairs.length < LEAST[kind]) return undefined
  const A = centred(pairs.map((p) => p.from)), B = centred(pairs.map((p) => p.to))
  const rows: number[][] = [], values: number[] = []
  for (const p of pairs) {
    const [x, y] = apply(A, p.from), [u, v] = apply(B, p.to)
    if (kind === 'same') rows.push([x, -y, 1, 0], [y, x, 0, 1])
    else if (kind === 'slanted') rows.push([x, y, 1, 0, 0, 0], [0, 0, 0, x, y, 1])
    else rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y])
    values.push(u, v)
  }
  const s = leastSquares(rows, values)
  if (!s) return undefined
  const m = kind === 'same' ? [s[0], -s[1], s[2], s[1], s[0], s[3], 0, 0, 1] : kind === 'slanted' ? [...s, 0, 0, 1] : [...s, 1]
  return times(inverse(B), times(m, A))
}

const off = (m: Matrix, p: Pair) => {
  const [x, y] = apply(m, p.from)
  return Math.hypot(x - p.to[0], y - p.to[1])
}
/** Numbers that are free in each of them; a point gives two. */
const FREE: Record<Kind, number> = { same: 4, slanted: 6, seen: 8 }
/** How far off the points are where it was free to choose: a freer one runs closer through them anyway. */
function wrong(pairs: Pair[], kind: Kind, m = matrixFor(pairs, kind)) {
  const spare = 2 * pairs.length - FREE[kind]
  return m && spare > 0 ? Math.sqrt(pairs.reduce((sum, p) => sum + off(m, p) ** 2, 0) / spare) : Infinity
}

/** Whether a picture of w × h px could be seen like that: not mirrored, not pulled apart, not from the side. */
export function possible(m: Matrix, w: number, h: number) {
  const step = Math.max(w, h) / 1000, sizes: number[] = []
  for (const [x, y] of [[0, 0], [w, 0], [w, h], [0, h], [w / 2, h / 2]] as XY[]) {
    if (m[6] * x + m[7] * y + m[8] <= 0) return false
    const o = apply(m, [x, y]), a = apply(m, [x + step, y]), b = apply(m, [x, y + step])
    const ax = a[0] - o[0], ay = a[1] - o[1], bx = b[0] - o[0], by = b[1] - o[1], area = ax * by - ay * bx
    // the longest and the shortest a small circle there gets
    const sum = ax * ax + ay * ay + bx * bx + by * by, d = Math.sqrt(Math.max(0, sum * sum - 4 * area * area))
    if (!(area > 0) || (sum + d) / (sum - d) > 2.6 ** 2) return false
    sizes.push(area)
  }
  return Math.max(...sizes) / Math.min(...sizes) < 12
}

/** The simplest way that fits: a freer one only where it is right about more points than it has to be. `straight`: it is not seen at an angle any more, so four points don't have to say how. */
export function bestMatrix(pairs: Pair[], w: number, h: number, straight = false): Matrix | undefined {
  const n = pairs.length
  const same = matrixFor(pairs, 'same')
  if (n < 3 || !same) return same
  const of = (kind: Kind) => {
    const m = matrixFor(pairs, kind)
    return m && m.every(Number.isFinite) && possible(m, w, h) ? m : undefined
  }
  if (n < (straight ? 4 : 5)) return (n === 4 && of('seen')) || of('slanted') || same
  let best = same, error = wrong(pairs, 'same', same)
  for (const kind of ['slanted', 'seen'] as const) {
    const m = n > LEAST[kind] && of(kind)
    if (!m) continue
    const e = wrong(pairs, kind, m)
    if (e < error * 0.9 || e < 1e-12) [best, error] = [m, e]
  }
  return best
}

const BIG_MAP: Projection = { on: toWorld, off: fromWorld }
/** The way the earth was made flat for a picture that foretells its markers clearly best; with two of them nobody can tell. */
function projectionOf(spots: { from: XY; at: LngLat }[]): Projection {
  let best = BIG_MAP, error = Infinity
  if (spots.length < 3) return best
  for (const p of [BIG_MAP, ...projectionsFor(spots.map((s) => s.at))]) {
    const pairs = spots.map((s): Pair => ({ from: s.from, to: p.on(s.at) }))
    const e = Math.min(...(['same', 'slanted'] as const).map((kind) => wrong(pairs, kind)))
    if (e < error * 0.7) [best, error] = [p, e]
  }
  return best
}

/** What is left over at the points, spread softly over all between them (a thin plate that is bent). */
function bend(pairs: Pair[], m: Matrix): ((p: XY) => XY) | undefined {
  const n = pairs.length
  if (n < 4) return undefined
  const A = centred(pairs.map((p) => p.from)), at = pairs.map((p) => apply(A, p.from))
  const left = pairs.map((p) => {
    const [x, y] = apply(m, p.from)
    return [p.to[0] - x, p.to[1] - y]
  })
  const size = Math.max(...pairs.map((p) => Math.hypot(p.to[0] - pairs[0].to[0], p.to[1] - pairs[0].to[1])))
  const most = Math.max(...left.map(([x, y]) => Math.hypot(x, y)))
  if (most < size * 1e-6) return undefined
  const pull = (r2: number) => (r2 < 1e-12 ? 0 : r2 * Math.log(r2))
  const rows = at.map((p, i) => [...at.map((q, j) => pull((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) + (i === j ? 1e-6 : 0)), 1, p[0], p[1]])
  for (const k of [0, 1, 2]) rows.push([...at.map((p) => [1, p[0], p[1]][k]), 0, 0, 0])
  const [sx, sy] = [0, 1].map((c) => solve(rows, [...left.map((l) => l[c] / size), 0, 0, 0]))
  if (!sx || !sy) return undefined
  return (p) => {
    const [x, y] = apply(A, p)
    let dx = sx[n] + sx[n + 1] * x + sx[n + 2] * y, dy = sy[n] + sy[n + 1] * x + sy[n + 2] * y
    for (let i = 0; i < n; i++) {
      const u = pull((x - at[i][0]) ** 2 + (y - at[i][1]) ** 2)
      dx += sx[i] * u
      dy += sy[i] * u
    }
    return [dx * size, dy * size]
  }
}

export type Fit = {
  /** percent of the picture → world */
  to: (p: XY) => XY
  from: (p: XY) => XY
  /** straight lines stay straight and parallel: drawn in one go */
  flat: boolean
  /** the edge of the part of the picture that is the map, in percent, its corners rounded already */
  area: XY[]
  /** west, north, east, south in the world */
  box: [number, number, number, number]
}

export const WHOLE: XY[] = [[0, 0], [100, 0], [100, 100], [0, 100]]
/** Spots along the edge of the area, at least every so many percent: bent, it is no longer straight. */
export function edge(area: XY[], every = 12): XY[] {
  return area.flatMap(([x, y], i) => {
    const [u, v] = area[(i + 1) % area.length], steps = Math.max(1, Math.ceil(Math.hypot(u - x, v - y) / every))
    return Array.from({ length: steps }, (_, k): XY => [x + ((u - x) * k) / steps, y + ((v - y) * k) / steps])
  })
}

/** Angles (degrees) from which on a corner is sharp no more, and is quite smooth: a board seen from the side has no right angles either. */
const SHARP = { four: [120, 150], more: [100, 118] } as const
/** Pointed corners lose their tip: so much of the sides, and below which angle. */
const TIP = 0.12, POINTED = 60
/**
 * The outline through some corners: right angles stay sharp, the flatter one is the smoother it
 * gets, so six or more points on the edge of a round map are a circle. `ratio`: width by height;
 * `within`: it ends where the picture does.
 */
export function outlineOf(area: XY[], ratio = 1, within = true): XY[] {
  const n = area.length, [from, to] = n > 4 ? SHARP.more : SHARP.four
  const at = area.map(([x, y]): XY => [x * ratio, y])
  const less = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]], long = (v: XY) => Math.hypot(v[0], v[1]) || 1e-9
  const corners = at.map((p, i) => {
    const a = less(p, at[(i + n - 1) % n]), b = less(at[(i + 1) % n], p)
    const angle = 180 - (Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / long(a) / long(b)))) * 180) / Math.PI
    // the way the circle through it and its neighbours goes there
    const [ka, kb] = [long(a) ** 2, long(b) ** 2]
    return { angle, smooth: Math.min(1, Math.max(0, (angle - from) / (to - from))), way: [a[0] / ka + b[0] / kb, a[1] / ka + b[1] / kb] as XY }
  })
  const out = at.flatMap((p, i): XY[] => {
    const j = (i + 1) % n, q = at[j], side = less(q, p), wide = long(side), own = corners[i], next = corners[j]
    const mix = ({ smooth, way }: (typeof corners)[number]): XY => {
      const w = long(way), d: XY = [(side[0] / wide) * (1 - smooth) + (way[0] / w) * smooth, (side[1] / wide) * (1 - smooth) + (way[1] / w) * smooth], l = long(d)
      // as long as the arc of a circle wants it
      const flat = Math.max(-0.5, (d[0] * side[0] + d[1] * side[1]) / l / wide), k = wide / (3 * ((1 + flat) / 2)) / l
      return [d[0] * k, d[1] * k]
    }
    const tip = (c: (typeof corners)[number]) => (c.angle < POINTED ? TIP : 0)
    if (!own.smooth && !next.smooth) {
      const s: XY = [p[0] + side[0] * tip(own), p[1] + side[1] * tip(own)], e: XY = [q[0] - side[0] * tip(next), q[1] - side[1] * tip(next)]
      if (!tip(next)) return [s]
      // around the tip of the next one
      const after = less(at[(j + 1) % n], q), f: XY = [q[0] + after[0] * TIP, q[1] + after[1] * TIP]
      return [s, ...[0, 0.25, 0.5, 0.75].map((t): XY => [0, 1].map((c) => (1 - t) ** 2 * e[c] + 2 * t * (1 - t) * q[c] + t * t * f[c]) as XY)]
    }
    const a = mix(own), b = mix(next), steps = 12
    return Array.from({ length: steps }, (_, k): XY => {
      const t = k / steps, u = 1 - t
      return [0, 1].map((c) => u ** 3 * p[c] + 3 * u * u * t * (p[c] + a[c]) + 3 * u * t * t * (q[c] - b[c]) + t ** 3 * q[c]) as XY
    })
  })
  return out.map(([x, y]) => (within ? inPicture([x / ratio, y]) : [x / ratio, y]))
}
const inPicture = (p: XY) => p.map((v) => Math.min(100, Math.max(0, v))) as XY

/** What is made of a picture before it is laid on the world: nothing, or the board or sheet in it, straight and flat. Both in percent. */
export type Flat = { /** width by height */ ratio: number; on: (p: XY) => XY; off: (p: XY) => XY }
/** So far beyond its edge (percent of the sheet) it still goes on in the same way; seen at an angle there is a horizon somewhere. */
const BEYOND = 60
/** `ratio`: of the picture. */
export function flatWay(ratio: number, paper?: Pick<Paper, 'corners' | 'bend' | 'ratio'>): Flat {
  const on = paper && onPaper(paper), off = paper && paperMap(paper), near = (v: number) => Math.min(1 + BEYOND / 100, Math.max(-BEYOND / 100, v / 100))
  if (!on || !off) return { ratio, on: (p) => p, off: (p) => p }
  return { ratio: paper.ratio, on: (p) => on(p).map((v) => v * 100) as XY, off: ([u, v]) => off(near(u), near(v)) }
}
/** The edge of the map in the picture (percent): on a bent sheet it is bent too, though only its corners are known. */
export const rimOf = (area: XY[], ratio: number, paper?: Paper): XY[] => {
  if (!paper) return outlineOf(area, ratio)
  const flat = flatWay(ratio, paper)
  return edge(outlineOf(area.map(flat.on), flat.ratio, false), 5).map((p) => inPicture(flat.off(p)))
}

const fits = new WeakMap<Sheet, { ratio: number; fit: Fit | undefined }>()
/** How a picture (its width by its height) lies on the world; undefined with fewer than two points. */
export function fitOf(sheet: Sheet | undefined, ratio: number): Fit | undefined {
  if (!sheet) return undefined
  const known = fits.get(sheet)
  if (known?.ratio === ratio) return known.fit
  const fit = makeFit(sheet, ratio)
  fits.set(sheet, { ratio, fit })
  return fit
}
function makeFit({ points, area: corners = WHOLE, paper }: Sheet, ratio: number): Fit | undefined {
  if (points.length < 2) return undefined
  const area = rimOf(corners, ratio, paper), flat = flatWay(ratio, paper)
  // in units that are as long across as down
  const real = (p: XY): XY => {
    const [x, y] = flat.on(p)
    return [x * flat.ratio, y]
  }
  const spots = points.map((p) => ({ from: real([p.x, p.y]), at: p.at })), way = projectionOf(spots)
  const pairs = spots.map(({ from, at }): Pair => ({ from, to: way.on(at) }))
  const m = bestMatrix(pairs, 100 * flat.ratio, 100, !!paper)
  if (!m || !m.every(Number.isFinite)) return undefined
  const back = inverse(m), soft = bend(pairs, m)
  const lay = (q: XY): XY => {
    const [x, y] = apply(m, q)
    if (!soft) return [x, y]
    const [dx, dy] = soft(q)
    return [x + dx, y + dy]
  }
  const on = (p: XY) => lay(real(p))
  const off = ([x, y]: XY): XY => {
    const q = apply(back, [x, y])
    // bent: step by step towards the spot that ends up there (Newton)
    for (let i = 0; soft && i < 12; i++) {
      const o = lay(q), a = lay([q[0] + 0.01, q[1]]), b = lay([q[0], q[1] + 0.01])
      const ax = a[0] - o[0], ay = a[1] - o[1], bx = b[0] - o[0], by = b[1] - o[1], det = ax * by - ay * bx, dx = x - o[0], dy = y - o[1]
      const u = ((dx * by - dy * bx) / det) * 0.01, v = ((ax * dy - ay * dx) / det) * 0.01, far = Math.hypot(u, v)
      if (!Number.isFinite(far) || far < 1e-4) break
      const k = Math.min(1, 40 / far)
      q[0] += u * k
      q[1] += v * k
    }
    return flat.off([q[0] / flat.ratio, q[1]])
  }
  const same = way === BIG_MAP, to = same ? on : (p: XY) => toWorld(way.off(on(p))), from = same ? off : (p: XY) => off(way.on(fromWorld(p)))
  const rim = edge(area).map(to), xs = rim.map((p) => p[0]), ys = rim.map((p) => p[1])
  if (!rim.every((p) => p.every(Number.isFinite))) return undefined
  return { to, from, area, flat: same && !soft && !paper && Math.abs(m[6]) + Math.abs(m[7]) < 1e-9, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
}

/** Whether a spot (percent) is on the map in the picture. */
export function onSheet(area: XY[], [x, y]: XY) {
  let inside = false
  area.forEach(([ax, ay], i) => {
    const [bx, by] = area[(i + 1) % area.length]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
  })
  return inside
}

/** The bounds of points, wider by a share of their size. */
export function boxOf(points: XY[], more: number) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1])
  const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], by = Math.max(b[2] - b[0], b[3] - b[1]) * more
  return [b[0] - by, b[1] - by, b[2] + by, b[3] + by]
}
