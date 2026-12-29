import { wordsToParts, type Word } from './aiTasks'
import type { TextPart } from './media'
import { fold } from './text'

/*
 * When each word of a transcript is said, to read along while it plays. A model that knows it says so
 * once, and it stays with the transcript as what was read in it (`setMediaText`), next to the text people
 * edit. What stands in the text now is compared with it: whatever somebody corrected lies between the
 * words around it.
 */

/** who such text says it is read by */
export const TIMED = 'words-1'

/** Sentences, each with the times of its words. */
export function timedParts(words: Word[]): TextPart[] {
  let at = 0
  return wordsToParts(words.filter((w) => w.word && !/\s/.test(w.word))).map((p) => {
    const n = p.text.split(' ').length, own = words.slice(at, (at += n))
    return { text: p.text, start: cut(p.start), end: cut(p.end), words: own.map((w) => Math.round((w.start - p.start) * 100)) }
  })
}
const cut = (s: number) => Math.round(s * 100) / 100

export type Timed = { word: string; start: number }
export const timesIn = (parts: TextPart[]): Timed[] =>
  parts.flatMap((p) => (p.words && p.start !== undefined ? p.text.split(' ').slice(0, p.words.length).map((word, i) => ({ word: letters(word), start: p.start! + p.words![i] / 100 })) : []))

const letters = (word: string) => fold(word).replace(/[^\p{L}\p{N}]/gu, '')
/** so many words are compared at once; an entry has far fewer */
const MOST = 600
/** if less of it is the same, it is another text */
const SAME = 0.5

/** The second at which each of the shown words is said; empty when it can't be told. `heard`: what was said about then. */
export function wordTimes(shown: string[], heard: Timed[]): number[] {
  const own = shown.map(letters), n = own.length, m = heard.length
  if (!n || !m || n > MOST || m > MOST) return []
  // the longest line of words both have, in the same order
  const long = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) long[i][j] = own[i] && own[i] === heard[j].word ? long[i + 1][j + 1] + 1 : Math.max(long[i + 1][j], long[i][j + 1])
  const spoken = own.filter(Boolean).length
  if (!spoken || long[0][0] < spoken * SAME) return []
  const times: (number | undefined)[] = own.map(() => undefined)
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (own[i] && own[i] === heard[j].word) times[i++] = heard[j++].start
    else if (long[i + 1][j] >= long[i][j + 1]) i++
    else j++
  }
  const first = times.find((t) => t !== undefined)!
  let last = -1
  return times.map((t, i) => {
    if (t !== undefined) return times[(last = i)]!
    const next = times.findIndex((x, k) => k > i && x !== undefined)
    if (last < 0) return first
    return next < 0 ? times[last]! + (i - last) * 0.3 : times[last]! + ((times[next]! - times[last]!) * (i - last)) / (next - last)
  })
}

/** Which word is said at this second: the last one that began, a little early so that the eye is there in time. */
export const wordAt = (times: number[], now: number) => times.findLastIndex((t) => t <= now + 0.05)
