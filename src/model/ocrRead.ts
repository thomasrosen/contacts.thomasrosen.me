import * as ort from 'onnxruntime-web/wasm'
import arabicOf from '@/assets/letters-arabic.json' with { type: 'json' }
import arabic from '@/assets/letters-arabic.onnx?url'
import lettersOf from '@/assets/letters.json' with { type: 'json' }
import letters from '@/assets/letters.onnx?url'
import lines from '@/assets/lines.onnx?url'
import type { Line } from './ocr'

/*
 * Reads text in two steps, as PaddleOCR does: one model says for every pixel whether it belongs to
 * a line of text, the other one reads each line. That one knows Latin, Greek and Chinese letters;
 * lines it is not sure about are shown to one for Arabic. Runs in seeing.worker.ts.
 */

/** The longer side of what is looked at for lines; smaller text than about 10 px there is not found. */
const LOOK = 1600
/** from here on a pixel belongs to a line, from here on all of it together is one */
const PIXEL = 0.2, LINE = 0.45
/** Lines are found thinner than they are. */
const AIR = 1.5
/** The height the reading model wants, and the longest line it gets in one piece. */
const TALL = 48, LONG = 2400
/** Less sure ones are mostly patterns that only look like letters. */
const SURE = 0.72
const MOST = 400
/** A line whose ends are off by less than this part of its height is straight. */
const STRAIGHT = 0.3

const sessions = new Map<string, Promise<ort.InferenceSession>>()
/** A model, loaded when it is needed for the first time. */
function start(url: string) {
  let s = sessions.get(url)
  if (!s) {
    s = ort.InferenceSession.create(url, { executionProviders: ['wasm'], logSeverityLevel: 3 }).catch((err) => {
      sessions.delete(url)
      throw err
    })
    sessions.set(url, s)
  }
  return s
}
type Reader = { model: ort.InferenceSession; /** what its answers stand for */ signs: string[] }

type Point = [number, number]
/** A line, maybe slanted: its middle, length and height in pixels, and the direction it runs in. */
type Box = { x: number; y: number; w: number; h: number; angle: number }

/** Blue first, as the models were trained. */
function tensor(ctx: OffscreenCanvasRenderingContext2D, w: number, h: number, mean: number[], std: number[]) {
  const { data } = ctx.getImageData(0, 0, w, h), n = w * h, out = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[c * n + i] = (data[i * 4 + 2 - c] / 255 - mean[c]) / std[c]
  return new ort.Tensor('float32', out, [1, 3, h, w])
}

/** The outer points of a cloud, in order. */
function hull(points: Point[]): Point[] {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: Point[]) => {
    const out: Point[] = []
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]]
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break
        out.pop()
      }
      out.push(p)
    }
    out.pop()
    return out
  }
  return points.length < 3 ? points : [...half(points), ...half([...points].reverse())]
}

/** The smallest rectangle around the points; it runs along one side of the hull. */
function around(points: Point[]): Box {
  const ring = hull(points)
  let best: (Box & { area: number }) | null = null
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]], angle = Math.atan2(b[1] - a[1], b[0] - a[0]), cos = Math.cos(angle), sin = Math.sin(angle)
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
    for (const [x, y] of ring) {
      const u = x * cos + y * sin, v = y * cos - x * sin
      u0 = Math.min(u0, u)
      u1 = Math.max(u1, u)
      v0 = Math.min(v0, v)
      v1 = Math.max(v1, v)
    }
    const w = u1 - u0 + 1, h = v1 - v0 + 1, u = (u0 + u1) / 2, v = (v0 + v1) / 2
    if (!best || w * h < best.area) best = { x: u * cos - v * sin, y: u * sin + v * cos, w, h, angle, area: w * h }
  }
  let { x, y, w, h, angle } = best ?? { x: points[0][0], y: points[0][1], w: 1, h: 1, angle: 0 }
  // from left to right, or down where it stands upright
  angle = ((angle % Math.PI) + Math.PI) % Math.PI
  if (angle > Math.PI / 4) {
    ;[w, h] = [h, w]
    angle -= Math.PI / 2
    if (angle > Math.PI / 4) {
      ;[w, h] = [h, w]
      angle -= Math.PI / 2
    }
  }
  if (h > w * 1.5) {
    ;[w, h] = [h, w]
    angle += Math.PI / 2
  }
  return { x, y, w, h, angle }
}

/** Where the lines are, in pixels of the map. */
function boxesIn(map: Float32Array, W: number, H: number): Box[] {
  const seen = new Uint8Array(W * H), stack: number[] = [], boxes: Box[] = []
  for (let from = 0; from < map.length && boxes.length < MOST; from++) {
    if (seen[from] || map[from] < PIXEL) continue
    const edge: Point[] = []
    let sum = 0, count = 0
    seen[from] = 1
    stack.push(from)
    while (stack.length) {
      const i = stack.pop()!, x = i % W, y = (i - x) / W
      sum += map[i]
      count++
      let inside = 0
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy, j = ny * W + nx
          if (nx < 0 || ny < 0 || nx >= W || ny >= H || map[j] < PIXEL) continue
          inside++
          if (!seen[j]) {
            seen[j] = 1
            stack.push(j)
          }
        }
      if (inside < 9) edge.push([x, y])
    }
    if (count < 12 || sum / count < LINE) continue
    const box = around(edge), more = (box.w * box.h * AIR) / (2 * (box.w + box.h))
    if (Math.min(box.w, box.h) < 3) continue
    boxes.push({ ...box, w: box.w + 2 * more, h: box.h + 2 * more })
  }
  return boxes
}

const ARABIC = /\p{Script=Arabic}/gu
const many = (text: string, what: RegExp) => text.match(what)?.length ?? 0

/** Reading order: lines next to each other from left to right, then down; a paper lying askew is straightened for it. */
function inOrder(found: { line: Line; box: Box }[]): Line[] {
  const turns = found.map((f) => f.box.angle).filter((a) => Math.abs(a) < 0.6).sort((a, b) => a - b)
  const turn = turns[turns.length >> 1] ?? 0, cos = Math.cos(turn), sin = Math.sin(turn)
  const all = found.map(({ line, box }) => ({ line, h: box.h, x: box.x * cos + box.y * sin - box.w / 2, y: box.y * cos - box.x * sin }))
  const rows: (typeof all)[] = []
  for (const l of all.sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1)
    if (row && l.y - row[0].y < Math.min(l.h, row[0].h) * 0.5) row.push(l)
    else rows.push([l])
  }
  // Arabic goes from right to left
  const back = (r: typeof all) => r.filter((l) => many(l.line.text, ARABIC)).length > r.length / 2
  return rows.flatMap((r) => r.sort((a, b) => (back(r) ? b.x - a.x : a.x - b.x)).map((l) => l.line))
}

const percent = (v: number, of: number) => Math.round((v / of) * 10_000) / 100
/** Where a line is, in percent of the picture; of a slanted one also how it lies. */
function placeOf({ x, y, w, h, angle }: Box, { width, height }: ImageBitmap): Pick<Line, 'at' | 'tilt'> {
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle)), W = w * cos + h * sin, H = w * sin + h * cos
  const part = (v: number, of: number) => Math.min(100, Math.max(0, percent(v, of)))
  const left = part(x - W / 2, width), top = part(y - H / 2, height), size = (to: number, from: number) => Math.round((to - from) * 100) / 100
  const degrees = Math.round((angle * 1800) / Math.PI) / 10
  return { at: [left, top, size(part(x + W / 2, width), left), size(part(y + H / 2, height), top)], ...(sin * w < h * STRAIGHT ? {} : { tilt: [degrees, percent(w, width), percent(h, height)] }) }
}

/** The model for Arabic says what it sees from left to right; numbers and Latin words in between are read that way. */
const turnRound = (text: string) => (text.match(/[A-Za-z0-9٠-٩ :*./%+-]+|[^]/gu) ?? []).reverse().join('').replace(/ +/g, ' ').trim()

/** One letter: how far from the beginning of the line, in heights of it, and how sure it is. */
type Sign = { text: string; at: number; sure: number }
/** One line cut out, turned straight, and read. */
async function read({ model, signs: known }: Reader, bitmap: ImageBitmap, box: Box): Promise<Sign[]> {
  const k = TALL / box.h, w = Math.max(TALL, Math.min(LONG, Math.round(box.w * k)))
  const canvas = new OffscreenCanvas(w, TALL), ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(w / 2, TALL / 2)
  ctx.scale(w / box.w, k)
  ctx.rotate(-box.angle)
  ctx.drawImage(bitmap, -box.x, -box.y)
  const half = [0.5, 0.5, 0.5]
  const out = (await model.run({ [model.inputNames[0]]: tensor(ctx, w, TALL, half, half) }))[model.outputNames[0]]
  const [, steps, signs] = out.dims, p = out.data as Float32Array, found: Sign[] = []
  let last = 0
  for (let s = 0; s < steps; s++) {
    let best = 0
    for (let c = 1; c < signs; c++) if (p[s * signs + c] > p[s * signs + best]) best = c
    // 0: nothing new here
    if (best && best !== last) found.push({ text: known[best - 1] ?? ' ', at: ((s + 0.5) / steps) * (box.w / box.h), sure: p[s * signs + best] })
    last = best
  }
  return found
}
const textOf = (signs: Sign[]) => signs.map((s) => s.text).join('').trim()
const sureOf = (signs: Sign[]) => signs.reduce((sum, s) => sum + s.sure, 0) / (signs.length || 1)

const LATIN = /[A-Za-z0-9€$%+.,:/@-]/
/** How far from an Arabic letter others stand, in heights of the line, and how sure they are. */
const APART = 0.45, SURELY = 0.85
/** An Arabic line, with the Latin words and numbers in it the model for Arabic passes over. */
function together(arabic: Sign[], others: Sign[]): Sign[] {
  const letters = arabic.filter((s) => s.text !== ' '), out = [...arabic]
  for (const s of others) if (LATIN.test(s.text) && s.sure >= SURELY && !letters.some((l) => Math.abs(l.at - s.at) < APART)) out.push(s)
  // words of their own
  return out.sort((a, b) => a.at - b.at).flatMap((s, i) => (i && LATIN.test(s.text) !== LATIN.test(out[i - 1].text) ? [{ ...s, text: ' ' }, s] : [s]))
}

/** A line the first model is less sure of than this may be written in letters it does not know. */
const DOUBT = 0.9
/** So many letters are a word. */
const WORD = 4

export async function readLines(bitmap: ImageBitmap, enough = SURE): Promise<Line[]> {
  const [finder, reader] = await Promise.all([start(lines), start(letters)])
  const k = Math.min(1, LOOK / Math.max(bitmap.width, bitmap.height)), round = (n: number) => Math.max(32, Math.round((n * k) / 32) * 32)
  const W = round(bitmap.width), H = round(bitmap.height)
  const canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, W, H)
  const map = (await finder.run({ [finder.inputNames[0]]: tensor(ctx, W, H, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) }))[finder.outputNames[0]].data as Float32Array
  const kx = bitmap.width / W, ky = bitmap.height / H, all: { box: Box; signs: Sign[]; sure: number }[] = []
  for (const b of boxesIn(map, W, H)) {
    // back to the pixels of the picture, where the letters are sharper
    const box: Box = { x: b.x * kx, y: b.y * ky, w: b.w * kx, h: b.h * ky, angle: b.angle }, signs = await read({ model: reader, signs: lettersOf }, bitmap, box)
    all.push({ box, signs, sure: sureOf(signs) })
  }
  const doubtful = (l: (typeof all)[number]) => l.sure < DOUBT && l.box.w > l.box.h
  // most photos have something that is a little like a line: that alone is no reason to load another model
  const foreign = all.some((l) => doubtful(l) && l.signs.length >= WORD) ? { model: await start(arabic), signs: arabicOf } : null
  const found: { line: Line; box: Box }[] = []
  for (const l of all) {
    let text = textOf(l.signs), { sure } = l
    if (foreign && doubtful(l)) {
      const other = await read(foreign, bitmap, l.box)
      if (sureOf(other) > sure && many(textOf(other), ARABIC) > other.length / 3) {
        text = turnRound(textOf(together(other, l.signs)))
        sure = sureOf(other)
      }
    }
    if (sure < enough || !/[\p{L}\p{N}]/u.test(text)) continue
    found.push({ line: { text, ...placeOf(l.box, bitmap) }, box: l.box })
  }
  return inOrder(found)
}
