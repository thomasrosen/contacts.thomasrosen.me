import { apply, inverse, matrixFor, times, type Matrix, type XY } from './sheetFit'

/*
 * Names stand beside what they name, so they only say roughly where a picture of a map belongs.
 * This moves it into place: forests, waters, towns and roads of the real map are drawn, and the
 * picture is shifted, turned and tilted until its colours are explained best by them. Which colour
 * stands for what is worked out on the way, so it works for any style of map.
 */

/** A drawing of the real map: `layers` numbers per pixel, one for each kind of thing. */
export type Drawn = { w: number; h: number; layers: Float32Array[]; /** world → pixel */ toPixel: Matrix }
export type Pixels = { w: number; h: number; data: Uint8ClampedArray }

/** Three times the average of what is around: nearly a soft blur. */
export function soften(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r < 1) return src
  let a = src, b = new Float32Array(src.length)
  const pass = (from: Float32Array, to: Float32Array, n: number, step: number, lines: number, next: number) => {
    for (let l = 0; l < lines; l++) {
      const at = l * next
      let sum = from[at] * (r + 1)
      for (let i = 1; i <= r; i++) sum += from[at + Math.min(i, n - 1) * step]
      for (let i = 0; i < n; i++) {
        to[at + i * step] = sum / (2 * r + 1)
        sum += from[at + Math.min(i + r + 1, n - 1) * step] - from[at + Math.max(i - r, 0) * step]
      }
    }
  }
  for (let k = 0; k < 2; k++) {
    pass(a, b, w, 1, h, w)
    const c = k ? a : new Float32Array(src.length)
    pass(b, c, h, w, w, 1)
    a = c
  }
  return a
}

/** What a distortion costs, by its square. */
const STRAIGHT = 6
/** Of the moves in each direction the first ones move the whole picture. */
const ONE = 12, WHOLE_MOVES = 4

/** Share of the differences in colour that the drawing explains when the picture lies like this. */
function explained(spots: Float32Array, colors: Float32Array, m: Matrix, layers: Float32Array[], w: number, h: number) {
  const n = spots.length / 2, k = layers.length + 1, X = new Float64Array(k), A = new Float64Array(k * k), B = new Float64Array(k * 3)
  let count = 0
  const sum = [0, 0, 0], squares = [0, 0, 0]
  X[k - 1] = 1
  for (let i = 0; i < n; i++) {
    const x = spots[2 * i], y = spots[2 * i + 1], d = m[6] * x + m[7] * y + m[8]
    const px = Math.round((m[0] * x + m[1] * y + m[2]) / d), py = Math.round((m[3] * x + m[4] * y + m[5]) / d)
    if (px < 0 || py < 0 || px >= w || py >= h) continue
    count++
    const at = py * w + px
    for (let j = 0; j < k - 1; j++) X[j] = layers[j][at]
    for (let j = 0; j < k; j++) {
      if (!X[j]) continue
      for (let l = 0; l <= j; l++) A[j * k + l] += X[j] * X[l]
      for (let c = 0; c < 3; c++) B[j * 3 + c] += X[j] * colors[3 * i + c]
    }
    for (let c = 0; c < 3; c++) {
      sum[c] += colors[3 * i + c]
      squares[c] += colors[3 * i + c] ** 2
    }
  }
  if (count < n * 0.9) return 0
  // Cholesky: the symmetric way to solve it
  const L = new Float64Array(k * k)
  for (let i = 0; i < k; i++)
    for (let j = 0; j <= i; j++) {
      let s = A[i * k + j] + (i === j ? 1e-3 * count * 0.01 + 1e-9 : 0)
      for (let l = 0; l < j; l++) s -= L[i * k + l] * L[j * k + l]
      L[i * k + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j * k + j]
    }
  let all = 0, known = 0
  for (let c = 0; c < 3; c++) {
    const z = new Float64Array(k)
    let fit = 0
    for (let i = 0; i < k; i++) {
      let s = B[i * 3 + c]
      for (let l = 0; l < i; l++) s -= L[i * k + l] * z[l]
      z[i] = s / L[i * k + i]
      fit += z[i] * z[i]
    }
    const mean = (sum[c] * sum[c]) / count
    all += squares[c] - mean
    known += fit - mean
  }
  return all > 0 ? known / all : 0
}

/** The picture's colours at some thousand spots of the part around `inside` (its pixels). */
function samples(p: Pixels, [x0, y0, x1, y1]: number[], blur: number, most = 9000) {
  const planes = [0, 1, 2].map((c) => {
    const plane = new Float32Array(p.w * p.h)
    for (let i = 0; i < plane.length; i++) plane[i] = p.data[i * 4 + c] / 255
    return soften(plane, p.w, p.h, blur)
  })
  const step = Math.max(1, Math.sqrt(((x1 - x0) * (y1 - y0)) / most)), spots: number[] = [], colors: number[] = []
  for (let y = y0 + step / 2; y < y1; y += step)
    for (let x = x0 + step / 2; x < x1; x += step) {
      const at = Math.min(p.h - 1, Math.round(y)) * p.w + Math.min(p.w - 1, Math.round(x))
      spots.push(x, y)
      for (const plane of planes) colors.push(plane[at])
    }
  return { spots: new Float32Array(spots), colors: new Float32Array(colors) }
}

/** `matrix`: pixels of the picture → world, roughly. `inside`: a part of the picture that is surely map (left, top, right, bottom). */
export function align(p: Pixels, drawn: Drawn, matrix: Matrix, inside: number[]): { matrix: Matrix; before: number; after: number } {
  const [x0, y0, x1, y1] = inside, corners: XY[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
  let at = corners.map((c) => apply(drawn.toPixel, apply(matrix, c)))
  const size = Math.hypot(at[2][0] - at[0][0], at[2][1] - at[0][1]), scale = size / Math.hypot(x1 - x0, y1 - y0)
  const start = at
  const build = (to: XY[]) => matrixFor(corners.map((from, i) => ({ from, to: to[i] })), 'seen')
  const middle = (to: XY[]): XY => [to.reduce((s, c) => s + c[0], 0) / 4, to.reduce((s, c) => s + c[1], 0) / 4]
  const moved = (f: (c: XY, i: number, mid: XY) => XY) => (to: XY[]) => {
    const mid = middle(to)
    return to.map((c, i) => f(c, i, mid))
  }
  /** How far the corners are from only shifted, turned and scaled, as a share of the size: a board is photographed at an angle, but not at any. */
  const distorted = (to: XY[]) => {
    const flat = matrixFor(corners.map((from, i) => ({ from, to: to[i] })), 'same')
    return flat ? Math.sqrt(corners.reduce((s, c, i) => s + (apply(flat, c)[0] - to[i][0]) ** 2 + (apply(flat, c)[1] - to[i][1]) ** 2, 0) / 4) / size : 1
  }
  let before = 0, after = 0
  // from coarse to fine: first what is big has to lie on each other, then every bend
  for (const [level, part] of [0.02, 0.008, 0.003].entries()) {
    const blur = Math.round((size * part) / 2)
    const layers = drawn.layers.map((l) => soften(l, drawn.w, drawn.h, blur))
    const { spots, colors } = samples(p, inside, Math.round(blur / scale))
    const score = (to: XY[]) => {
      const m = build(to)
      if (!m || to.some((c, i) => Math.hypot(c[0] - start[i][0], c[1] - start[i][1]) > size * 0.12)) return -1
      return explained(spots, colors, m, layers, drawn.w, drawn.h) * (1 - STRAIGHT * distorted(to) ** 2)
    }
    let now = score(at)
    if (!level) before = now
    for (let step = size * part * 1.5; step > size * part * 0.12; step /= 2) {
      const moves = [1, -1].flatMap((d) => {
        const s = d * step, k = (2 * s) / size
        return [
          moved(([x, y]) => [x + s, y]),
          moved(([x, y]) => [x, y + s]),
          moved(([x, y], _, [mx, my]) => [x + (x - mx) * k, y + (y - my) * k]),
          moved(([x, y], _, [mx, my]) => [x - (y - my) * k, y + (x - mx) * k]),
          ...[0, 1, 2, 3].flatMap((i) => [moved((c, j) => (i === j ? [c[0] + s, c[1]] : c)), moved((c, j) => (i === j ? [c[0], c[1] + s] : c))]),
        ]
      })
      for (let round = 0; round < 12; round++) {
        let better = false
        // as a whole before its corners: they would follow whatever is near
        for (const move of level ? moves : moves.filter((_, i) => i % ONE < WHOLE_MOVES)) {
          const to = move(at), s = score(to)
          if (s > now + 1e-5) {
            at = to
            now = s
            better = true
          }
        }
        if (!better) break
      }
    }
    after = now
    if (level === 2) before = score(start)
  }
  const m = build(at)
  return { matrix: m ? times(inverse(drawn.toPixel), m) : matrix, before, after }
}
