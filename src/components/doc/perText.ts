import type { Text } from '@codemirror/state'
import { fold } from '@/model/text'
import { piecesOf } from '@/model/longText'
import { saidIn } from '@/model/transcript'
import { mentionsIn } from '@/model/writtenText'

/*
 * What needs the whole text is found once for each state of it, not with every scroll: a text can
 * be many megabytes long.
 */

function once<T>(find: (text: string) => T) {
  const known = new WeakMap<Text, T>()
  return (doc: Text): T => {
    let is = known.get(doc)
    if (is === undefined) known.set(doc, (is = find(doc.toString())))
    return is
  }
}
export const mentionsOf = once(mentionsIn)
export const saidOf = once(saidIn)

/** Where the words stand in a text, in letters without accents and capitals. */
export function hits(text: string, words: string[]) {
  const out: [from: number, to: number][] = []
  // letters that become two when folded would shift all that follows: then only capitals are ignored
  let plain = fold(text)
  if (plain.length !== text.length) plain = text.toLowerCase()
  if (plain.length !== text.length) return out
  for (const w of words) for (let i = plain.indexOf(w); i >= 0; i = plain.indexOf(w, i + w.length)) out.push([i, i + w.length])
  return out.sort((a, b) => a[0] - b[0])
}
const pieces = once((text) => {
  let at = 0
  return piecesOf(text).map((piece) => {
    const from = text.indexOf(piece, at)
    at = from + piece.length
    return { from, piece, plain: '' }
  })
})
/** The first place where one of the words stands; as little of the text is looked at as possible. */
export function firstHit(doc: Text, words: string[]): [from: number, to: number] | undefined {
  if (!words.length) return undefined
  for (const p of pieces(doc)) {
    p.plain ||= fold(p.piece)
    const hit = words.some((w) => p.plain.includes(w)) && hits(p.piece, words)[0]
    if (hit) return [p.from + hit[0], p.from + hit[1]]
  }
  return undefined
}
