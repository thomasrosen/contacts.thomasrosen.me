import type { LngLat, XY } from './sheetFit'

/*
 * How maps of the whole world, a continent or a country are drawn: the round earth can be made flat
 * in many ways. The common ones, each about 1 wide for the whole world; which one a picture has is
 * found out from its markers (sheetFit.ts). Hiking maps are too small for a difference.
 */

export type Projection = { on: (p: LngLat) => XY; off: (p: XY) => LngLat }

const R = Math.PI / 180
/** The big map ends there. */
const NORTH = 85.05

/** The way back, step by step. What lies beside the world ends up on its edge. */
const both = (on: (p: LngLat) => XY, start: (p: XY) => LngLat = ([x, y]) => [x * 360, -y * 360]): Projection => ({
  on,
  off: (p) => {
    const into = ([l, b]: LngLat): LngLat => [Math.min(180, Math.max(-180, l)), Math.min(NORTH, Math.max(-NORTH, b))]
    let at = into(start(p))
    for (let i = 0; i < 25; i++) {
      const [l, b] = at, d = 0.01 * (b > 0 ? -1 : 1), e = 0.01 * (l > 0 ? -1 : 1), o = on(at), u = on([l + e, b]), v = on([l, b + d])
      const ax = (u[0] - o[0]) / e, ay = (u[1] - o[1]) / e, bx = (v[0] - o[0]) / d, by = (v[1] - o[1]) / d, det = ax * by - ay * bx, dx = p[0] - o[0], dy = p[1] - o[1]
      const next = into([l + (dx * by - dy * bx) / det, b + (ax * dy - ay * dx) / det])
      if (!next.every(Number.isFinite)) break
      const moved = Math.hypot(next[0] - l, next[1] - b)
      at = next
      if (moved < 1e-7) break
    }
    return at
  },
})

/** Robinson's own table: how wide and how high every 5 degrees. */
const WIDE = [1, 0.9986, 0.9954, 0.99, 0.9822, 0.973, 0.96, 0.9427, 0.9216, 0.8962, 0.8679, 0.835, 0.7986, 0.7597, 0.7186, 0.6732, 0.6213, 0.5722, 0.5322]
const HIGH = [0, 0.062, 0.124, 0.186, 0.248, 0.31, 0.372, 0.434, 0.4958, 0.5571, 0.6176, 0.6769, 0.7346, 0.7903, 0.8435, 0.8936, 0.9394, 0.9761, 1]
const table = (t: number[], b: number) => {
  const i = Math.min(17, Math.floor(b / 5)), k = b / 5 - i
  return t[i] * (1 - k) + t[i + 1] * k
}

const flat = both(([l, b]) => [l / 360, -b / 360])
const peters = both(([l, b]) => [l / 360, -Math.sin(b * R) / 4])
const robinson = both(([l, b]) => [(table(WIDE, Math.abs(b)) * l) / 360, (-Math.sign(b) * table(HIGH, Math.abs(b)) * 0.5072) / 2])
const winkel = both(([l, b]) => {
  const half = (l * R) / 2, f = b * R, a = Math.acos(Math.cos(f) * Math.cos(half)), s = a ? Math.sin(a) / a : 1
  return [((l * R * 2) / Math.PI + (2 * Math.cos(f) * Math.sin(half)) / s) / 2 / (2 + Math.PI), -(f + Math.sin(f) / s) / 2 / (2 + Math.PI)]
})
const mollweide = both(([l, b]) => {
  let t = b * R * 0.9
  for (let i = 0; i < 12; i++) t -= (2 * t + Math.sin(2 * t) - Math.PI * Math.sin(b * R)) / (2 + 2 * Math.cos(2 * t))
  return [(l / 360) * Math.cos(t), -Math.sin(t) / 4]
})
/** Continents and countries, seen from straight above their middle. */
function above([l0, b0]: LngLat): Projection {
  const [s0, c0] = [Math.sin(b0 * R), Math.cos(b0 * R)]
  return both(([l, b]) => {
    const [s, c] = [Math.sin(b * R), Math.cos(b * R)], d = (l - l0) * R, k = Math.sqrt(2 / Math.max(1e-9, 1 + s0 * s + c0 * c * Math.cos(d))) / (2 * Math.PI)
    return [k * c * Math.sin(d), -k * (c0 * s - s0 * c * Math.cos(d))]
  }, ([x, y]) => [l0 + (x * 360) / Math.max(0.2, c0), b0 - y * 360])
}

/** Which ones a picture with these spots on it may have, besides that of the big map. */
export function projectionsFor(spots: LngLat[]): Projection[] {
  const l = spots.map((p) => p[0]), b = spots.map((p) => p[1]), [w, e, s, n] = [Math.min(...l), Math.max(...l), Math.min(...b), Math.max(...b)]
  // smaller than a country they all look the same
  if (Math.max(n - s, (e - w) / 2) < 4) return []
  return [...(e - w < 140 ? [above([(w + e) / 2, (s + n) / 2])] : []), ...(e - w > 40 || n - s > 40 ? [flat, robinson, winkel, mollweide, peters] : [])]
}
