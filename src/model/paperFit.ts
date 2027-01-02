import { apply, inverse, matrixFor, type Matrix, type XY } from './sheetFit'

/*
 * How a sheet of paper lies in a photo of it: a letter, a bill, a receipt. Its four corners say
 * how it is seen (from the side, turned), and a grid says how it is bent between them: a receipt
 * from a pocket has no straight edge, and its lines run up and down. With both, every spot of the
 * flat sheet is known in the photo, so it can be drawn as the rectangle it once was (paperDraw.ts).
 *
 * The flat sheet goes from 0 to 1 from left to right and from top to bottom, the way it is read.
 */

export type Corners = [topLeft: XY, topRight: XY, bottomRight: XY, bottomLeft: XY]
/** A sheet of paper in a picture. */
export type Paper = {
  /** in percent of the picture, in the order of reading, however the picture is turned */
  corners: Corners
  /** how far each spot of a grid of `ACROSS` × `DOWN` is from where it would be if the sheet was flat (`packBend`); missing: it is flat */
  bend?: string
  /** its width by its height */
  ratio: number
  /** a device found it, nobody changed it */
  auto?: boolean
}

/** Spots of the grid. */
export const ACROSS = 9, DOWN = 17
/** x and y for each spot, row by row, as a share of the flat sheet. */
export type Bend = Float32Array
/** Steps in a share of 1. */
const FINE = 20_000

export const noBend = (): Bend => new Float32Array(ACROSS * DOWN * 2)
export function packBend(bend: Bend): string | undefined {
  if (bend.every((v) => Math.abs(v) < 0.0005)) return undefined
  const bytes = new DataView(new ArrayBuffer(bend.length * 2))
  bend.forEach((v, i) => bytes.setInt16(i * 2, Math.round(Math.max(-1.6, Math.min(1.6, v)) * FINE), true))
  return btoa(String.fromCharCode(...new Uint8Array(bytes.buffer)))
}
export function readBend(text: string | undefined): Bend {
  const out = noBend()
  if (!text) return out
  const raw = atob(text)
  if (raw.length !== out.length * 2) return out
  const bytes = new DataView(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer)
  return out.map((_, i) => bytes.getInt16(i * 2, true) / FINE)
}

const SQUARE: Corners = [[0, 0], [1, 0], [1, 1], [0, 1]]
/** From the flat sheet to its corners, as seen from where the photo was taken. */
export const seenFrom = (corners: XY[]): Matrix | undefined => matrixFor(SQUARE.map((from, i) => ({ from, to: corners[i] })), 'seen')

/** The value of a smooth line through four numbers, between the second and the third. */
const smooth = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
/** A grid of numbers (`of` per spot) at any place in it, 0 to 1; beyond its edge it goes on straight. */
export function onGrid(grid: ArrayLike<number>, w: number, h: number, of: number, u: number, v: number): number[] {
  const x = u * (w - 1), y = v * (h - 1), i = Math.max(0, Math.min(w - 2, Math.floor(x))), j = Math.max(0, Math.min(h - 2, Math.floor(y))), s = x - i, t = y - j
  const at = (c: number, p: number, q: number): number => {
    // straight on beyond the last one
    if (p < 0) return 2 * at(c, 0, q) - at(c, 1, q)
    if (p >= w) return 2 * at(c, w - 1, q) - at(c, w - 2, q)
    if (q < 0) return 2 * at(c, p, 0) - at(c, p, 1)
    if (q >= h) return 2 * at(c, p, h - 1) - at(c, p, h - 2)
    return grid[(q * w + p) * of + c]
  }
  const line = (a: number, b: number, c: number, d: number, k: number) => (k < 0 || k > 1 ? b + (c - b) * k : smooth(a, b, c, d, k))
  return Array.from({ length: of }, (_, c) => {
    const rows = [-1, 0, 1, 2].map((r) => line(at(c, i - 1, j + r), at(c, i, j + r), at(c, i + 1, j + r), at(c, i + 2, j + r), s))
    return line(rows[0], rows[1], rows[2], rows[3], t)
  })
}

/** From a spot of the flat sheet (0 to 1) to the picture (percent); undefined when the corners make no sheet. */
export function paperMap({ corners, bend }: Pick<Paper, 'corners' | 'bend'>): ((u: number, v: number) => XY) | undefined {
  const m = seenFrom(corners)
  if (!m || !m.every(Number.isFinite)) return undefined
  if (!bend) return (u, v) => apply(m, [u, v])
  const grid = readBend(bend)
  return (u, v) => {
    const [x, y] = onGrid(grid, ACROSS, DOWN, 2, u, v)
    return apply(m, [u + x, v + y])
  }
}

/** The way back: from the picture (percent) to the flat sheet. */
export function onPaper({ corners, bend }: Pick<Paper, 'corners' | 'bend'>): ((at: XY) => XY) | undefined {
  const m = seenFrom(corners)
  if (!m || !m.every(Number.isFinite)) return undefined
  const back = inverse(m), grid = readBend(bend)
  return (at) => {
    const [x, y] = apply(back, at)
    let u = x, v = y
    // a bend is small and smooth: taking it off where one thinks to be comes closer each time
    for (let i = 0; bend && i < 8; i++) {
      const [a, b] = onGrid(grid, ACROSS, DOWN, 2, Math.max(-0.1, Math.min(1.1, u)), Math.max(-0.1, Math.min(1.1, v)))
      u = x - a
      v = y - b
    }
    return [u, v]
  }
}

/** Corners and bend for a sheet of which any spot is known. */
export function paperFrom(at: (u: number, v: number) => XY): Pick<Paper, 'corners' | 'bend'> | undefined {
  const corners = SQUARE.map(([u, v]) => at(u, v)) as Corners, m = seenFrom(corners)
  if (!m || !m.every(Number.isFinite)) return undefined
  const back = inverse(m), bend = noBend()
  for (let j = 0; j < DOWN; j++)
    for (let i = 0; i < ACROSS; i++) {
      const u = i / (ACROSS - 1), v = j / (DOWN - 1), [x, y] = apply(back, at(u, v)), n = (j * ACROSS + i) * 2
      bend[n] = x - u
      bend[n + 1] = y - v
    }
  return { corners: corners.map(([x, y]) => [round(x), round(y)]) as Corners, bend: packBend(bend) }
}
const round = (v: number) => Math.round(v * 100) / 100

/** Whether these four could be a sheet of paper: its corners go around once, and it is not a sliver. */
export function isSheet(corners: XY[], ratio = 1, least = 0.02): boolean {
  const at = corners.map(([x, y]): XY => [x * ratio, y])
  let area = 0
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [at[i], at[(i + 1) % 4], at[(i + 2) % 4]], turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    // a corner between 25 and 155 degrees
    if (turn < Math.sin((25 * Math.PI) / 180) * Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1])) return false
    area += (a[0] * b[1] - b[0] * a[1]) / 2
  }
  return area > least * 100 * 100 * ratio
}

// ---------------------------------------------------------------- what shape it has

/** Width by height of DIN A4 and all its relatives. */
export const A4 = 1 / Math.SQRT2
/** So close to it, it is one: paper of letters in America is 9 % wider, and nobody sees a receipt pulled by that little. */
const NEAR = 0.055

/** How far away a phone holds it: the focal length by the diagonal of the picture, when nothing better is known. */
const FOCAL = 0.62
/**
 * Width by height of a flat sheet whose corners are seen like that. Seen from the side it looks shorter than it is; how
 * much follows from its sides, which would meet far away (Zhang, He: Whiteboard scanning). `w` × `h`: of the picture.
 */
export function ratioOfCorners(corners: XY[], w: number, h: number): number {
  const [tl, tr, br, bl] = corners.map(([x, y]): XY => [(x / 100) * w - w / 2, (y / 100) * h - h / 2]), long = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const plain = (long(tl, tr) + long(bl, br)) / (long(tl, bl) + long(tr, br))
  const m = seenFrom([tl, tr, br, bl])
  if (!m) return plain
  const [a, b, , d, e, , g, i] = m, f2 = (FOCAL * Math.hypot(w, h)) ** 2
  const across = (a * a + d * d) / f2 + g * g, down = (b * b + e * e) / f2 + i * i
  const ratio = Math.sqrt(across / down)
  // nobody photographs it that flat: then the corners were wrong
  return Number.isFinite(ratio) && ratio > plain / 2 && ratio < plain * 2 ? ratio : plain
}
/** How far from a right angle (as a cosine, 0 to 1) the corners of a flat thing must be that is seen like that: a board has right ones, so much above 0 means that something else was found. */
export function slantOf(corners: XY[], w: number, h: number): number {
  const m = seenFrom(corners.map(([x, y]): XY => [(x / 100) * w - w / 2, (y / 100) * h - h / 2]))
  if (!m) return 1
  const [a, b, , d, e, , g, i] = m, f2 = (FOCAL * Math.hypot(w, h)) ** 2
  return Math.abs((a * b + d * e) / f2 + g * i) / Math.sqrt(((a * a + d * d) / f2 + g * g) * ((b * b + e * e) / f2 + i * i))
}
/** With its bends: a wavy edge is longer than a straight one. */
export function ratioOf(paper: Pick<Paper, 'corners' | 'bend'>, w: number, h: number): number {
  const ratio = ratioOfCorners(paper.corners, w, h), bend = readBend(paper.bend)
  if (!paper.bend) return paperSize(ratio)
  const at = (i: number, j: number): XY => [i / (ACROSS - 1) + bend[(j * ACROSS + i) * 2], j / (DOWN - 1) + bend[(j * ACROSS + i) * 2 + 1]]
  let across = 0, down = 0
  for (let j = 0; j < DOWN; j++) for (let i = 1; i < ACROSS; i++) across += Math.hypot((at(i, j)[0] - at(i - 1, j)[0]) * ratio, at(i, j)[1] - at(i - 1, j)[1]) / DOWN
  for (let i = 0; i < ACROSS; i++) for (let j = 1; j < DOWN; j++) down += Math.hypot((at(i, j)[0] - at(i, j - 1)[0]) * ratio, at(i, j)[1] - at(i, j - 1)[1]) / ACROSS
  return paperSize(across / down)
}
/** The size it must have been, if it is nearly that. */
export const paperSize = (ratio: number) => [A4, 1 / A4].find((r) => Math.abs(ratio / r - 1) < NEAR) ?? Math.round(ratio * 1000) / 1000
export const isA4 = (ratio: number) => Math.abs(ratio - A4) < 0.001 || Math.abs(ratio - 1 / A4) < 0.001

// ---------------------------------------------------------------- changing it by hand

/** Turned clockwise by so many quarters: another corner is at the top left. */
export function turnPaper(p: Paper, quarters: number): Paper {
  const n = ((quarters % 4) + 4) % 4, at = n && paperMap(p)
  if (!at) return p
  // where a spot of the turned sheet was before
  const was = ([u, v]: XY): XY => (n === 1 ? [v, 1 - u] : n === 2 ? [1 - u, 1 - v] : [1 - v, u])
  const next = paperFrom((u, v) => at(...was([u, v])))
  return next ? { ...p, ...next, ratio: n === 2 ? p.ratio : Math.round((1 / p.ratio) * 1e6) / 1e6 } : p
}

/** Handles on its edge: the corners, and so many between two of them. */
export const BETWEEN = 3
export type Handle = { u: number; v: number }
export const HANDLES: Handle[] = SQUARE.flatMap(([u, v], i) => {
  const [x, y] = SQUARE[(i + 1) % 4]
  return Array.from({ length: BETWEEN + 1 }, (_, k) => ({ u: u + ((x - u) * k) / (BETWEEN + 1), v: v + ((y - v) * k) / (BETWEEN + 1) }))
})
export const isCorner = ({ u, v }: Handle) => (u === 0 || u === 1) && (v === 0 || v === 1)
/** Pulls a handle to a spot of the picture (percent). What is around it goes along; a corner takes the whole sheet with it, so it stays flat where it was. */
export function pull(p: Paper, h: Handle, to: XY): Paper {
  if (isCorner(h)) return { ...p, corners: p.corners.map((c, i) => (SQUARE[i][0] === h.u && SQUARE[i][1] === h.v ? [round(to[0]), round(to[1])] : c)) as Corners }
  const m = seenFrom(p.corners)
  if (!m) return p
  const bend = readBend(p.bend), [x, y] = apply(inverse(m), to), [bx, by] = onGrid(bend, ACROSS, DOWN, 2, h.u, h.v), dx = x - h.u - bx, dy = y - h.v - by
  const side = h.v === 0 || h.v === 1, step = 1 / (BETWEEN + 1)
  for (let j = 0; j < DOWN; j++)
    for (let i = 0; i < ACROSS; i++) {
      const u = i / (ACROSS - 1), v = j / (DOWN - 1)
      // all of it at the handle, nothing at the next ones and at the other side
      const along = Math.abs(side ? u - h.u : v - h.v) / step, away = side ? Math.abs(v - h.v) : Math.abs(u - h.u)
      if (along >= 1) continue
      const k = (0.5 + 0.5 * Math.cos(Math.PI * along)) * (1 - away), n = (j * ACROSS + i) * 2
      bend[n] += dx * k
      bend[n + 1] += dy * k
    }
  return { ...p, bend: packBend(bend) }
}
