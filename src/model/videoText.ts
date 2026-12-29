import { distance, fold } from './text'
import type { Media, TextPart } from './media'
import { videoSource } from './mediaPictures'
import { readPicture, type Line } from './ocr'
import { eachSecond } from './videoWork'

/*
 * What can be read in a video: a picture every other second is looked at, those like one before are
 * not read again. Each text is kept once for as long as it is seen, with its seconds and where it was
 * at first. On the stopped picture it is read once more, exactly there (PictureText.tsx).
 */

/** Seconds from one picture to the next. */
export const EVERY = 2
/** Seen again after so many pictures without it, it is still the same: something passed in front of it. */
const GAP = 2
/** So much of a word may be read differently on the next picture. */
const OTHER = 0.25
/** a film with subtitles has a few thousand */
const MOST = 5000

export type Read = { at: number; lines: Line[] }
type Seen = { part: TextPart; last: number; word: string; /** how often it was read which way */ ways: Map<string, number> }

const sameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 3 && distance(a, b) <= Math.max(a.length, b.length) * OTHER)

/** Every text once, in the order they come up. */
export function onceEach(pictures: Read[], end: number): TextPart[] {
  let going: Seen[] = []
  const all: Seen[] = []
  pictures.forEach(({ at, lines }, n) => {
    going = going.filter((s) => n - s.last <= GAP)
    const until = Math.min(end, pictures[n + 1]?.at ?? at + EVERY)
    for (const { text, at: where } of lines) {
      const word = fold(text).replace(/\s+/g, ''), known = going.find((s) => s.last < n && sameWord(s.word, word))
      if (known) {
        known.last = n
        known.part.end = until
        known.ways.set(text, (known.ways.get(text) ?? 0) + 1)
      } else {
        const s: Seen = { part: { text, at: where, start: at, end: until }, last: n, word, ways: new Map([[text, 1]]) }
        going.push(s)
        all.push(s)
      }
    }
  })
  return all.slice(0, MOST).map(({ part, ways }) => ({ ...part, text: [...ways].reduce((a, b) => (b[1] > a[1] ? b : a))[0] }))
}

/** null: it can't be done now. */
export async function textInVideo(m: Media): Promise<TextPart[] | null> {
  if (!m.ready || m.props.video?.stream === undefined) return null
  const pictures: Read[] = [], known: Line[][] = []
  const done = await eachSecond(
    await videoSource(m),
    async (at, picture) => {
      const lines = await readPicture(picture)
      known.push(lines)
      pictures.push({ at, lines })
    },
    () => {},
    { every: EVERY, again: (at, like) => pictures.push({ at, lines: known[like] }) },
  )
  return done && onceEach(pictures, m.props.video.seconds || Infinity)
}
