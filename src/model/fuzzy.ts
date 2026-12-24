import { displayName, propsOf, propValue } from './ops'
import type { YThing } from './schema'
import { fold } from './text'

/*
 * Finding somebody by a name typed in a hurry: upper and lower case, accents, swapped, missing and
 * wrong letters don't matter ("thoam" finds Thomas). Exact finds always come first.
 */

const NAMES = ['givenName', 'familyName', 'additionalName', 'nickname', 'name']

/** How many letters of `q` have to change until `word` begins with it (swapped neighbours count as one). */
export function typos(q: string, word: string, max: number): number {
  if (word.length < q.length - max) return max + 1
  let before: number[] = [], last = Array.from({ length: word.length + 1 }, (_, j) => j)
  for (let i = 1; i <= q.length; i++) {
    const row = [i]
    for (let j = 1; j <= word.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (q[i - 1] === word[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && q[i - 1] === word[j - 2] && q[i - 2] === word[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1)
    }
    if (Math.min(...row) > max) return max + 1
    before = last
    last = row
  }
  return Math.min(...last)
}
/** Short words are too much alike to guess. */
const allowed = (q: string) => (q.length < 4 ? 0 : q.length < 8 ? 1 : 2)

const wordsOf = (s: string) => s.split(/[\s\-/(),.'’]+/).filter(Boolean)

/** How well names fit what was typed: 0 is best, null doesn't fit at all. */
export function nameRank(names: string[], query: string): number | null {
  const q = fold(query.trim())
  if (!q) return 0
  const all = names.map(fold)
  if (all[0]?.startsWith(q)) return 0
  if (all.some((n) => n.startsWith(q))) return 1
  const words = [...new Set(all.flatMap(wordsOf))]
  let rank = 1
  for (const w of wordsOf(q)) {
    if (words.some((x) => x.startsWith(w))) continue
    if (all.some((n) => n.includes(w))) {
      rank = Math.max(rank, 2)
      continue
    }
    const max = allowed(w)
    const off = max ? Math.min(...words.map((x) => typos(w, x, max)), max + 1) : 1
    if (off > max) return null
    rank = Math.max(rank, 2 + off)
  }
  return rank
}

/** Names somebody or something is found by. */
export const namesOf = (t: YThing) => [displayName(t), ...propsOf(t).flatMap(([, p]) => (NAMES.includes(p.get('key') as string) ? [propValue(p)] : []))]
export const thingRank = (t: YThing, query: string) => nameRank(namesOf(t), query)
