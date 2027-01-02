import { apply, bestMatrix, inverse, type Matrix, type Pair, type XY } from './sheetFit'
import { fold } from './text'

/*
 * Finds out what part of the world a picture shows, from the names written on it: the same names
 * on the real map have to lie to each other the way they do in the picture. How likely that would
 * be by chance decides whether it counts, so a timetable or a menu is never taken for a map.
 */

/** Something written in the picture, `at` in its pixels, and how high the letters are. */
export type Label = { text: string; at: XY; w: number; h: number }
/** Something with a name on the real map, in the world of sheetFit.ts. */
export type Named = { name: string; at: XY }

export type Match = { pairs: Pair[]; matrix: Matrix; /** power of ten of how often this would happen by chance */ chance: number }

const tight = (s: string) => fold(s).replace(/[^\p{L}\p{N}]/gu, '')
/** What of a name is written on maps: "Königstein im Taunus" is only "Königstein" there. */
function shortNames(name: string) {
  const plain = name.replace(/\s*[([/].*$/, '').replace(/\s+(im|in|am|an|a\.|i\.|bei|ob|vor|auf|unter|ob der|v\.)\s.*$/i, '')
  return [...new Set([name, plain].map(tight))].filter((s) => s.length > 3)
}

/** Wrong letters that may be in a word this long: small print on a photo is read badly. */
const allowed = (n: number) => (n < 5 ? 0 : n < 7 ? 1 : n < 11 ? 2 : 3)
/** How many letters are different; Infinity: too many. */
export function misread(a: string, b: string) {
  if (a === b) return 0
  const max = allowed(Math.min(a.length, b.length))
  if (Math.abs(a.length - b.length) > max) return Infinity
  let last = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let least = i
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      least = Math.min(least, row[j])
    }
    if (least > max) return Infinity
    last = row
  }
  return last[b.length] <= max ? last[b.length] : Infinity
}

/** Lines that may be names, also two below each other as one ("Nieder-" / "seelbach"). */
export function labelsFrom(lines: Label[]): Label[] {
  const words = lines.filter((l) => (l.text.match(/\p{L}/gu)?.length ?? 0) > 2 && l.text.length < 40)
  const joined = words.flatMap((a) =>
    words.flatMap((b) => {
      const down = b.at[1] - a.at[1], high = (a.h + b.h) / 2
      if (a === b || down < high * 0.4 || down > high * 1.9 || Math.abs(a.at[0] - b.at[0]) > (a.w + b.w) / 3) return []
      return [{ text: a.text.replace(/-$/, '') + (/-$/.test(a.text) ? '' : ' ') + b.text, at: [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2] as XY, w: Math.max(a.w, b.w), h: high * 2 }]
    }),
  )
  return [...words, ...joined].filter((l) => tight(l.text).length > 3)
}

/** More places of the same name say too little. */
const MOST_ALIKE = 6
/** So near (share of how far the names are spread) a name has to be to where it should be. */
const NEAR = 0.05, NEARER = 0.03
export const SURE = -4
const LEAST_NAMES = 4

const logs = [0]
const logFactorial = (n: number) => {
  for (let i = logs.length; i <= n; i++) logs[i] = logs[i - 1] + Math.log(i)
  return logs[n]
}
/** ln of the chance that at least k of n happen, each with probability p. */
function atLeast(k: number, n: number, p: number) {
  if (k <= 0) return 0
  if (p >= 1) return 0
  let sum = 0
  for (let i = k; i <= n; i++) sum += Math.exp(logFactorial(n) - logFactorial(i) - logFactorial(n - i) + i * Math.log(p) + (n - i) * Math.log1p(-p))
  return sum > 0 ? Math.log(sum) : -700
}

/** Not all in one line, like the stops of a train: how wide the cloud is compared to its length. */
function roundness(points: XY[]) {
  const n = points.length, mx = points.reduce((s, p) => s + p[0], 0) / n, my = points.reduce((s, p) => s + p[1], 0) / n
  let xx = 0, yy = 0, xy = 0
  for (const [x, y] of points) {
    xx += (x - mx) ** 2
    yy += (y - my) ** 2
    xy += (x - mx) * (y - my)
  }
  const d = Math.sqrt((xx - yy) ** 2 + 4 * xy * xy)
  return Math.sqrt(Math.max(0, xx + yy - d) / (xx + yy + d || 1))
}

type Candidate = { at: XY; to: { at: XY; id: number }[] }

/**
 * `names`: everything around where the picture may have been taken, `spread`: how big that part of
 * the world is (its area). `w`, `h`: pixels of the picture.
 */
export function matchNames(lines: Label[], names: Named[], spread: number, w: number, h: number): Match | undefined {
  const byName = new Map<string, { at: XY; id: number }[]>()
  names.forEach((f, id) => {
    for (const s of shortNames(f.name)) {
      const list = byName.get(s)
      // the same thing is in several tiles and as several kinds of thing
      if (!list) byName.set(s, [{ at: f.at, id }])
      else if (!list.some((o) => (o.at[0] - f.at[0]) ** 2 + (o.at[1] - f.at[1]) ** 2 < spread * 1e-5)) list.push({ at: f.at, id })
    }
  })
  const known = [...byName]
  const labels: Candidate[] = labelsFrom(lines).flatMap((l) => {
    const own = [...new Set([tight(l.text), ...shortNames(l.text)])]
    // only the names closest to what was read
    let least = 4, to: { at: XY; id: number }[] = []
    for (const [s, list] of known) {
      const off = Math.min(...own.map((o) => misread(o, s)))
      if (off > least || off === Infinity) continue
      if (off < least) to = []
      least = off
      to.push(...list)
    }
    return to.length && to.length <= MOST_ALIKE ? [{ at: l.at, to }] : []
  })
  if (labels.length < LEAST_NAMES) return undefined
  const size = Math.hypot(w, h), n = labels.length
  const tries: { matrix: Matrix; chance: number; pairs: Pair[] }[] = []
  let count = 0

  /** Names that are where they should be, each place and each label once. */
  const fitting = (m: Matrix, near: number): { pairs: Pair[]; ids: number } => {
    const back = inverse(m), used = new Map<number, { off: number; pair: Pair }>()
    for (const l of labels) {
      let best: { off: number; id: number; at: XY } | undefined
      for (const c of l.to) {
        const [x, y] = apply(back, c.at), off = Math.hypot(x - l.at[0], y - l.at[1])
        if (off < near && (!best || off < best.off)) best = { off, id: c.id, at: c.at }
      }
      const other = best && used.get(best.id)
      if (best && (!other || best.off < other.off)) used.set(best.id, { off: best.off, pair: { from: l.at, to: best.at } })
    }
    return { pairs: [...used.values()].map((u) => u.pair), ids: used.size }
  }
  const mean = labels.reduce((s, l) => s + l.to.length, 0) / n
  const chanceOf = (k: number, near: number, scale: number) => atLeast(k - 2, n - 2, Math.min(1, (mean * Math.PI * (near * scale) ** 2) / spread))

  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = labels[i], b = labels[j], dx = b.at[0] - a.at[0], dy = b.at[1] - a.at[1], d2 = dx * dx + dy * dy
      if (d2 < (size * 0.08) ** 2) continue
      for (const p of a.to)
        for (const q of b.to) {
          if (p.id === q.id) continue
          const u = q.at[0] - p.at[0], v = q.at[1] - p.at[1]
          const c = (u * dx + v * dy) / d2, s = (v * dx - u * dy) / d2, scale = Math.hypot(c, s)
          // much bigger than what is searched: nothing could speak against it
          if (!scale || (scale * size) ** 2 > spread * 40) continue
          count++
          const m = [c, -s, p.at[0] - c * a.at[0] + s * a.at[1], s, c, p.at[1] - s * a.at[0] - c * a.at[1], 0, 0, 1]
          const { pairs, ids } = fitting(m, size * NEAR)
          if (ids < LEAST_NAMES) continue
          tries.push({ matrix: m, pairs, chance: chanceOf(ids, size * NEAR, scale) })
        }
    }
  let best: Match | undefined
  for (const t of tries.sort((a, b) => a.chance - b.chance).slice(0, 12)) {
    let { matrix, pairs } = t
    for (let round = 0; round < 6; round++) {
      const next = bestMatrix(pairs, w, h)
      if (!next) break
      const found = fitting(next, size * (round < 3 ? NEAR : NEARER))
      if (found.ids < LEAST_NAMES) break
      ;({ pairs } = found)
      matrix = next
    }
    const middle = apply(matrix, [w / 2, h / 2]), beside = apply(matrix, [w / 2 + 1, h / 2])
    const chance = (chanceOf(pairs.length, size * NEARER, Math.hypot(beside[0] - middle[0], beside[1] - middle[1])) + Math.log(count)) / Math.LN10
    if (pairs.length < LEAST_NAMES || roundness(pairs.map((p) => p.from)) < 0.12 || roundness(pairs.map((p) => p.to)) < 0.12) continue
    if (!best || chance < best.chance) best = { pairs, matrix, chance }
  }
  return best && best.chance < SURE ? best : undefined
}
