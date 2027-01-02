import type { Pixels } from './sheetAlign'
import { drawPaper, paperPixels } from './paperDraw'
import type { Paper } from './paperFit'
import { apply, boxOf, flatWay, inverse, type Matrix, type XY } from './sheetFit'

/* Where the map ends in a photo of it: what else is on the board, its posts and the landscape behind it are not laid on the big map. */

/** So much brighter or darker (of 255) on the other side of a line, over a short piece of it: an edge. On a map full of lines it has to be more than nearly all there is anyway. */
const STEP = 9, RARE = 0.8
/** Length of these pieces, and how many of its pixels are looked at. */
const PIECE = 12, EACH = 2
/** The photo was not taken quite straight, and the map may be drawn by hand: a side may lean this much. */
const LEAN = 0.08
/** So much of a side has to be an edge, and of all four together. */
const SIDE = 0.68, SIDES = 0.84
/** What is on the other side has to look this different (0 to 1): a fold or a grid goes through the same map. */
const OTHER = 0.3
/** A name may be written over the edge: so much of how far they are spread. */
const OVER = 0.05
/** A map is not smaller than this on a photo of it. */
const SMALL = 0.12
/** Sides to choose from, in each direction. */
const MOST = 26

/** A line in the straightened photo: where it is at 0 and how much it leans; `sum`: edges in the pieces before, `seen`: how many of these are on the photo. */
type Side = { d: number; lean: number; sum?: Uint16Array; seen?: Uint16Array }

/**
 * The part of a photo that is the map, as corners in its pixels: the smallest frame around the names,
 * so no board with pictures and text, no post and no landscape behind it. Sides that are not on the
 * photo end with it.
 */
export function mapArea(p: Pixels, matrix: Matrix, names: XY[]): XY[] {
  // straightened, with the picture's own up: there the frame is a rectangle
  const mid: XY = names.reduce(([x, y], n) => [x + n[0] / names.length, y + n[1] / names.length], [0, 0])
  const o = apply(matrix, mid), side = apply(matrix, [mid[0] + p.w / 100, mid[1]])
  const turn = Math.atan2(side[1] - o[1], side[0] - o[0]), scale = Math.hypot(side[0] - o[0], side[1] - o[1]) / (p.w / 100)
  const cos = Math.cos(turn) * scale, sin = Math.sin(turn) * scale
  const world = ([x, y]: XY): XY => [o[0] + x * cos - y * sin, o[1] + x * sin + y * cos]
  const flat = ([x, y]: XY): XY => {
    const dx = x - o[0], dy = y - o[1]
    return [(dx * cos + dy * sin) / scale ** 2, (dy * cos - dx * sin) / scale ** 2]
  }
  const back = inverse(matrix), own = boxOf(names.map((n) => flat(apply(matrix, n))), -OVER)
  const whole = boxOf(([[0, 0], [p.w, 0], [p.w, p.h], [0, p.h]] as XY[]).map((c) => flat(apply(matrix, c))), 0)
  // a photo taken from the side gets very long there: not needed
  const [X0, Y0, X1, Y1] = whole.map((v, i) => Math.round(Math.max(-p.w * 1.5, Math.min(p.w * 1.5, v)) + (i < 2 ? -1 : 1)))
  const W = X1 - X0, H = Y1 - Y0, rgb = new Uint8Array(W * H * 3), on = new Uint8Array(W * H)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const [u, v] = apply(back, world([x + X0, y + Y0])), i = Math.round(u), j = Math.round(v)
      if (i < 0 || j < 0 || i >= p.w || j >= p.h) continue
      const at = y * W + x, from = (j * p.w + i) * 4
      on[at] = 1
      for (let c = 0; c < 3; c++) rgb[at * 3 + c] = p.data[from + c]
    }
  const names4 = [own[0] - X0, own[1] - Y0, own[2] - X0, own[3] - Y0]

  /** All lines of one direction that may be a side, first those before the names, then those behind. `upright`: x at a y. */
  const lines = (upright: boolean): [Side[], Side[]] => {
    const across = upright ? W : H, along = upright ? H : W, step = upright ? 1 : W, next = upright ? W : 1
    const [n0, n1, t0, t1] = upright ? [names4[0], names4[2], names4[1], names4[3]] : [names4[1], names4[3], names4[0], names4[2]]
    const pieces = Math.floor(along / PIECE), first = Math.floor(t0 / PIECE), last = Math.min(pieces, Math.max(first + 1, Math.ceil(t1 / PIECE)))
    const mid = along / 2, leans = Math.ceil((LEAN * along) / 3)
    const strong = (d: number, lean: number, piece: number) => {
      let r = 0, g = 0, b = 0, n = 0
      for (let i = 0; i < PIECE; i += EACH) {
        const t = piece * PIECE + i, x = Math.round(d + lean * t)
        if (x < 2 || x >= across - 2) continue
        const q = x * step + t * next, u = q - 2 * step, v = q + 2 * step
        if (!on[u] || !on[v]) continue
        n++
        r += rgb[v * 3] - rgb[u * 3]
        g += rgb[v * 3 + 1] - rgb[u * 3 + 1]
        b += rgb[v * 3 + 2] - rgb[u * 3 + 2]
      }
      return n > 2 ? Math.max(Math.abs(r), Math.abs(g), Math.abs(b)) / n : -1
    }
    const usual: number[] = []
    for (let x = Math.ceil(n0); x < n1; x += 3) for (let s = first; s < last; s++) usual.push(strong(x, 0, s))
    const least = Math.max(STEP, usual.sort((a, b) => a - b)[Math.floor(usual.length * RARE)] ?? 0)
    const best: ({ worth: number } & Side)[] = []
    for (let at = 3; at < across - 3; at++) {
      let top: ({ worth: number } & Side) | undefined
      for (let l = -leans; l <= leans; l++) {
        const lean = (l / leans) * LEAN, d = at - lean * mid, a = d + lean * t0, b = d + lean * t1
        if (Math.max(a, b) > n0 && Math.min(a, b) < n1) continue
        const sum = new Uint16Array(pieces + 1), seen = new Uint16Array(pieces + 1)
        for (let s = 0; s < pieces; s++) {
          const v = strong(d, lean, s)
          sum[s + 1] = sum[s] + (v > least ? 1 : 0)
          seen[s + 1] = seen[s] + (v < 0 ? 0 : 1)
        }
        // along the names it has to be there; how far it goes on says how good it is
        if (seen[last] - seen[first] < (last - first) / 2 || sum[last] - sum[first] < (seen[last] - seen[first]) * SIDE) continue
        let from = first, to = last
        for (let s = first; s > 0 && first - s < pieces; s--) if (sum[last] - sum[s - 1] >= (last - s + 1) * SIDES) from = s - 1
        for (let s = last; s < pieces; s++) if (sum[s + 1] - sum[from] >= (s + 1 - from) * SIDES) to = s + 1
        const worth = sum[to] - sum[from]
        if (!top || worth > top.worth) top = { worth, d, lean, sum, seen }
      }
      if (top) best.push({ ...top })
    }
    // of lines beside each other only the best
    const kept = best.filter((x) => !best.some((y) => Math.abs(y.d + y.lean * mid - x.d - x.lean * mid) <= 3 && (y.worth > x.worth || (y.worth === x.worth && y.d < x.d))))
    const before = kept.filter((x) => x.d + x.lean * t0 <= n0), behind = kept.filter((x) => x.d + x.lean * t0 >= n1)
    const some = (all: typeof kept): Side[] => all.sort((a, b) => b.worth - a.worth).slice(0, MOST)
    return [[...some(before), { d: 1, lean: 0 }], [...some(behind), { d: across - 1, lean: 0 }]]
  }
  const [lefts, rights] = lines(true), [tops, bottoms] = lines(false)

  const cross = (up: Side, flat: Side): XY => {
    const y = (flat.d + flat.lean * up.d) / (1 - flat.lean * up.lean)
    return [up.d + up.lean * y, y]
  }
  const share = (s: Side, a: number, b: number) => {
    if (!s.sum || !s.seen) return SIDES
    const most = s.sum.length - 1, from = Math.max(0, Math.min(most - 1, Math.round(a / PIECE))), to = Math.max(from + 1, Math.min(most, Math.round(b / PIECE)))
    return (s.sum[to] - s.sum[from]) / Math.max(1, s.seen[to] - s.seen[from])
  }
  const rects: { size: number; sides: Side[]; corners: XY[] }[] = []
  for (const l of lefts)
    for (const t of tops) {
      const a = cross(l, t)
      for (const r of rights) {
        const b = cross(r, t), top = share(t, a[0], b[0])
        if (top < SIDE) continue
        for (const u of bottoms) {
          const c = cross(r, u), d = cross(l, u), all = [share(l, a[1], d[1]), top, share(r, b[1], c[1]), share(u, d[0], c[0])]
          if (Math.min(b[0] - a[0], c[0] - d[0], d[1] - a[1], c[1] - b[1]) < Math.max(p.w, p.h) * SMALL) continue
          if (Math.min(...all) < SIDE || all.reduce((s, v) => s + v, 0) / 4 < SIDES) continue
          rects.push({ size: (c[0] - a[0] + b[0] - d[0]) * (c[1] - a[1] + d[1] - b[1]), sides: [l, t, r, u], corners: [a, b, c, d] })
        }
      }
    }
  rects.sort((x, y) => x.size - y.size)

  /** How different it looks on both sides of a line from a to b; `out`: the direction outwards. */
  const other = (a: XY, b: XY, out: XY) => {
    const deep = Math.max(6, Math.min(W, H) * 0.03), count = [new Map<number, number>(), new Map<number, number>()], n = [0, 0]
    for (let i = 0; i < 160; i++)
      for (let j = 0; j < 8; j++)
        for (const s of [0, 1]) {
          const t = (i + 0.5) / 160, far = (3 + (j / 8) * deep) * (s ? 1 : -1)
          const x = Math.round(a[0] + (b[0] - a[0]) * t + out[0] * far), y = Math.round(a[1] + (b[1] - a[1]) * t + out[1] * far), at = y * W + x
          if (x < 0 || y < 0 || x >= W || y >= H || !on[at]) continue
          const key = (rgb[at * 3] >> 5) * 64 + (rgb[at * 3 + 1] >> 5) * 8 + (rgb[at * 3 + 2] >> 5)
          count[s].set(key, (count[s].get(key) ?? 0) + 1)
          n[s]++
        }
    if (n[1] < 100 || n[0] < 100) return 1
    let same = 0
    for (const [key, v] of count[0]) same += Math.min(v / n[0], (count[1].get(key) ?? 0) / n[1])
    return 1 - same
  }
  const outwards: XY[] = [[-1, 0], [0, -1], [1, 0], [0, 1]]
  const known = new Map<string, number>()
  const good = rects.find(({ sides, corners: [a, b, c, d] }) =>
    ([[a, d], [a, b], [b, c], [d, c]] as [XY, XY][]).every(([from, to], i) => {
      if (!sides[i].sum) return true
      const key = [i, ...from, ...to].map(Math.round).join()
      if (!known.has(key)) known.set(key, other(from, to, outwards[i]))
      return known.get(key)! > OTHER
    }),
  )
  const corners = good?.corners ?? [[0, 0], [W, 0], [W, H], [0, H]]
  const into = (v: number, max: number) => Math.min(max, Math.max(0, v))
  return corners.map(([x, y]) => {
    const [u, v] = apply(back, world([x + X0, y + Y0]))
    return [into(u, p.w), into(v, p.h)]
  })
}

/** Spots that are on the map for sure (share of the picture), before anything is known about it: whoever takes a picture of a map has it in the middle. */
export const MIDDLE: XY[] = [[0.35, 0.35], [0.65, 0.35], [0.65, 0.65], [0.35, 0.65]]
/** So many pixels are enough to see its edge. */
const LOOK = 700_000
/** The same on a board or a sheet whose place in the photo is known: there it is looked for in the straightened picture, where its sides really are straight. In percent of the photo. */
export function mapOnBoard(p: Pixels, board: Paper): XY[] | undefined {
  const size = paperPixels(board, p.w, p.h, LOOK), flat = size && drawPaper(p, board, size.w, size.h)
  if (!flat) return undefined
  const way = flatWay(p.w / p.h, board), { w, h } = flat, middle = MIDDLE.map(([x, y]) => way.on([x * 100, y * 100]))
  const on = middle.every((q) => q.every((v) => v > 2 && v < 98)) ? middle.map(([x, y]): XY => [(x / 100) * w, (y / 100) * h]) : MIDDLE.map(([x, y]): XY => [x * w, y * h])
  return mapArea(flat, [1, 0, 0, 0, 1, 0, 0, 0, 1], on).map(([x, y]) => way.off([(x / w) * 100, (y / h) * 100]))
}
