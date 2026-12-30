import { edge, onSheet, type Fit, type XY } from './sheetFit'

/** Draws a picture of a map the way it lies on the world, tile by tile, so it is sharp at every zoom. */

/** A picture in halves of its size: small ones are drawn from small ones. */
export type Levels = ImageBitmap[]
/** From left to right and from top to bottom, in percent. */
export type Box = [left: number, top: number, right: number, bottom: number]
/** A picture in one of its sizes, or those parts of it that are needed. */
export type Piece = { w: number; h: number; parts: { b: ImageBitmap; x: number; y: number }[] }
/** What a map is drawn from: a photo, or a page of a PDF (pdfPicture.ts). */
export type Picture = {
  /** in pixels, as big as it gets */
  w: number
  h: number
  /** `dense`: so many of its pixels go into one that is drawn */
  use: <T>(dense: number, box: Box, draw: (piece: Piece) => T) => Promise<T>
  close: () => void
}
export const pictureOf = (levels: Levels): Picture => ({
  w: levels[0].width,
  h: levels[0].height,
  use: async (dense, _, draw) => {
    const b = levels[Math.min(levels.length - 1, Math.max(0, Math.floor(Math.log2(Math.max(1, dense)) + 0.25)))]
    return draw({ w: b.width, h: b.height, parts: [{ b, x: 0, y: 0 }] })
  },
  close: () => levels.forEach((b) => b.close()),
})
/** Safari's canvas can't be bigger; phones close the page when it needs too much memory. */
const MOST = 16_000_000
export const small = () => matchMedia('(pointer: coarse)').matches
/** `size`: of the picture, as far as it is known; then it never is in memory bigger than needed. */
export async function levelsOf(blob: Blob, size?: { w: number; h: number }): Promise<Levels> {
  const most = small() ? MOST / 2 : MOST, less = size && size.w * size.h > most ? Math.sqrt(most / (size.w * size.h)) : 1
  let one = await createImageBitmap(blob, { imageOrientation: 'from-image', ...(size && less < 1 && { resizeWidth: Math.round(size.w * less), resizeQuality: 'high' as const }) })
  const smaller = async (k: number) => {
    const next = await createImageBitmap(one, { resizeWidth: Math.max(1, Math.round(one.width * k)), resizeHeight: Math.max(1, Math.round(one.height * k)), resizeQuality: 'high' })
    return next
  }
  const k = Math.sqrt(most / (one.width * one.height))
  // rounded, or its size was not known
  if (k < 0.99) {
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
type View = { w: number; h: number; world: (x: number, y: number) => XY; at: (p: XY) => XY; /** how many pieces it is put together of when it is bent */ cells: number; /** pixels over which the edge fades */ soft: number; /** what is drawn on instead of a new canvas */ on?: [OffscreenCanvas, OffscreenCanvas]; /** its colours get darker with the edge themselves */ dark?: boolean }

/** The same two for all tiles: Safari keeps every canvas for a long time, and a phone is soon out of memory. */
let paper: [OffscreenCanvas, OffscreenCanvas] | undefined
/** One tile; null: the picture does not reach into it. `dark`: see `View`. */
export async function drawTile(picture: Picture, fit: Fit, z: number, x: number, y: number, size = 512, dark = false): Promise<ImageBitmap | null> {
  const n = 2 ** z, [west, north, east, south] = fit.box
  if (east * n <= x || west * n >= x + 1 || south * n <= y || north * n >= y + 1) return null
  const cells = Math.round(Math.min(24, Math.max(8, 24 / (Math.max(east - west, south - north) * n))))
  if (paper?.[0].width !== size) paper = [new OffscreenCanvas(size, size), new OffscreenCanvas(size, size)]
  return draw(picture, fit, { on: paper, dark, w: size, h: size, cells, soft: (SOFT * size) / 256, world: (u, v) => [(x + u / size) / n, (y + v / size) / n], at: ([u, v]) => [(u * n - x) * size, (v * n - y) * size] }, (canvas) => canvas.transferToImageBitmap())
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
export async function drawStraight(picture: Picture, fit: Fit, most: number): Promise<OffscreenCanvas> {
  const s = straight(fit), k = most / Math.max(s.w, s.h), w = Math.max(1, Math.round(s.w * k)), h = Math.max(1, Math.round(s.h * k)), cos = Math.cos(s.turn), sin = Math.sin(s.turn)
  return draw(picture, fit, {
    w, h, cells: 16, soft: 0,
    world: (x, y) => {
      const u = (x - w / 2) / k, v = (y - h / 2) / k
      return [s.middle[0] + u * cos - v * sin, s.middle[1] + u * sin + v * cos]
    },
    at: ([x, y]) => {
      const u = x - s.middle[0], v = y - s.middle[1]
      return [(u * cos + v * sin) * k + w / 2, (v * cos - u * sin) * k + h / 2]
    },
  }, (canvas) => canvas)
}

/** `done` gets the canvas at once: the next one may be drawn on it right after. */
async function draw<T>(picture: Picture, fit: Fit, view: View, done: (canvas: OffscreenCanvas) => T): Promise<T> {
  const { w, h, world, cells: most } = view
  const cells = fit.flat ? 1 : most, stepX = w / cells, stepY = h / cells
  const from = (px: number, py: number) => fit.from(world(px, py))
  const grid = Array.from({ length: cells + 1 }, (_, j) => Array.from({ length: cells + 1 }, (_, i) => from(i * stepX, j * stepY)))
  // how many pixels of the picture go into one of the tile
  const mid = Math.floor(cells / 2), a = grid[mid][mid], b = grid[mid][mid + 1] ?? grid[mid][mid - 1]
  const dense = Math.hypot(((b[0] - a[0]) / 100) * picture.w, ((b[1] - a[1]) / 100) * picture.h) / stepX
  // of the picture only what is seen here, and only the map in it
  const spots = grid.flat(), side = (c: 0 | 1, pick: (...v: number[]) => number, within: (...v: number[]) => number) => within(pick(...spots.map((p) => p[c])), pick(...fit.area.map((p) => p[c])))
  const box: Box = [side(0, Math.min, Math.max), side(1, Math.min, Math.max), side(0, Math.max, Math.min), side(1, Math.max, Math.min)]
  return picture.use(dense, box, (piece) => done(paint(piece, fit, view, grid)))
}
function paint({ w: W, h: H, parts }: Piece, fit: Fit, { w, h, at, soft, on, dark }: View, grid: XY[][]): OffscreenCanvas {
  const canvas = on?.[0] ?? new OffscreenCanvas(w, h), ctx = canvas.getContext('2d')!
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, w, h)
  ctx.imageSmoothingQuality = 'high'
  const cells = grid.length - 1, stepX = w / cells, stepY = h / cells, mid = Math.floor(cells / 2)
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
    for (const { b, x, y } of parts) {
      if (whole) {
        ctx.drawImage(b, x, y)
        continue
      }
      const l = Math.max(left, x), t = Math.max(top, y), r = Math.min(right, x + b.width), d = Math.min(bottom, y + b.height)
      if (r > l && d > t) ctx.drawImage(b, l - x, t - y, r - l, d - t, l, t, r - l, d - t)
    }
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
  const rim = edge(fit.area, 6).map((p) => at(fit.to(p))), near = 4 + soft * 3
  if (!rim.some(([x, y], i) => crosses([x, y], rim[(i + 1) % rim.length], near, w, h)) && onSheet(fit.area, grid[mid][mid])) return canvas
  const mask = on?.[1] ?? new OffscreenCanvas(w, h), m = mask.getContext('2d')!
  // the outline itself is drawn left of the tile, however many tiles wide it is: only its shadow may be seen
  const aside = soft ? Math.max(0, ...rim.map(([x]) => x)) + near : 0
  m.clearRect(0, 0, w, h)
  m.beginPath()
  rim.forEach(([x, y], i) => m[i ? 'lineTo' : 'moveTo'](x - aside, y))
  m.shadowColor = soft ? '#000' : 'transparent'
  m.shadowBlur = soft * 2
  m.shadowOffsetX = aside
  m.fill()
  const cut = () => {
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(mask, 0, 0)
  }
  cut()
  if (dark) {
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, w, h)
    cut()
  }
  if (!on) free(mask)
  return canvas
}
/** Gives its memory back at once. */
export const free = (c: OffscreenCanvas | HTMLCanvasElement) => void (c.width = c.height = 0)
/** Whether a line comes near a tile of w × h. */
function crosses([x0, y0]: XY, [x1, y1]: XY, near: number, w: number, h: number) {
  let from = 0, to = 1
  for (const [a, d, most] of [[x0, x1 - x0, w], [y0, y1 - y0, h]]) {
    if (!d) {
      if (a < -near || a > most + near) return false
      continue
    }
    const s = (-near - a) / d, e = (most + near - a) / d
    from = Math.max(from, Math.min(s, e))
    to = Math.min(to, Math.max(s, e))
  }
  return from <= to
}
