import { soften, type Pixels } from './sheetAlign'

/*
 * Takes folds, shadows and the colour of the light off a flat sheet of paper (paperDraw.ts), so that
 * only what is printed or written on it is left, on white. First tried in money.thomasrosen.me:
 * what is around a letter is how bright the paper is there, and only the difference to that counts.
 *
 * - The paper: everything dark that is narrow is closed from the sides. What is left is the paper
 *   with its shadows and folds, and what is printed bigger than a letter (a picture, a bar). Shadows
 *   have the colour of the paper and get darker by a little, prints don't.
 * - The ink: how much of the paper's light is missing. Strokes are made as dark as ink is, however
 *   faint the printer was; pictures stay as they are.
 * - Its colour: which part of the light is missing, over a few pixels. About the same of all is black.
 */

/** The sheet is looked at this wide for its paper: strokes are one or two pixels then. */
const WIDE = 420
/** Half the width of what is closed, in such pixels: strokes, letters as big as a headline, whole blocks. */
const STROKE = 3, LETTER = 14, BLOCK = 60
/** Shadows and folds take away up to this much of the light from one spot to the next, prints more. */
const SHADE = [0.62, 0.8] as const
/** A shadow over a big part of the sheet may be darker. */
const SHADOW = [0.32, 0.5] as const
/** Shadows have the colour of the paper: this far from it, it is a print. */
const TINT = [0.1, 0.2] as const
/** Less missing light than this is the paper itself. */
const FAINT = 0.07
/** So much of the darkness of the ink around it is ink for sure. */
const SURELY = 0.58
/** How different the missing colours have to be for ink not to be black. */
const COLOURED = [0.24, 0.42] as const
/** So much of it has to be paper; else it is a picture, and stays one. */
const PAPER = 0.35

const step = (from: number, to: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** The biggest (or smallest) number within `r` in both directions. */
function widest(src: Float32Array, w: number, h: number, r: number, sign: 1 | -1): Float32Array {
  const pass = (from: Float32Array, n: number, next: number, lines: number, jump: number) => {
    const to = new Float32Array(from.length), queue = new Int32Array(n + 1)
    for (let l = 0; l < lines; l++) {
      const at = l * jump
      let head = 0, tail = 0
      for (let i = 0; i < n + r; i++) {
        if (i < n) {
          const v = from[at + i * next] * sign
          while (tail > head && from[at + queue[tail - 1] * next] * sign <= v) tail--
          queue[tail++] = i
        }
        const o = i - r
        if (o < 0) continue
        while (queue[head] < o - r) head++
        to[at + o * next] = from[at + queue[head] * next]
      }
    }
    return to
  }
  return pass(pass(src, w, 1, h, w), h, w, w, 1)
}
/** Everything dark narrower than 2 r + 1 is gone. */
const closed = (src: Float32Array, w: number, h: number, r: number) => widest(widest(src, w, h, r, 1), w, h, r, -1)

/** Smaller by averaging, each colour on its own, 0 to 1. */
function shrink({ w, h, data }: Pixels, W: number, H: number): Float32Array[] {
  const out = [0, 1, 2].map(() => new Float32Array(W * H)), count = new Float32Array(W * H)
  const xs = Int32Array.from({ length: w }, (_, x) => Math.min(W - 1, Math.floor((x * W) / w)))
  for (let y = 0; y < h; y++) {
    const row = Math.min(H - 1, Math.floor((y * H) / h)) * W
    for (let x = 0; x < w; x++) {
      const to = row + xs[x], at = (y * w + x) * 4
      for (let c = 0; c < 3; c++) out[c][to] += data[at + c]
      count[to]++
    }
  }
  for (const c of out) for (let i = 0; i < c.length; i++) c[i] /= 255 * (count[i] || 1)
  return out
}

/** How a small map is read at a pixel of the big one. */
function reader(w: number, h: number, W: number, H: number) {
  const x0 = new Int32Array(w), fx = new Float32Array(w)
  for (let x = 0; x < w; x++) {
    const u = Math.max(0, Math.min(W - 1.001, ((x + 0.5) * W) / w - 0.5))
    x0[x] = Math.floor(u)
    fx[x] = u - x0[x]
  }
  return (map: Float32Array, y: number, row: Float32Array) => {
    const v = Math.max(0, Math.min(H - 1.001, ((y + 0.5) * H) / h - 0.5)), j = Math.floor(v), t = v - j, a = j * W, b = a + W
    for (let x = 0; x < w; x++) {
      const i = x0[x], s = fx[x]
      row[x] = (map[a + i] * (1 - s) + map[a + i + 1] * s) * (1 - t) + (map[b + i] * (1 - s) + map[b + i + 1] * s) * t
    }
  }
}

/**
 * A line that is nowhere as dark as ink is a fold, and one of a few pixels is dust; but dots and dashes
 * beside letters stay. `line`: 0 nothing, 1 maybe, 2 as dark as ink, 3 a picture.
 */
function strokesOnly(line: Uint8Array, dark: Float32Array, w: number, h: number) {
  const least = Math.max(4, (w / 260) ** 2), cell = Math.max(4, Math.round(w / 50)), cols = Math.ceil(w / cell), letters = new Uint8Array(cols * Math.ceil(h / cell))
  const todo = new Int32Array(line.length), small: Int32Array[] = []
  for (let from = 0; from < line.length; from++) {
    if (line[from] !== 1 && line[from] !== 2) continue
    let end = 0, sure = 0, picture = false
    const add = (i: number) => {
      if (line[i] === 3) picture = true
      if (!line[i] || line[i] > 2) return
      if (line[i] === 2) sure++
      line[i] += 3
      todo[end++] = i
    }
    add(from)
    for (let n = 0; n < end; n++) {
      const i = todo[n], x = i % w
      for (const r of [-w, 0, w]) {
        const j = i + r
        if (j < 0 || j >= line.length) continue
        if (x) add(j - 1)
        if (r) add(j)
        if (x < w - 1) add(j + 1)
      }
    }
    if (picture) continue
    if (sure >= least && sure >= end * 0.12) for (let n = 0; n < end; n += 3) letters[Math.floor(todo[n] / w / cell) * cols + Math.floor((todo[n] % w) / cell)] = 1
    else small.push(todo.slice(0, end))
  }
  // a dashed line goes on from one to the next
  for (let left = small.filter((all) => all.length > least / 6 && all.some((i) => line[i] === 5)), more = true; more; ) {
    const kept: Int32Array[] = [], others: Int32Array[] = []
    for (const all of left) {
      const i = all[all.length >> 1], x = Math.floor((i % w) / cell), y = Math.floor(i / w / cell)
      // on the same line, so more to the sides than above and below
      const beside = [-1, 0, 1].some((r) => [-3, -2, -1, 0, 1, 2, 3].some((c) => x + c >= 0 && x + c < cols && letters[(y + r) * cols + x + c]))
      ;(beside ? kept : others).push(all)
    }
    for (const all of kept) {
      const i = all[all.length >> 1]
      letters[Math.floor(i / w / cell) * cols + Math.floor((i % w) / cell)] = 1
      line[i] = 9
    }
    more = kept.length > 0
    left = others
  }
  for (const all of small) if (line[all[all.length >> 1]] !== 9) for (const i of all) dark[i] = 0
}

/** Less missing light than this is only the grain of a photo taken in the dark. */
function grain({ w, h, data }: Pixels, sheet: Float32Array[], W: number, H: number) {
  const some: number[] = []
  for (let n = 0; n < 20_000; n++) {
    // spread over all of it, never twice the same column after another
    const x = (n * 7919) % w, y = Math.floor((n * h) / 20_000), i = (y * w + x) * 4, at = Math.min(H - 1, Math.floor((y * H) / h)) * W + Math.min(W - 1, Math.floor((x * W) / w))
    some.push(Math.max(0, 1 - Math.min(data[i] / sheet[0][at], data[i + 1] / sheet[1][at], data[i + 2] / sheet[2][at]) / 255))
  }
  some.sort((a, b) => a - b)
  const mid = some[some.length >> 1]
  return Math.max(FAINT, Math.min(0.22, mid + 3 * (mid - some[Math.floor(some.length * 0.16)])))
}

/** White paper and what is on it; undefined when there is hardly any paper to be seen, like on the cover of a magazine. */
export function cleanPaper(p: Pixels): Pixels | undefined {
  const { w, h, data } = p, W = Math.max(3, Math.min(w, WIDE)), H = Math.max(3, Math.round((h * W) / w)), n = W * H
  const small = shrink(p, W, H), most = Math.max(W, H)
  const level = (r: number) => small.map((c) => closed(c, W, H, Math.min(r, Math.floor(most / 3))))
  const near = level(STROKE), wide = level(LETTER), far = level(BLOCK)
  // ---- the paper, and where something big is printed on it
  const paper = [0, 1, 2].map(() => new Float32Array(n)), print = new Float32Array(n)
  const bright = (m: Float32Array[], i: number) => (m[0][i] + m[1][i] + m[2][i]) / 3
  /** how far `a` is from being a darker `b` */
  const tint = (a: Float32Array[], b: Float32Array[], i: number) => {
    const shares = [0, 1, 2].map((c) => a[c][i] / Math.max(0.02, b[c][i])), top = Math.max(...shares)
    return (top - Math.min(...shares)) / Math.max(0.05, top)
  }
  for (let i = 0; i < n; i++) {
    const shadow = step(SHADOW[0], SHADOW[1], bright(wide, i) / Math.max(0.02, bright(far, i))) * (1 - step(TINT[0], TINT[1] * 1.5, tint(wide, far, i)))
    const sheet = [0, 1, 2].map((c) => wide[c][i] * shadow + far[c][i] * (1 - shadow))
    const share = bright(near, i) / Math.max(0.02, (sheet[0] + sheet[1] + sheet[2]) / 3)
    const fold = shadow * step(SHADE[0], SHADE[1], share) * (1 - step(TINT[0], TINT[1], tint(near, wide, i)))
    for (let c = 0; c < 3; c++) paper[c][i] = near[c][i] * fold + sheet[c] * (1 - fold)
    print[i] = 1 - fold
  }
  // ---- how dark the ink is around each spot
  const gone = new Float32Array(n)
  let white = 0
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) gone[i] = Math.max(gone[i], 1 - small[c][i] / Math.max(0.02, paper[c][i]))
    if (gone[i] < 0.15) white++
  }
  if (white < n * PAPER) return undefined
  // what is at the rim may still be the table
  const inks = gone.filter((v, i) => v > 0.1 && print[i] < 0.5 && i % W > W * 0.08 && i % W < W * 0.92 && i > n * 0.06 && i < n * 0.94).sort(), usual = inks.length ? inks[Math.floor(inks.length * 0.75)] : 0.5
  const ink = soften(widest(gone, W, H, 6, 1).map((v) => Math.max(v, usual * 0.6, 0.14)), W, H, 5)
  const sheet = paper.map((c) => soften(c, W, H, 1)), prints = soften(print, W, H, 1)

  // ---- pixel by pixel
  const read = reader(w, h, W, H), rows = [0, 1, 2, 3, 4].map(() => new Float32Array(w))
  const size = w * h, missing = [0, 1, 2].map(() => new Float32Array(size)), dark = new Float32Array(size), line = new Uint8Array(size)
  const faint = grain(p, sheet, W, H)
  for (let y = 0; y < h; y++) {
    sheet.forEach((c, i) => read(c, y, rows[i]))
    read(ink, y, rows[3])
    read(prints, y, rows[4])
    for (let x = 0; x < w; x++) {
      const i = y * w + x, a = 1 - data[i * 4] / 255 / rows[0][x], b = 1 - data[i * 4 + 1] / 255 / rows[1][x], c = 1 - data[i * 4 + 2] / 255 / rows[2][x]
      missing[0][i] = a > 0 ? a : 0
      missing[1][i] = b > 0 ? b : 0
      missing[2][i] = c > 0 ? c : 0
      const d = Math.max(0, a, b, c), from = Math.max(faint, rows[3][x] * 0.3), to = Math.max(from + 0.05, rows[3][x] * 0.72), k = rows[4][x]
      if (k >= 0.5) line[i] = 3
      // a picture keeps its shades
      else line[i] = d >= Math.max(rows[3][x] * SURELY, faint * 1.25) ? 2 : d > from ? 1 : 0
      const stroke = d <= from ? 0 : d >= to ? 1 : (d - from) / (to - from), shade = d <= FAINT ? 0 : Math.min(1, ((d - FAINT) / (1 - FAINT)) * 1.12)
      dark[i] = stroke * (1 - k) + shade * k
    }
  }
  strokesOnly(line, dark, w, h)
  const around = Math.max(1, Math.round(w / 500)), colour = missing.map((c) => soften(c, w, h, around)), out = new Uint8ClampedArray(size * 4)
  for (let i = 0; i < size; i++) {
    const r = colour[0][i], g = colour[1][i], b = colour[2][i], top = Math.max(r, g, b, 0.001), k = step(COLOURED[0], COLOURED[1], (top - Math.min(r, g, b)) / top), d = dark[i] * 255
    out[i * 4] = 255 - d * (1 - k + (k * r) / top)
    out[i * 4 + 1] = 255 - d * (1 - k + (k * g) / top)
    out[i * 4 + 2] = 255 - d * (1 - k + (k * b) / top)
    out[i * 4 + 3] = 255
  }
  return { w, h, data: out }
}
