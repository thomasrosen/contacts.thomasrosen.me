import { onGrid } from './paperFit'
import { apply, type Matrix, type Pair, type XY } from './sheetFit'

/*
 * Bends the flat map of a photo a little, so that what is the same in two photos lies on the same spot: a grid of a few
 * points, as smooth as it can be. For paperWords.ts (about, by words) and paperJoin.ts (exactly, all photos at once).
 */

/** The grid a photo is bent by. */
export const GX = 6, GY = 11, N = GX * GY
/** What it costs to bend (the smoother the better), to pull apart, and to move away, next to being wrong at a spot. */
const BEND = 3, PULL = 0.25
export const AWAY = 0.004

export type Row = { at: number[]; k: number[]; is: number; w: number }
/** The numbers that fulfil all rows best (conjugate gradients). */
function settle(rows: Row[], n: number): Float64Array {
  const x = new Float64Array(n), r = new Float64Array(n), ofAll = (v: Float64Array) => {
    const out = new Float64Array(n)
    for (const { at, k, w } of rows) {
      let s = 0
      for (let i = 0; i < at.length; i++) s += k[i] * v[at[i]]
      s *= w
      for (let i = 0; i < at.length; i++) out[at[i]] += k[i] * s
    }
    return out
  }
  for (const { at, k, is, w } of rows) for (let i = 0; i < at.length; i++) r[at[i]] += k[i] * is * w
  const p = r.slice()
  let rr = r.reduce((s, v) => s + v * v, 0)
  const end = rr * 1e-14
  for (let step = 0; step < 4 * n && rr > end; step++) {
    const q = ofAll(p), a = rr / p.reduce((s, v, i) => s + v * q[i], 0)
    for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * q[i] }
    const next = r.reduce((s, v) => s + v * v, 0), b = next / rr
    for (let i = 0; i < n; i++) p[i] = r[i] + b * p[i]
    rr = next
  }
  return x
}

/** Where a spot of a flat map (0 to 1 in both directions) is in such a grid: between which four, and how much of each. */
export function inGrid(u: number, v: number, from = 0) {
  const x = Math.max(0, Math.min(1, u)) * (GX - 1), y = Math.max(0, Math.min(1, v)) * (GY - 1), p = Math.min(GX - 2, Math.floor(x)), q = Math.min(GY - 2, Math.floor(y)), s = x - p, t = y - q, o = from + q * GX + p
  return { at: [o, o + 1, o + GX, o + GX + 1], k: [(1 - s) * (1 - t), s * (1 - t), (1 - s) * t, s * t] }
}
/** What keeps a grid smooth, and where it is. */
export function smoothRows(from: number, away: number): Row[] {
  const rows: Row[] = [], is = (j: number, k: number) => from + k * GX + j
  for (let k = 0; k < GY; k++)
    for (let j = 0; j < GX; j++) {
      if (j && j < GX - 1) rows.push({ at: [is(j - 1, k), is(j, k), is(j + 1, k)], k: [1, -2, 1], is: 0, w: BEND })
      if (k && k < GY - 1) rows.push({ at: [is(j, k - 1), is(j, k), is(j, k + 1)], k: [1, -2, 1], is: 0, w: BEND })
      if (j) rows.push({ at: [is(j - 1, k), is(j, k)], k: [1, -1], is: 0, w: PULL })
      if (k) rows.push({ at: [is(j, k - 1), is(j, k)], k: [1, -1], is: 0, w: PULL })
      rows.push({ at: [is(j, k)], k: [1], is: 0, w: away })
    }
  return rows
}
/** The same once more, with less weight on what is still wrong by more than `off`: that was no good spot. */
export function settled(rows: Row[], spots: Row[], n: number, off: number): Float64Array {
  let x = settle([...rows, ...spots], n)
  for (let round = 0; round < 2; round++) x = settle([...rows, ...spots.map((r) => ({ ...r, w: r.w / (1 + ((r.at.reduce((s, at, i) => s + r.k[i] * x[at], 0) - r.is) / off) ** 2) }))], n)
  return x
}
/** The way from one flat map to the other through all these spots, smooth between them. */
export function wayThrough(pairs: Pair[], matrix: Matrix, ratio: number, line: number): (at: XY) => XY {
  const left = pairs.map((p) => { const [x, y] = apply(matrix, p.from); return [p.to[0] - x, p.to[1] - y] }), rows = smoothRows(0, AWAY)
  const solved = [0, 1].map((c) => settled(rows, pairs.map((p, i) => ({ ...inGrid(p.from[0], p.from[1] * ratio), is: left[i][c], w: 60 / Math.max(60, pairs.length) })), N, line * 0.4))
  const grid = Float32Array.from({ length: N * 2 }, (_, i) => solved[i % 2][i >> 1])
  return (at) => {
    const [x, y] = apply(matrix, at), [dx, dy] = onGrid(grid, GX, GY, 2, Math.max(0, Math.min(1, at[0])), Math.max(0, Math.min(1, at[1] * ratio)))
    return [x + dx, y + dy]
  }
}
