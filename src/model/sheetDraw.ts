import { edge, type Fit, type XY } from './sheetFit'

/** Draws a picture of a map the way it lies on the world, tile by tile, so it is sharp at every zoom. */

/** A picture in halves of its size: small ones are drawn from small ones. */
export type Levels = ImageBitmap[]
/** Safari's canvas can't be bigger. */
const MOST = 16_000_000
export async function levelsOf(blob: Blob): Promise<Levels> {
  let one = await createImageBitmap(blob, { imageOrientation: 'from-image' })
  const smaller = async (k: number) => {
    const next = await createImageBitmap(one, { resizeWidth: Math.max(1, Math.round(one.width * k)), resizeHeight: Math.max(1, Math.round(one.height * k)), resizeQuality: 'high' })
    return next
  }
  const k = Math.sqrt(MOST / (one.width * one.height))
  if (k < 1) {
    const next = await smaller(k)
    one.close()
    one = next
  }
  const out = [one]
  while (Math.max(one.width, one.height) > 300) out.push((one = await smaller(0.5)))
  return out
}

/** Zoom at which a pixel of the picture is one of the map (tiles of 512 px). */
export const sharpZoom = (fit: Fit, w: number) => {
  const [a, b] = [fit.to([49.5, 50]), fit.to([50.5, 50])]
  return Math.log2((0.01 * w) / Math.hypot(b[0] - a[0], b[1] - a[1]) / 512)
}

const CELLS = 8

/** One tile; null: the picture does not reach into it. */
export function drawTile(levels: Levels, fit: Fit, z: number, x: number, y: number, size = 512): OffscreenCanvas | null {
  const n = 2 ** z, [west, north, east, south] = fit.box
  if (east * n <= x || west * n >= x + 1 || south * n <= y || north * n >= y + 1) return null
  const canvas = new OffscreenCanvas(size, size), ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  // only the map itself, not what is around the board
  ctx.beginPath()
  edge(fit.area).forEach((p, i) => {
    const [u, v] = fit.to(p)
    ctx[i ? 'lineTo' : 'moveTo']((u * n - x) * size, (v * n - y) * size)
  })
  ctx.clip()
  const cells = fit.flat ? 1 : CELLS, step = size / cells
  const from = (px: number, py: number) => fit.from([(x + px / size) / n, (y + py / size) / n])
  const grid = Array.from({ length: cells + 1 }, (_, j) => Array.from({ length: cells + 1 }, (_, i) => from(i * step, j * step)))
  // how many pixels of the picture go into one of the tile
  const mid = Math.floor(cells / 2), a = grid[mid][mid], b = grid[mid][mid + 1] ?? grid[mid][mid - 1]
  const dense = Math.hypot(((b[0] - a[0]) / 100) * levels[0].width, ((b[1] - a[1]) / 100) * levels[0].height) / step
  const picture = levels[Math.min(levels.length - 1, Math.max(0, Math.floor(Math.log2(Math.max(1, dense)) + 0.25)))]
  const W = picture.width, H = picture.height
  const pixel = ([u, v]: XY): XY => [(u / 100) * W, (v / 100) * H]
  /** `s`: three corners in the tile, `p`: the same in the picture */
  const piece = (s: XY[], p: XY[], whole: boolean) => {
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), left = Math.max(0, Math.floor(Math.min(...xs)) - 2), top = Math.max(0, Math.floor(Math.min(...ys)) - 2)
    const right = Math.min(W, Math.ceil(Math.max(...xs)) + 2), bottom = Math.min(H, Math.ceil(Math.max(...ys)) + 2)
    if (!whole && (right <= left || bottom <= top)) return
    const [[x0, y0], [x1, y1], [x2, y2]] = p, det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
    if (!det) return
    const [[u0, v0], [u1, v1], [u2, v2]] = s
    const A = ((u1 - u0) * (y2 - y0) - (u2 - u0) * (y1 - y0)) / det, C = ((u2 - u0) * (x1 - x0) - (u1 - u0) * (x2 - x0)) / det
    const B = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) / det, D = ((v2 - v0) * (x1 - x0) - (v1 - v0) * (x2 - x0)) / det
    ctx.save()
    if (!whole) {
      // a little bigger, or the ground shows between the pieces
      const cx = (u0 + u1 + u2) / 3, cy = (v0 + v1 + v2) / 3
      ctx.beginPath()
      for (const [u, v] of s) {
        const d = Math.hypot(u - cx, v - cy) || 1
        ctx.lineTo(u + ((u - cx) / d) * 1.2, v + ((v - cy) / d) * 1.2)
      }
      ctx.clip()
    }
    ctx.transform(A, B, C, D, u0 - A * x0 - C * y0, v0 - B * x0 - D * y0)
    if (whole) ctx.drawImage(picture, 0, 0)
    else ctx.drawImage(picture, left, top, right - left, bottom - top, left, top, right - left, bottom - top)
    ctx.restore()
  }
  for (let j = 0; j < cells; j++)
    for (let i = 0; i < cells; i++) {
      const s: XY[] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([u, v]) => [u * step, v * step])
      const p = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]].map(pixel)
      piece([s[0], s[1], s[2]], [p[0], p[1], p[2]], fit.flat)
      if (!fit.flat) piece([s[0], s[2], s[3]], [p[0], p[2], p[3]], false)
    }
  return canvas
}
