import { cleanPaper } from './paperClean'
import { drawFrom } from './paperDraw'
import { paperMap } from './paperFit'
import { pixelsOf, type Piece } from './paperJoin'
import type { Pixels } from './sheetAlign'
import type { XY } from './sheetFit'

/*
 * Draws a whole sheet of paper from several photos of parts of it (paperJoin.ts says how they lie in it).
 *
 * Every spot comes from one photo only: two of them on top of each other would blur. Which one is decided by how sharp it is
 * there and how far its own edge is away; and a word or a line that lies where two meet comes as a
 * whole from one of them. Between words the paper is white in all of them, so nobody sees where they meet.
 *
 * One photo after the other is given and drawn, so a phone never holds all of them at once.
 */

/** A photo of a part: its size in pixels, and where it shows it. */
export type Part = Pick<Piece, 'corners' | 'bend' | 'box'> & { w: number; h: number }

/** How many pixels the whole gets: as sharp as the sharpest photo, as long as that is not too much. */
export function wholePixels(parts: Part[], ratio: number, most: number): { w: number; h: number } {
  const own = Math.max(...parts.map((p) => pixelsOf(p, p))), wide = Math.max(own, Math.min(own * 2, 1200)), k = Math.min(1, Math.sqrt(most / ((wide * wide) / ratio)), 16000 / Math.max(wide, wide / ratio))
  return { w: Math.max(1, Math.round(wide * k)), h: Math.max(1, Math.round((wide * k) / ratio)) }
}

/** A word is looked at in so many cells from top to bottom. */
const CELLS = 7
/** Darker than this (0 to 1) something is on the paper. */
const INK = 0.16
/** So near to its edge (in lines of text) a photo is only taken where there is no other. */
const RIM = 2.5
/** So much sharper another one has to be to take over: else a sheet would be a patchwork for nothing. */
const BETTER = 1.12
/** How sharp it is somewhere is measured over so many cells around. */
const AROUND = 10
/** Where photos are not made white, they run into each other over so many cells. */
const SOFT = 3

/** Draws the photos of a sheet one by one. `clean`: on white. */
export function wholeSheet(parts: Part[], ratio: number, line: number, most: number, clean: boolean) {
  const { w: W, h: H } = wholePixels(parts, ratio, most), out = new Uint8ClampedArray(W * H * 4).fill(255), cell = Math.max(2, Math.round((line * W) / CELLS)), cols = Math.ceil(W / cell), rows = Math.ceil(H / cell)
  /** how good what is there is, and how much of it is covered by ink */
  const good = new Float32Array(cols * rows), ink = new Float32Array(cols * rows)
  let any = false
  /** False: with this photo it can't be on white, it is no paper with something on it. */
  const add = (i: number, src: Pixels): boolean => {
    const part = parts[i], at = paperMap(part)
    if (!at) return true
    // whole cells, and some around it, so nothing is cut off
    const [l, t, r, b] = part.box, x0 = Math.max(0, Math.floor((l * W) / cell)) * cell, y0 = Math.max(0, Math.floor((t * H) / cell)) * cell, x1 = Math.min(W, Math.ceil((r * W) / cell) * cell), y1 = Math.min(H, Math.ceil((b * H) / cell) * cell), w = x1 - x0, h = y1 - y0
    if (w < 3 || h < 3) return true
    const own = (x: number, y: number): XY => at((x / W - l) / (r - l), (y / H - t) / (b - t)), flat = drawFrom(src, w, h, (x, y) => own(x + x0, y + y0))
    const pic = clean ? cleanPaper(flat) : flat
    if (!pic) return false
    // ---- how good it is, cell by cell
    const c0 = x0 / cell, r0 = y0 / cell, cw = Math.ceil(w / cell), ch = Math.ceil(h / cell), mine = new Float32Array(cw * ch), on = new Float32Array(cw * ch), fine = pixelsOf(part, part), sharp = sharpness(flat, cell, cw, ch)
    for (let j = 0; j < ch; j++)
      for (let k = 0; k < cw; k++) {
        const cx = x0 + (k + 0.5) * cell, cy = y0 + (j + 0.5) * cell, e = cell * 0.6
        let inside = Infinity
        for (const [dx, dy] of [[-e, -e], [e, -e], [e, e], [-e, e]]) { const [x, y] = own(cx + dx, cy + dy); inside = Math.min(inside, x / 100 * part.w, y / 100 * part.h, (1 - x / 100) * part.w, (1 - y / 100) * part.h) }
        if (!(inside >= 1)) continue
        // pixels of the photo → lines of text
        const far = inside / (fine * line)
        mine[j * cw + k] = sharp[j * cw + k] * (0.05 + 0.95 * Math.min(1, far / RIM))
        let dark = 0, all = 0
        for (let y = j * cell; y < Math.min(h, (j + 1) * cell); y += 1) for (let x = k * cell; x < Math.min(w, (k + 1) * cell); x += 1) { const n = (y * w + x) * 4, d = 255 - Math.min(pic.data[n], pic.data[n + 1], pic.data[n + 2]); dark = Math.max(dark, d); all += d / 255 }
        on[j * cw + k] = dark > INK * 255 ? all / (cell * cell) + 1e-3 : 0
      }
    const all = (k: number, j: number) => (j + r0) * cols + k + c0
    // ---- whose each cell is: 1 this photo's
    const take = new Uint8Array(cw * ch)
    for (let j = 0; j < ch; j++) for (let k = 0; k < cw; k++) { const n = j * cw + k; take[n] = mine[n] > good[all(k, j)] * BETTER ? 1 : 0 }
    if (any) {
      const seen = new Uint8Array(cw * ch), todo: number[] = [], something = (k: number, j: number) => (on[j * cw + k] && mine[j * cw + k]) || ink[all(k, j)]
      for (let from = 0; from < seen.length; from++) {
        if (seen[from] || !something(from % cw, Math.floor(from / cw)) || !mine[from] || !good[all(from % cw, Math.floor(from / cw))]) continue
        // all of a word: letters are at most two cells apart
        const word: number[] = []
        seen[from] = 1
        todo.push(from)
        while (todo.length) {
          const n = todo.pop()!, k = n % cw, j = Math.floor(n / cw)
          word.push(n)
          for (let dj = -1; dj <= 1; dj++) for (let dk = -2; dk <= 2; dk++) {
            const p = k + dk, q = j + dj, m = q * cw + p
            if (p < 0 || q < 0 || p >= cw || q >= ch || seen[m] || !something(p, q)) continue
            seen[m] = 1
            todo.push(m)
          }
        }
        const mineAll = word.every((n) => mine[n] > 0), theirs = word.every((n) => good[all(n % cw, Math.floor(n / cw))] > 0)
        if (!mineAll && !theirs) {
          between(word, cw, (n) => mine[n] > 0, (n) => good[all(n % cw, Math.floor(n / cw))] > 0, (n) => on[n] + ink[all(n % cw, Math.floor(n / cw))], (n, to) => { take[n] = to })
          continue
        }
        const votes = word.reduce((s, n) => s + take[n], 0), to = mineAll && theirs ? (votes * 2 > word.length ? 1 : 0) : mineAll ? 1 : 0
        for (const n of word) {
          // and a bit of the paper around it
          const k = n % cw, j = Math.floor(n / cw)
          for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
            const p = k + dk, q = j + dj, m = q * cw + p
            if (p < 0 || q < 0 || p >= cw || q >= ch || (!(dj === 0 && dk === 0) && something(p, q)) || !(to ? mine[m] : good[all(p, q)])) continue
            take[m] = to
          }
        }
      }
    }
    // ---- and there it is drawn
    const light = clean || !any ? undefined : evenly(pic, out, W, x0, y0, (x, y) => { const k = Math.floor(x / cell), j = Math.floor(y / cell); return mine[j * cw + k] > 0 && good[all(k, j)] > 0 })
    const soft = clean || !any ? undefined : blurred(take, cw, ch, SOFT)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = Math.floor(x / cell), j = Math.floor(y / cell), c = j * cw + k
        if (!mine[c]) continue
        const there = good[all(k, j)] > 0
        let much: number = take[c]
        if (soft && there) {
          const u = Math.max(0, Math.min(cw - 1.001, (x + 0.5) / cell - 0.5)), v = Math.max(0, Math.min(ch - 1.001, (y + 0.5) / cell - 0.5)), a = Math.floor(u), b = Math.floor(v), s = u - a, q = v - b, n = b * cw + a, right = a + 1 < cw ? 1 : 0, down = b + 1 < ch ? cw : 0
          much = (soft[n] * (1 - s) + soft[n + right] * s) * (1 - q) + (soft[n + down] * (1 - s) + soft[n + down + right] * s) * q
        } else if (!there) much = 1
        if (!much) continue
        const from = (y * w + x) * 4, to = ((y + y0) * W + x + x0) * 4
        for (let n = 0; n < 3; n++) out[to + n] = out[to + n] * (1 - much) + pic.data[from + n] * (light?.[n] ?? 1) * much
      }
    for (let j = 0; j < ch; j++) for (let k = 0; k < cw; k++) { const n = j * cw + k, o = all(k, j); if (!mine[n] || (!take[n] && good[o])) continue; good[o] = mine[n]; ink[o] = on[n] }
    return (any = true)
  }
  return {
    /** the order they are drawn in: the sharpest first */
    order: parts.map((_, i) => i).sort((a, b) => pixelsOf(parts[b], parts[b]) - pixelsOf(parts[a], parts[a])),
    add,
    done: (): Pixels | undefined => {
      const whole = { w: W, h: H, data: out }
      if (any && clean) trim(whole, line * W)
      return any ? whole : undefined
    },
  }
}

/** So deep (in lines of text) what lies around a sheet may reach into it. */
const DEEP = 2.5
/** Takes away what is left of the table at the edges of a sheet: dark spots that begin there, thicker than a printed line and not reaching far. */
function trim({ w, h, data }: Pixels, line: number) {
  const seen = new Uint8Array(w * h), dark = (n: number) => Math.min(data[n * 4], data[n * 4 + 1], data[n * 4 + 2]) < 215, deep = DEEP * line
  for (let i = 0; i < 2 * (w + h); i++) {
    const from = i < w ? i : i < 2 * w ? (h - 1) * w + i - w : i < 2 * w + h ? (i - 2 * w) * w : (i - 2 * w - h) * w + w - 1
    if (seen[from] || !dark(from)) continue
    const all = [from]
    let wide = 0, far = 0
    seen[from] = 1
    for (let k = 0; k < all.length; k++) {
      const n = all[k], x = n % w, y = (n - x) / w, out = Math.min(x, y, w - 1 - x, h - 1 - y)
      if (!out) wide++
      far = Math.max(far, out)
      for (const m of [x ? n - 1 : -1, x < w - 1 ? n + 1 : -1, y ? n - w : -1, y < h - 1 ? n + w : -1]) if (m >= 0 && !seen[m] && dark(m)) { seen[m] = 1; all.push(m) }
    }
    if (far < deep && (wide > line * 0.3 || far < line * 0.3)) for (const n of all) data.fill(255, n * 4, n * 4 + 4)
  }
}

/** A line of text that neither photo shows all of: where it goes from one to the other, as little ink as possible is cut, best between two words. */
function between(cells: number[], cw: number, mine: (n: number) => boolean, theirs: (n: number) => boolean, ink: (n: number) => number, give: (n: number, to: 0 | 1) => void) {
  const xs = cells.map((n) => n % cw), l = Math.min(...xs), r = Math.max(...xs), top = Math.floor(Math.min(...cells) / cw), rows = Math.floor(Math.max(...cells) / cw) - top + 1, wide = r - l + 1, inside = new Set(cells)
  const at = (x: number) => cells.filter((n) => n % cw === x), from = at(l), to = at(r)
  // this photo on the left or on the right
  const left = from.every(mine) && !from.every(theirs) && to.every(theirs), right = to.every(mine) && !to.every(theirs) && from.every(theirs)
  if (left === right) return
  const a = left ? mine : theirs, b = left ? theirs : mine
  /** what it costs when a row goes over before this cell: every cell it can't take from its photo, and the ink there */
  let last: number[] = []
  const back: number[][] = []
  for (let j = 0; j < rows; j++) {
    const row = Array.from({ length: wide }, (_, x) => (top + j) * cw + l + x), before = [0], after = [0]
    for (const n of row) before.push(before[before.length - 1] + (inside.has(n) && !a(n) ? 50 : 0))
    for (const n of row.slice().reverse()) after.unshift(after[0] + (inside.has(n) && !b(n) ? 50 : 0))
    const own = Array.from({ length: wide + 1 }, (_, x) => before[x] + after[x] + (x < wide && inside.has(row[x]) ? ink(row[x]) : 0) + (x && inside.has(row[x - 1]) ? ink(row[x - 1]) : 0) + Math.abs(x - wide / 2) * 1e-4)
    const step: number[] = []
    last = own.map((c, x) => {
      if (!j) return c
      let best = x
      for (const d of [-1, 1]) if ((last[x + d] ?? Infinity) + 0.02 < last[best]) best = x + d
      step[x] = best
      return c + last[best]
    })
    back.push(step)
  }
  for (let j = rows - 1, x = last.indexOf(Math.min(...last)); j >= 0; j--) {
    for (let i = 0; i < wide; i++) { const n = (top + j) * cw + l + i; if (inside.has(n)) give(n, (i < x) === left ? (mine(n) ? 1 : 0) : theirs(n) ? 0 : 1) }
    x = back[j][x] ?? x
  }
}

/** How sharp a picture is in each cell: how steep the strongest changes from light to dark are there. What is the same in two photos is steeper in the sharper one, and the grain of the paper hardly counts. */
function sharpness({ w, h, data }: Pixels, cell: number, cw: number, ch: number): Float32Array {
  const two = new Float32Array(cw * ch), four = new Float32Array(cw * ch), bright = (i: number) => data[i] + data[i + 1] * 2 + data[i + 2] + 40
  for (let y = 1; y < h; y++)
    for (let x = 1; x < w; x++) {
      const i = (y * w + x) * 4, a = bright(i), b = bright(i - 4), c = bright(i - w * 4), g = ((a - b) ** 2 + (a - c) ** 2) / Math.max(a, b, c) ** 2, n = Math.floor(y / cell) * cw + Math.floor(x / cell)
      two[n] += g
      four[n] += g * g
    }
  const s2 = blurred(two, cw, ch, AROUND), s4 = blurred(four, cw, ch, AROUND)
  return s2.map((v, i) => Math.sqrt(s4[i] / (v + 1e-4)) + 1e-3)
}

/** How much brighter each colour of a photo has to be to look like what is there already. */
function evenly(pic: Pixels, out: Uint8ClampedArray, W: number, x0: number, y0: number, both: (x: number, y: number) => boolean): number[] {
  const a = [0, 0, 0], b = [0, 0, 0]
  for (let y = 0; y < pic.h; y += 5) for (let x = 0; x < pic.w; x += 5) if (both(x, y)) for (let c = 0; c < 3; c++) { a[c] += pic.data[(y * pic.w + x) * 4 + c]; b[c] += out[((y + y0) * W + x + x0) * 4 + c] }
  return a.map((v, c) => (v ? Math.max(0.5, Math.min(2, b[c] / v)) : 1))
}
/** Averages over `r` cells around. */
function blurred(src: ArrayLike<number>, w: number, h: number, r: number): Float32Array {
  const pass = (from: ArrayLike<number>, n: number, next: number, lines: number, jump: number) => {
    const to = new Float32Array(from.length)
    for (let l = 0; l < lines; l++) for (let i = 0; i < n; i++) { let s = 0; for (let d = -r; d <= r; d++) s += from[l * jump + Math.max(0, Math.min(n - 1, i + d)) * next]; to[l * jump + i * next] = s / (2 * r + 1) }
    return to
  }
  return pass(pass(src, w, 1, h, w), h, w, w, 1)
}
