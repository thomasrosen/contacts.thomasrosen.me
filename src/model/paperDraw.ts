import type { Pixels } from './sheetAlign'
import { paperMap, type Paper } from './paperFit'
import type { XY } from './sheetFit'

/* Draws a sheet of paper from a photo as the rectangle it is, seen from straight above, without what is around it. */

/** Every so many pixels it is worked out where they come from; between them it is a straight way. */
const CELL = 12

/** How big a sheet can be drawn so that nothing of the photo is lost: small ones up to twice as big, letters get smoother then. */
export function paperPixels(p: Paper, w: number, h: number, most: number): { w: number; h: number } | undefined {
  const at = paperMap(p)
  if (!at) return undefined
  const long = (spots: [number, number][]) => spots.slice(1).reduce((sum, [u, v], i) => {
    const a = at(spots[i][0], spots[i][1]), b = at(u, v)
    return sum + Math.hypot(((a[0] - b[0]) / 100) * w, ((a[1] - b[1]) / 100) * h)
  }, 0)
  const line = Array.from({ length: 9 }, (_, i) => i / 8), across = long(line.map((u) => [u, 0.5])), down = long(line.map((v) => [0.5, v]))
  const own = Math.max(across, down * p.ratio), wide = Math.max(own, Math.min(own * 2, 1200)), k = Math.min(1, Math.sqrt(most / ((wide * wide) / p.ratio)), 6000 / Math.max(wide, wide / p.ratio))
  return { w: Math.max(1, Math.round(wide * k)), h: Math.max(1, Math.round((wide * k) / p.ratio)) }
}

export function drawPaper(src: Pixels, p: Paper, W: number, H: number): Pixels | undefined {
  const at = paperMap(p)
  return at && drawFrom(src, W, H, (x, y) => at(x / W, y / H))
}

/** A picture of which is known where in the photo (percent) each spot (pixels) is. `beside`: what the photo does not show can be seen through, else it goes on like its edge. */
export function drawFrom(src: Pixels, W: number, H: number, at: (x: number, y: number) => XY, beside = false): Pixels {
  const { w, h, data } = src, out = new Uint8ClampedArray(W * H * 4), cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL)
  const xs = new Float32Array((cols + 1) * (rows + 1)), ys = new Float32Array(xs.length)
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const [x, y] = at(i * CELL + 0.5, j * CELL + 0.5)
      xs[j * (cols + 1) + i] = (x / 100) * w - 0.5
      ys[j * (cols + 1) + i] = (y / 100) * h - 0.5
    }
  // when it gets smaller, several pixels go into one
  const fine = Math.max(1, Math.min(4, Math.round(Math.hypot(xs[1] - xs[0], ys[1] - ys[0]) / CELL)))
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0, off = false
      for (let k = 0; k < fine * fine; k++) {
        const gx = (x + (fine > 1 ? ((k % fine) + 0.5) / fine - 0.5 : 0)) / CELL, gy = (y + (fine > 1 ? (Math.floor(k / fine) + 0.5) / fine - 0.5 : 0)) / CELL
        const i = Math.max(0, Math.min(cols - 1, Math.floor(gx))), j = Math.max(0, Math.min(rows - 1, Math.floor(gy))), s = gx - i, t = gy - j, q = j * (cols + 1) + i
        const from = (v: Float32Array) => (v[q] * (1 - s) + v[q + 1] * s) * (1 - t) + (v[q + cols + 1] * (1 - s) + v[q + cols + 2] * s) * t
        const px = from(xs), py = from(ys)
        if (px < 0 || py < 0 || px > w - 1 || py > h - 1) off = true
        const u = Math.max(0, Math.min(w - 1.001, px)), v = Math.max(0, Math.min(h - 1.001, py)), a = Math.floor(u), c = Math.floor(v), fx = u - a, fy = v - c, n = (c * w + a) * 4, m = n + w * 4
        const k0 = (1 - fx) * (1 - fy), k1 = fx * (1 - fy), k2 = (1 - fx) * fy, k3 = fx * fy
        r += data[n] * k0 + data[n + 4] * k1 + data[m] * k2 + data[m + 4] * k3
        g += data[n + 1] * k0 + data[n + 5] * k1 + data[m + 1] * k2 + data[m + 5] * k3
        b += data[n + 2] * k0 + data[n + 6] * k1 + data[m + 2] * k2 + data[m + 6] * k3
      }
      const o = (y * W + x) * 4, all = fine * fine
      out[o] = r / all
      out[o + 1] = g / all
      out[o + 2] = b / all
      out[o + 3] = beside && off ? 0 : 255
    }
  return { w: W, h: H, data: out }
}
