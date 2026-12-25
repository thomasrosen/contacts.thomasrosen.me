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

/** A part of the world that is drawn: how many pixels it has, and where they and the world are. */
type View = { w: number; h: number; world: (x: number, y: number) => XY; at: (p: XY) => XY; /** how many pieces it is put together of when it is bent */ cells: number; /** pixels over which the edge fades */ soft: number }

/** One tile; null: the picture does not reach into it. */
export function drawTile(levels: Levels, fit: Fit, z: number, x: number, y: number, size = 512): OffscreenCanvas | null {
  const n = 2 ** z, [west, north, east, south] = fit.box
  if (east * n <= x || west * n >= x + 1 || south * n <= y || north * n >= y + 1) return null
  const cells = Math.round(Math.min(24, Math.max(8, 24 / (Math.max(east - west, south - north) * n))))
  return draw(levels, fit, { w: size, h: size, cells, soft: (SOFT * size) / 512, world: (u, v) => [(x + u / size) / n, (y + v / size) / n], at: ([u, v]) => [(u * n - x) * size, (v * n - y) * size] })
}
/** The edge is not cut hard (pixels of the screen). */
const SOFT = 0.7

/** How a map lies when it is turned so that its own up is up: its middle in the world, its size there, and how far it is turned (radians, clockwise). */
export type Straight = { middle: XY; w: number; h: number; turn: number }
export function straight(fit: Fit): Straight {
  const at = (x: number, y: number) => fit.to([x, y])
  const rim = edge(fit.area), xs = rim.map((p) => p[0]), ys = rim.map((p) => p[1])
  const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2
  const a = at(x - 5, y), b = at(x + 5, y), turn = Math.atan2(b[1] - a[1], b[0] - a[0]), cos = Math.cos(turn), sin = Math.sin(turn)
  const own = rim.map((p) => fit.to(p)).map(([u, v]): XY => [u * cos + v * sin, v * cos - u * sin])
  const us = own.map((p) => p[0]), vs = own.map((p) => p[1])
  const [l, t, r, d] = [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)], u = (l + r) / 2, v = (t + d) / 2
  return { middle: [u * cos - v * sin, u * sin + v * cos], w: r - l, h: d - t, turn }
}
/** Where a spot of the world is on the straightened map: 0 to 1 from left to right and from top to bottom. */
export function onStraight(fit: Fit): (at: XY) => XY {
  const { middle, w, h, turn } = straight(fit), cos = Math.cos(turn), sin = Math.sin(turn)
  return ([x, y]) => {
    const u = x - middle[0], v = y - middle[1]
    return [(u * cos + v * sin) / w + 0.5, (v * cos - u * sin) / h + 0.5]
  }
}
/** Only the map, straightened, its longer side `most` px. */
export function drawStraight(levels: Levels, fit: Fit, most: number): OffscreenCanvas | null {
  const s = straight(fit), k = most / Math.max(s.w, s.h), w = Math.max(1, Math.round(s.w * k)), h = Math.max(1, Math.round(s.h * k)), cos = Math.cos(s.turn), sin = Math.sin(s.turn)
  return draw(levels, fit, {
    w, h, cells: 16, soft: 0,
    world: (x, y) => {
      const u = (x - w / 2) / k, v = (y - h / 2) / k
      return [s.middle[0] + u * cos - v * sin, s.middle[1] + u * sin + v * cos]
    },
    at: ([x, y]) => {
      const u = x - s.middle[0], v = y - s.middle[1]
      return [(u * cos + v * sin) * k + w / 2, (v * cos - u * sin) * k + h / 2]
    },
  })
}

function draw(levels: Levels, fit: Fit, { w, h, world, at, cells: most, soft }: View): OffscreenCanvas {
  const canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  const cells = fit.flat ? 1 : most, stepX = w / cells, stepY = h / cells
  const from = (px: number, py: number) => fit.from(world(px, py))
  const grid = Array.from({ length: cells + 1 }, (_, j) => Array.from({ length: cells + 1 }, (_, i) => from(i * stepX, j * stepY)))
  // how many pixels of the picture go into one of the tile
  const mid = Math.floor(cells / 2), a = grid[mid][mid], b = grid[mid][mid + 1] ?? grid[mid][mid - 1]
  const dense = Math.hypot(((b[0] - a[0]) / 100) * levels[0].width, ((b[1] - a[1]) / 100) * levels[0].height) / stepX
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
      const s: XY[] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([u, v]) => [u * stepX, v * stepY])
      const p = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]].map(pixel)
      piece([s[0], s[1], s[2]], [p[0], p[1], p[2]], fit.flat)
      if (!fit.flat) piece([s[0], s[2], s[3]], [p[0], p[2], p[3]], false)
    }
  // only the map itself, not what is around the board: a shadow of its outline is the one blur every browser can draw
  const mask = new OffscreenCanvas(w, h), m = mask.getContext('2d')!, aside = soft ? w * 4 : 0
  m.beginPath()
  edge(fit.area, 6).forEach((p, i) => {
    const [x, y] = at(fit.to(p))
    m[i ? 'lineTo' : 'moveTo'](x - aside, y)
  })
  m.shadowColor = '#000'
  m.shadowBlur = soft * 2
  m.shadowOffsetX = aside
  if (!soft) m.shadowColor = 'transparent'
  m.fill()
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(mask, 0, 0)
  return canvas
}
