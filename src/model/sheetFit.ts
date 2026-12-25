import type { Sheet } from './media'

/*
 * How a picture of a map (a photographed board, a scan, a screenshot) lies on the world: from
 * points known in both follows where every spot of the picture is, and the other way round.
 *
 * The world is in Web Mercator here, 0 to 1 from west to east and from north to south, like the
 * tiles. A picture seen at an angle fits by a perspective; what is left over at the points (hand
 * drawn maps are never exact) is bent away softly between them.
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
/** How well each point is foretold by the others. */
function foretold(pairs: Pair[], kind: Kind) {
  let sum = 0
  for (let i = 0; i < pairs.length; i++) {
    const m = matrixFor(pairs.filter((_, j) => j !== i), kind)
    if (!m) return Infinity
    sum += off(m, pairs[i]) ** 2
  }
  return Math.sqrt(sum / pairs.length)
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

/** The simplest way that fits: a freer one only where it foretells points better, not just runs through them. */
export function bestMatrix(pairs: Pair[], w: number, h: number): Matrix | undefined {
  const n = pairs.length
  const same = matrixFor(pairs, 'same')
  if (n < 3 || !same) return same
  const of = (kind: Kind) => {
    const m = matrixFor(pairs, kind)
    return m && m.every(Number.isFinite) && possible(m, w, h) ? m : undefined
  }
  if (n < 5) return (n === 4 && of('seen')) || of('slanted') || same
  let best = same, error = foretold(pairs, 'same')
  for (const kind of ['slanted', 'seen'] as const) {
    const m = n > LEAST[kind] && of(kind)
    if (!m) continue
    const e = foretold(pairs, kind)
    if (e < error * 0.9 || e < 1e-12) [best, error] = [m, e]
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
  /** corners of the part of the picture that is the map, in percent */
  area: XY[]
  /** west, north, east, south in the world */
  box: [number, number, number, number]
}

export const WHOLE: XY[] = [[0, 0], [100, 0], [100, 100], [0, 100]]
/** Spots along the edge of the area: bent, it is no longer straight. */
export function edge(area: XY[], steps = 8): XY[] {
  return area.flatMap(([x, y], i) => {
    const [u, v] = area[(i + 1) % area.length]
    return Array.from({ length: steps }, (_, k): XY => [x + ((u - x) * k) / steps, y + ((v - y) * k) / steps])
  })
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
function makeFit({ points, area = WHOLE }: Sheet, ratio: number): Fit | undefined {
  if (points.length < 2) return undefined
  // in units that are as long across as down
  const real = ([x, y]: XY): XY => [x * ratio, y]
  const pairs = points.map((p): Pair => ({ from: real([p.x, p.y]), to: toWorld(p.at) }))
  const m = bestMatrix(pairs, 100 * ratio, 100)
  if (!m || !m.every(Number.isFinite)) return undefined
  const back = inverse(m), soft = bend(pairs, m)
  const to = (p: XY): XY => {
    const q = real(p), [x, y] = apply(m, q)
    if (!soft) return [x, y]
    const [dx, dy] = soft(q)
    return [x + dx, y + dy]
  }
  const from = ([x, y]: XY): XY => {
    let q = apply(back, [x, y])
    if (soft)
      for (let i = 0; i < 12; i++) {
        const [dx, dy] = soft(q), next = apply(back, [x - dx, y - dy]), moved = Math.hypot(next[0] - q[0], next[1] - q[1])
        q = next
        if (moved < 1e-4) break
      }
    return [q[0] / ratio, q[1]]
  }
  const rim = edge(area).map(to), xs = rim.map((p) => p[0]), ys = rim.map((p) => p[1])
  if (!rim.every((p) => p.every(Number.isFinite))) return undefined
  return { to, from, area, flat: !soft && Math.abs(m[6]) + Math.abs(m[7]) < 1e-9, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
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
