import type { TextPart } from './media'
import { wayThrough } from './paperBend'
import { onPaper, type Paper } from './paperFit'
import { apply, bestMatrix, inverse, type Matrix, type Pair, type XY } from './sheetFit'
import { misread } from './sheetMatch'
import { fold } from './text'

/*
 * Finds out whether two photos show parts of the same sheet of paper, only from what was read in them: where
 * they overlap, the same words have to lie to each other in the same way, and hardly any others between
 * them. So two pages with the same head, or two receipts of the same shop, are never taken for one. No picture is needed for
 * that, so all photos of an afternoon are compared in no time; exactly where they meet says paperJoin.ts.
 *
 * Every photo has a flat map of its own: its sheet is 1 wide and as high as it is then.
 */

/** A photo as far as this needs it. `ratio`: of the photo, its width by its height. */
export type Page = { lines: Pick<TextPart, 'text' | 'at' | 'tilt'>[]; ratio: number; paper?: Paper }
/** What of a photo counts when no sheet was found in it: all of it. */
export const wholePhoto = (ratio: number): Paper => ({ corners: [[0, 0], [100, 0], [100, 100], [0, 100]], ratio })

/** A word: where its middle is, how long and high it is, and which way it runs. */
type Word = { key: string; at: XY; long: number; high: number; way: XY }
const tight = (s: string) => fold(s).replace(/[^\p{L}\p{N}]/gu, '')
/** Shorter ones are everywhere. */
const LEAST = 3
/** A line of text in the flat map: where it begins and ends, how high it is, and whether it is known which way it runs: a short one that is nearly level was taken for level. */
export type Line = { text: string; from: XY; to: XY; high: number; sure: boolean }
export function linesOn({ lines, ratio, paper = wholePhoto(ratio) }: Page): Line[] {
  const flat = onPaper(paper)
  if (!flat) return []
  const own = (p: XY): XY => {
    const [u, v] = flat(p)
    return [u, v / paper.ratio]
  }
  return lines.flatMap(({ text, at, tilt }) => {
    if (!at) return []
    const [x, y, w, h] = at, [degrees, long, high] = tilt ?? [0, w, h], a = (degrees * Math.PI) / 180, mid: XY = [x + w / 2, y + h / 2]
    const along: XY = [(Math.cos(a) * long) / 2, ((Math.sin(a) * long) / 2) * ratio], from = own([mid[0] - along[0], mid[1] - along[1]]), to = own([mid[0] + along[0], mid[1] + along[1]])
    const foot = own([mid[0] - (Math.sin(a) * high) / 2 / ratio, mid[1] + (Math.cos(a) * high) / 2]), m = own(mid), tall = 2 * Math.hypot(foot[0] - m[0], foot[1] - m[1])
    return [Math.hypot(to[0] - from[0], to[1] - from[1]), tall].every((v) => Number.isFinite(v) && v > 0) ? [{ text, from, to, high: tall, sure: !!tilt || (long * ratio) / high > 10 }] : []
  })
}
/** The words on a sheet. Of a line only its ends are known, so where a word is in it follows from its letters. */
export function wordsOn(page: Page): Word[] {
  const ratio = page.paper?.ratio ?? page.ratio
  return linesOn(page).flatMap(({ text, from, to, high }) => {
    const dx = to[0] - from[0], dy = to[1] - from[1], all = Math.hypot(dx, dy)
    return [...text.matchAll(/\S+/gu)].flatMap((part): Word[] => {
      const key = tight(part[0]), t = (part.index + part[0].length / 2) / text.length, p: XY = [from[0] + dx * t, from[1] + dy * t]
      if (key.length < LEAST || p[0] < -0.02 || p[0] > 1.02 || p[1] < -0.02 || p[1] * ratio > 1.02) return []
      return [{ key, at: p, long: (all * part[0].length) / text.length, high, way: [dx / all, dy / all] }]
    })
  })
}

/** How two photos overlap. */
export type Overlap = {
  /** from the flat map of the first to that of the second, about */
  matrix: Matrix
  /** where the middle of each word both have there is */
  pairs: Pair[]
  /** how many different ones there are */
  same: number
  /** how many of the words of the one that shows less of them in common there are, and of the other one (0 to 1) */
  least: number
  most: number
}

/** A word may be off by this much, in heights of a line: along it, where its letters were only counted, and across. */
const ALONG = 1.8, ACROSS = 0.75
/** Found more than so often, a word says nothing about where it is. */
const COMMON = 12
/** So many pairs of words are tried to begin with. */
const TRIES = 70
/** One photo may be taken from so much closer. */
const CLOSER = 7

const middle = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1]

/** How alike two words are, 0 to 1: letters that are the same, one after the other. */
function similar(a: string, b: string): number {
  if (a === b) return 1
  let last = new Array<number>(b.length + 1).fill(0)
  for (const c of a) {
    const row = [0]
    for (let j = 1; j <= b.length; j++) row[j] = c === b[j - 1] ? last[j - 1] + 1 : Math.max(last[j], row[j - 1])
    last = row
  }
  return last[b.length] / Math.max(a.length, b.length)
}

export function overlapOf(a: Page, b: Page, [wa, wb]: [Word[], Word[]] = [wordsOn(a), wordsOn(b)]): Overlap | undefined {
  if (wa.length < 3 || wb.length < 3) return undefined
  // ---- which words could be the same
  const exact = new Map<string, number[]>()
  wb.forEach((w, j) => (exact.get(w.key) ?? exact.set(w.key, []).get(w.key)!).push(j))
  const keys = [...exact.keys()], like = new Map<string, number[]>()
  const partners = (key: string) => {
    let found = like.get(key)
    // a word read wrong by a letter, unless the right one is there as well
    if (!found) like.set(key, (found = exact.get(key) ?? keys.filter((k) => misread(key, k) < Infinity).flatMap((k) => exact.get(k)!)))
    return found
  }
  const to = wa.map((w) => partners(w.key)), often = new Map<string, number>()
  for (const w of wa) often.set(w.key, (often.get(w.key) ?? 0) + 1)
  const starts = wa.flatMap((w, i) => (to[i].length && to[i].length * often.get(w.key)! <= COMMON ? to[i].map((j) => ({ i, j, much: to[i].length * often.get(w.key)! - w.key.length / 20 })) : [])).sort((x, y) => x.much - y.much).slice(0, TRIES)

  /** The words that lie where they should, each one once. */
  const fitting = (m: Matrix | ((at: XY) => XY), loose = 1) => {
    const go = typeof m === 'function' ? m : (at: XY) => apply(m, at)
    const used = new Map<number, { i: number; off: number }>()
    for (const [i, w] of wa.entries()) {
      if (!to[i].length) continue
      const at = go(w.at)
      for (const j of to[i]) {
        const o = wb[j], dx = at[0] - o.at[0], dy = at[1] - o.at[1], off = Math.max(Math.abs(dx * o.way[0] + dy * o.way[1]) / (ALONG * o.high + 0.12 * o.long), Math.abs(dy * o.way[0] - dx * o.way[1]) / (ACROSS * o.high)) / loose
        if (off < 1 && off < (used.get(j)?.off ?? 1)) used.set(j, { i, off })
      }
    }
    // the same one of the first twice: the closer one
    const once = new Map<number, { j: number; off: number }>()
    for (const [j, { i, off }] of used) if (off < (once.get(i)?.off ?? 1)) once.set(i, { j, off })
    return [...once].map(([i, { j }]) => ({ i, j }))
  }
  const worth = (fit: { i: number }[]) => fit.reduce((sum, { i }) => sum + Math.min(8, wa[i].key.length), 0)

  let best: { m: Matrix; fit: { i: number; j: number }[]; worth: number } | undefined
  for (let x = 0; x < starts.length; x++)
    for (let y = x + 1; y < starts.length; y++) {
      const p = starts[x], q = starts[y]
      if (p.i === q.i || p.j === q.j) continue
      const a1 = wa[p.i], a2 = wa[q.i], b1 = wb[p.j], b2 = wb[q.j]
      const dx = a2.at[0] - a1.at[0], dy = a2.at[1] - a1.at[1], d2 = dx * dx + dy * dy, u = b2.at[0] - b1.at[0], v = b2.at[1] - b1.at[1]
      // too near each other they say nothing about the scale
      if (d2 < (4 * a1.high) ** 2) continue
      const c = (u * dx + v * dy) / d2, s = (v * dx - u * dy) / d2, scale = Math.hypot(c, s)
      if (scale < 1 / CLOSER || scale > CLOSER || Math.abs(Math.log((scale * a1.high) / b1.high)) > 0.5) continue
      // the words have to run the same way then
      if ((c * a1.way[0] - s * a1.way[1]) * b1.way[0] + (s * a1.way[0] + c * a1.way[1]) * b1.way[1] < 0.95 * scale) continue
      const m = [c, -s, b1.at[0] - c * a1.at[0] + s * a1.at[1], s, c, b1.at[1] - s * a1.at[0] - c * a1.at[1], 0, 0, 1], fit = fitting(m, 1.3), much = worth(fit)
      if (fit.length > 2 && much > (best?.worth ?? 0)) best = { m, fit, worth: much }
    }
  if (!best) return undefined
  for (let round = 0; round < 4; round++) {
    const pairs = best.fit.map(({ i, j }): Pair => ({ from: wa[i].at, to: wb[j].at })), m: Matrix | undefined = bestMatrix(pairs, 1, 1 / (a.paper?.ratio ?? a.ratio), !!(a.paper && b.paper)), fit = m && fitting(m)
    if (!m || !fit || fit.length < 3) break
    best = { m, fit, worth: worth(fit) }
  }
  // ---- and bent: a sheet in a photo may be less flat than it was thought to be, above all where it is cut off
  const m = best.m, line = middle(wb.map((w) => w.high)), bent = (fit: { i: number; j: number }[]) => wayThrough(fit.map(({ i, j }) => ({ from: wa[i].at, to: wb[j].at })), m, a.paper?.ratio ?? a.ratio, line)
  let fit = best.fit
  for (let round = 0; round < 5; round++) {
    const next = fitting(bent(fit), 1.2)
    if (next.length <= fit.length) break
    fit = next
  }
  const way = bent(fit), back = wayThrough(fit.map(({ i, j }) => ({ from: wb[j].at, to: wa[i].at })), inverse(m), b.paper?.ratio ?? b.ratio, middle(wa.map((w) => w.high)))
  // ---- what of each lies on the other one, and how much of that is the same
  const high = (p: Page) => 1 / (p.paper?.ratio ?? p.ratio), share = (words: Word[], go: (at: XY) => XY, other: Page, theirs: Word[]) => {
    let all = 0, same = 0
    for (const w of words) {
      const ends = [-1, 1].map((d) => go([w.at[0] + (w.way[0] * w.long * d) / 2, w.at[1] + (w.way[1] * w.long * d) / 2]))
      // words cut off at its edge were read as others
      if (!ends.every(([x, y]) => x > 0.03 && x < 0.97 && y > 0.03 * high(other) && y < 0.97 * high(other))) continue
      all += w.key.length
      const at = go(w.at)
      same += w.key.length * theirs.reduce((most, o) => (Math.abs((at[0] - o.at[0]) * o.way[0] + (at[1] - o.at[1]) * o.way[1]) < ALONG * o.high + o.long / 4 && Math.abs((at[1] - o.at[1]) * o.way[0] - (at[0] - o.at[0]) * o.way[1]) < ACROSS * o.high ? Math.max(most, similar(w.key, o.key)) : most), 0)
    }
    return all ? same / all : 0
  }
  const shares = [share(wa, way, b, wb), share(wb, back, a, wa)]
  return { matrix: best.m, pairs: fit.map(({ i, j }) => ({ from: wa[i].at, to: wb[j].at })), same: new Set(fit.map((f) => wa[f.i].key)).size, least: Math.min(...shares), most: Math.max(...shares) }
}

/** So many different words, and so much of what lies there, have to be the same: a few less than in most photos, as in one that is not sharp many are read wrong. What the pictures say decides (paperJoin.ts). */
const WORDS = 4, SHARE = [0.3, 0.55] as const
/** `hand`: somebody said they belong together. Then a few words are enough. */
export const belongs = (o: Overlap | undefined, hand = false): o is Overlap => !!o && (hand ? o.same >= 3 && o.most >= 0.3 : o.same >= WORDS && o.least >= SHARE[0] && o.most >= SHARE[1])
