import * as ort from 'onnxruntime-web/wasm'
import arabicOf from '@/assets/letters-arabic.json' with { type: 'json' }
import arabic from '@/assets/letters-arabic.onnx?url'
import hebrewOf from '@/assets/letters-hebrew.json' with { type: 'json' }
import hebrew from '@/assets/letters-hebrew.onnx?url'
import lettersOf from '@/assets/letters.json' with { type: 'json' }
import letters from '@/assets/letters.onnx?url'
import lines from '@/assets/lines.onnx?url'
import type { Line } from './ocr'

/*
 * Reads text in two steps, as PaddleOCR does: one model says for every pixel whether it belongs to
 * a line of text, the other one reads each line. That one knows Latin, Greek and Chinese letters;
 * lines it is not sure about are turned round, and shown to one for Arabic and one for Hebrew.
 * Runs in seeing.worker.ts.
 */

/** The longer side of what is looked at for lines; smaller text than about 10 px there is not found. */
const LOOK = 1600
/** from here on a pixel belongs to a line, from here on all of it together is one */
const PIXEL = 0.2, LINE = 0.45
/** Lines are found thinner than they are. */
const AIR = 1.5
/** The longest line a model gets in one piece, in heights of it. */
const LONG = 50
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
/** A model that reads lines. */
type Reader = { url: string; /** what its answers stand for */ signs: string[]; /** the height it wants */ tall: number; /** without colours */ gray?: boolean; /** it does not say how sure it is, only what fits better */ raw?: boolean }
const COMMON: Reader = { url: letters, signs: lettersOf, tall: 48 }
const ARABIC: Reader = { url: arabic, signs: arabicOf, tall: 48 }
const HEBREW: Reader = { url: hebrew, signs: hebrewOf, tall: 80, gray: true, raw: true }

type Point = [number, number]
/** A line, maybe slanted: its middle, length and height in pixels, and the direction it runs in. */
type Box = { x: number; y: number; w: number; h: number; angle: number }

/** Blue first, as the models were trained. */
function tensor(ctx: OffscreenCanvasRenderingContext2D, w: number, h: number, mean: number[], std: number[]) {
  const { data } = ctx.getImageData(0, 0, w, h), n = w * h, out = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[c * n + i] = (data[i * 4 + 2 - c] / 255 - mean[c]) / std[c]
  return new ort.Tensor('float32', out, [1, 3, h, w])
}

/** Dark on light, as on paper, whatever it is in the picture. */
function grays(ctx: OffscreenCanvasRenderingContext2D, w: number, h: number) {
  const { data } = ctx.getImageData(0, 0, w, h), out = new Float32Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) / 127.5 - 1
  // more of a line is ground than letters
  const all = Float32Array.from(out).sort(), low = all[Math.floor(all.length * 0.02)], high = all[Math.floor(all.length * 0.98)], dark = all[all.length >> 1] < (low + high) / 2
  if (dark) for (let i = 0; i < out.length; i++) out[i] = -out[i]
  return new ort.Tensor('float32', out, [1, 1, h, w])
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

/** Letters, not digits, which others use too. */
const RTL = /(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}]/gu
const many = (text: string, what: RegExp) => text.match(what)?.length ?? 0

/** An angle in quarters of a turn: 0 upright, 1 running down, 2 upside down, -1 running up. */
const quarters = (angle: number) => {
  const q = Math.round(angle / (Math.PI / 2))
  return q === -2 ? 2 : q
}

/** How most of it stands. */
function mainOf(all: { box: Box; letters: number }[]): number {
  const most = new Map<number, number>()
  for (const { box, letters } of all) most.set(quarters(box.angle), (most.get(quarters(box.angle)) ?? 0) + letters)
  return [...most].reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0])[0]
}

/** Reading order: lines next to each other from left to right, then down; a paper lying askew or on its head is turned upright for it. */
function inOrder(found: { line: Line; box: Box }[]): Line[] {
  const main = mainOf(found.map(({ line, box }) => ({ box, letters: line.text.length })))
  const turns = found.filter((f) => quarters(f.box.angle) === main).map((f) => f.box.angle).sort((a, b) => a - b)
  const turn = turns[turns.length >> 1] ?? 0, cos = Math.cos(turn), sin = Math.sin(turn)
  const all = found.map(({ line, box }) => {
    const c = Math.abs(Math.cos(box.angle - turn)), s = Math.abs(Math.sin(box.angle - turn))
    return { line, h: box.h, x: box.x * cos + box.y * sin - (box.w * c + box.h * s) / 2, y: box.y * cos - box.x * sin, down: quarters(box.angle) - main === 1 }
  })
  const rows: (typeof all)[] = []
  for (const l of all.sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1)
    if (row && l.y - row[0].y < Math.min(l.h, row[0].h) * 0.5) row.push(l)
    else rows.push([l])
  }
  // Arabic and Hebrew go from right to left, and so do columns one next to the other
  const back = (r: typeof all) => r.filter((l) => l.down || many(l.line.text, RTL)).length > r.length / 2
  return rows.flatMap((r) => r.sort((a, b) => (back(r) ? b.x - a.x : a.x - b.x)).map((l) => l.line))
}

const percent = (v: number, of: number) => Math.round((v / of) * 10_000) / 100
/** Where a line is, in percent of the picture; of a slanted one also how it lies. */
function placeOf({ x, y, w, h, angle }: Box, { width, height }: ImageBitmap): Pick<Line, 'at' | 'tilt'> {
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle)), W = w * cos + h * sin, H = w * sin + h * cos
  const part = (v: number, of: number) => Math.min(100, Math.max(0, percent(v, of)))
  const left = part(x - W / 2, width), top = part(y - H / 2, height), size = (to: number, from: number) => Math.round((to - from) * 100) / 100
  const degrees = Math.round((angle * 1800) / Math.PI) / 10
  return { at: [left, top, size(part(x + W / 2, width), left), size(part(y + H / 2, height), top)], ...(sin * w < h * STRAIGHT && Math.cos(angle) > 0 ? {} : { tilt: [degrees, percent(w, width), percent(h, height)] }) }
}

const MIRROR: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '«': '»', '»': '«', '<': '>', '>': '<' }
/** The models for Arabic and Hebrew say what they see from left to right; numbers and Latin words in between are read that way. */
const turnRound = (text: string) => (text.match(/[A-Za-z0-9٠-٩](?:[A-Za-z0-9٠-٩ :*./%+-]*[A-Za-z0-9٠-٩%])?|[^]/gu) ?? []).reverse().map((c) => MIRROR[c] ?? c).join('').replace(/ +/g, ' ').trim()

/** One letter: how far from the beginning of the line, in heights of it, and how sure it is. */
type Sign = { text: string; at: number; sure: number }
/** One line cut out, turned straight, and read. */
async function read({ url, signs: known, tall, gray, raw }: Reader, bitmap: ImageBitmap, box: Box): Promise<Sign[]> {
  const model = await start(url), k = tall / box.h, w = Math.ceil(Math.max(tall, Math.min(LONG * tall, box.w * k)) / 4) * 4
  const canvas = new OffscreenCanvas(w, tall), ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(w / 2, tall / 2)
  ctx.scale(w / box.w, k)
  ctx.rotate(-box.angle)
  ctx.drawImage(bitmap, -box.x, -box.y)
  const half = [0.5, 0.5, 0.5], out = (await model.run({ [model.inputNames[0]]: gray ? grays(ctx, w, tall) : tensor(ctx, w, tall, half, half) }))[model.outputNames[0]]
  const [, steps, signs] = out.dims, p = out.data as Float32Array, found: Sign[] = []
  let last = 0
  for (let s = 0; s < steps; s++) {
    let best = 0
    for (let c = 1; c < signs; c++) if (p[s * signs + c] > p[s * signs + best]) best = c
    // 0: nothing new here
    if (best && best !== last) {
      const top = p[s * signs + best]
      let sum = 0
      if (raw) for (let c = 0; c < signs; c++) sum += Math.exp(p[s * signs + c] - top)
      found.push({ text: known[best - 1] ?? ' ', at: ((s + 0.5) / steps) * (box.w / box.h), sure: raw ? 1 / sum : top })
    }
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
  const letters = arabic.filter((s) => s.text !== ' ')
  const more = others.filter((s) => LATIN.test(s.text) && s.sure >= SURELY && !letters.some((l) => Math.abs(l.at - s.at) < APART))
  // a single letter is only a stroke of an Arabic one
  const out = [...arabic, ...more.filter((s) => !/[A-Za-z]/.test(s.text) || more.some((o) => o !== s && Math.abs(o.at - s.at) < 1))]
  // words of their own
  return out.sort((a, b) => a.at - b.at).flatMap((s, i) => (i && LATIN.test(s.text) !== LATIN.test(out[i - 1].text) ? [{ ...s, text: ' ' }, s] : [s]))
}

/** A line a model is less sure of than this may stand on its head, or be written in letters it does not know. */
const DOUBT = 0.9
/** So many letters are a word. */
const WORD = 4
/** For the model for Hebrew, the biggest one: a line that surely consists of letters, and is not Latin. Of 60 photos without Hebrew it is loaded for one. */
const LETTERS = 0.5, NEITHER = 0.85
/** No word is written like that. */
const MIXED = /[A-Za-z]\p{Script=Hebrew}|\p{Script=Hebrew}[A-Za-z]/u
/** So much surer it has to be to turn a line round. */
const TURNED = 0.05

type Seen = { box: Box; signs: Sign[]; sure: number }
const flip = (box: Box): Box => ({ ...box, angle: box.angle > 0 ? box.angle - Math.PI : box.angle + Math.PI })
/** A line as this model reads it best: as it was found, or the other way round. */
async function readBoth(by: Reader, bitmap: ImageBitmap, box: Box): Promise<Seen> {
  const one = async (box: Box) => {
    const signs = await read(by, bitmap, box)
    return { box, signs, sure: sureOf(signs) }
  }
  const first = await one(box)
  if (first.sure >= DOUBT || first.signs.length < WORD - 1) return first
  const other = await one(flip(box))
  return other.sure > first.sure + TURNED && other.signs.length >= WORD - 1 ? other : first
}

/** Where most of it stands on its head, so do short words that can be read both ways; and none does where all others stand upright: "1,29" is "62'1" too. */
async function alike(all: Seen[], bitmap: ImageBitmap) {
  const main = mainOf(all.map((l) => ({ box: l.box, letters: l.signs.length }))), against = main === 2 ? 0 : main === 0 ? 2 : main === -1 ? 1 : null
  for (const [i, l] of all.entries()) {
    if (against === null || quarters(l.box.angle) !== against || !l.signs.length) continue
    const box = flip(l.box), signs = await read(COMMON, bitmap, box), sure = sureOf(signs)
    if (sure >= SURE && sure > l.sure - 0.15) all[i] = { box, signs, sure }
  }
  return all
}

/** Letters one below the other, each upright, are found one by one: a word. */
function columns(all: Seen[]): Seen[] {
  const one = (l: Seen) => l.signs.length < WORD && l.sure >= SURE && /^\p{L}+$/u.test(textOf(l.signs))
  const size = ({ box: { w, h, angle } }: Seen) => {
    const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle))
    return { w: w * c + h * s, h: w * s + h * c }
  }
  const out = all.filter((l) => !one(l)), open: Seen[][] = []
  for (const l of all.filter(one).sort((a, b) => a.box.y - b.box.y)) {
    const { w, h } = size(l), top = l.box.y - h / 2
    const on = open.find((c) => {
      const last = c.at(-1)!, s = size(last), gap = top - (last.box.y + s.h / 2)
      return Math.abs(last.box.x - l.box.x) < Math.min(w, s.w) * 0.4 && Math.abs(gap) < Math.min(w, s.w) * 0.35
    })
    if (on) on.push(l)
    else open.push([l])
  }
  for (const c of open) {
    const signs = c.flatMap((l) => l.signs), top = c[0].box.y - size(c[0]).h / 2, end = c.at(-1)!.box.y + size(c.at(-1)!).h / 2
    if (c.length < 2 || signs.length < WORD) out.push(...c)
    else out.push({ box: { x: c.reduce((s, l) => s + l.box.x, 0) / c.length, y: (top + end) / 2, w: end - top, h: Math.max(...c.map((l) => size(l).w)), angle: Math.PI / 2 }, signs, sure: sureOf(signs) })
  }
  return out
}

export async function readLines(bitmap: ImageBitmap, enough = SURE): Promise<Line[]> {
  const finder = await start(lines)
  const k = Math.min(1, LOOK / Math.max(bitmap.width, bitmap.height)), round = (n: number) => Math.max(32, Math.round((n * k) / 32) * 32)
  const W = round(bitmap.width), H = round(bitmap.height)
  const canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, W, H)
  const map = (await finder.run({ [finder.inputNames[0]]: tensor(ctx, W, H, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) }))[finder.outputNames[0]].data as Float32Array
  const kx = bitmap.width / W, ky = bitmap.height / H, seen: Seen[] = []
  // back to the pixels of the picture, where the letters are sharper
  for (const b of boxesIn(map, W, H)) seen.push(await readBoth(COMMON, bitmap, { x: b.x * kx, y: b.y * ky, w: b.w * kx, h: b.h * ky, angle: b.angle }))
  const all = columns(await alike(seen, bitmap)).map((l) => ({ ...l, text: textOf(l.signs), arabic: undefined as Seen | undefined }))
  // most photos have something that is a little like a line: that alone is no reason to load another model
  const unsure = all.filter((l) => l.sure < DOUBT && l.box.w > l.box.h), doubtful = unsure.some((l) => l.signs.length >= WORD) ? unsure : []
  const rightToLeft = ({ signs }: Seen) => many(textOf(signs), RTL) > signs.length / 3
  for (const l of doubtful) {
    const arabic = (l.arabic = await readBoth(ARABIC, bitmap, l.box))
    if (arabic.sure > l.sure && rightToLeft(arabic)) Object.assign(l, { box: arabic.box, sure: arabic.sure, text: turnRound(textOf(together(arabic.signs, arabic.box === l.box ? l.signs : []))) })
  }
  // both know Latin letters: where neither is sure of them, they are probably others
  const hebrew = async (lines: typeof doubtful) => {
    let some = false
    for (const l of lines) {
      const other = await readBoth(HEBREW, bitmap, l.box), text = textOf(other.signs)
      if (other.sure < DOUBT || !rightToLeft(other) || MIXED.test(text)) continue
      Object.assign(l, { box: other.box, sure: other.sure, text: turnRound(text) })
      some = true
    }
    return some
  }
  const others = (l: (typeof all)[number]) => l.signs.length >= WORD && l.sure >= LETTERS && l.arabic!.sure < NEITHER
  const left = doubtful.filter((l) => l.sure < DOUBT)
  // short words only beside longer ones
  if (await hebrew(left.filter(others))) await hebrew(left.filter((l) => !others(l)))
  const found = all.filter((l) => l.sure >= enough && /[\p{L}\p{N}]/u.test(l.text)).map(({ text, box }) => ({ line: { text, ...placeOf(box, bitmap) }, box }))
  return inOrder(found)
}
