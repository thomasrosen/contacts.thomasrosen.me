import vectors from '@/assets/look-words.bin?url'
import type { Media } from './media'
import { libraryTouched } from './mediaStore'
import vocabulary from './photoWords.json' with { type: 'json' }
import { unpackVector } from './photoVector'
import { fold } from './text'

/*
 * Finds photos by what they are like: each keeps a vector (`seen.vector`, photoLookRun.ts), and for some
 * hundred words, German and English, it is known where they lie next to it (scripts/photo-words.py).
 * Only for the search: nothing found this way is written on the photo. Measured on 2200 photos of COCO:
 * of what is found 83 of 100 are right, and 57 of 100 bigger things are found.
 */

const WIDTH = 384
/** So many standard deviations closer to a word than ordinary photos are. */
const CLOSER = 2.8

const parts = (s: string) => [fold(s), ...fold(s).split(/[\s-]+/)].filter(Boolean)
/** Which of the words each one typed stands for. */
const known = new Map<string, number[]>()
for (const [i, words] of (vocabulary as string[][]).entries()) for (const w of new Set(words.flatMap(parts))) known.set(w, [...(known.get(w) ?? []), i])
/** "Hunde", "dogs": an ending does not matter. */
const wordsOf = (typed: string) => known.get(typed) ?? (typed.length > 3 ? (known.get(typed.slice(0, -1)) ?? known.get(typed.slice(0, -2))) : undefined)

type Table = { numbers: Float32Array; near: Int8Array }
let table: Table | undefined, loading: Promise<void> | undefined
const load = () =>
  (loading ??= fetch(vectors)
    .then(async (r) => {
      if (!r.ok) throw new Error(`words: ${r.status}`)
      const data = await r.arrayBuffer(), n = vocabulary.length
      table = { numbers: new Float32Array(data, 0, n * 3), near: new Int8Array(data, n * 12) }
      libraryTouched()
    })
    .catch(() => {
      // tried again with the next search
      loading = undefined
    }))

const unpacked = new WeakMap<Media['props'], Float32Array>()
function vectorOf(props: Media['props']): Float32Array | undefined {
  const text = props.seen?.vector
  if (!text) return undefined
  let v = unpacked.get(props)
  if (!v) {
    v = unpackVector(text)
    unpacked.set(props, v)
  }
  return v
}

/** Whether something typed (folded) is on a photo, as far as can be told. The table is loaded when it is needed first: then the search is done again. */
export function isLike(m: Media, typed: string): boolean {
  const words = typed.length > 2 ? wordsOf(typed) : undefined, v = words && vectorOf(m.props)
  if (!v) return false
  if (!table) {
    void load()
    return false
  }
  const { numbers, near } = table
  return words!.some((w) => {
    let sum = 0
    for (let i = 0; i < WIDTH; i++) sum += v[i] * near[w * WIDTH + i]
    return (sum * numbers[w * 3 + 2] - numbers[w * 3]) / numbers[w * 3 + 1] > CLOSER
  })
}
