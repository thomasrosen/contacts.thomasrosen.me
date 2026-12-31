import type { Ear } from './ai'
import type { TranscriptPart, Word } from './aiTasks'
import { loudness, pieces, RATE, SILENT } from './aiSound'

/*
 * Writes down what is said while somebody still speaks. The models only listen to whole pieces, so the piece
 * that is still open is asked for again and again: what comes back is only likely (`open`) and replaced
 * the next time. Where somebody pauses, the piece is done and its words stay (`said`).
 */

/** so much new sound before the open piece is asked for again */
const STEP = 2.5 * RATE
/** a piece needs some words around it to be understood */
const LEAST = 4 * RATE
const MOST = 28 * RATE
/** a silence this long ends a piece */
const PAUSE = 0.6 * RATE
const FRAME = 0.05 * RATE

export type Heard = { by: string; parts: TranscriptPart[]; words: Word[] }

/** Where the last pause is: everything before it is a piece of its own. 0: there is none yet. */
export function pauseIn(sound: Float32Array): number {
  if (sound.length < LEAST) return 0
  const loud: number[] = []
  for (let at = 0; at + FRAME <= sound.length; at += FRAME) loud.push(loudness(sound, at, at + FRAME))
  // a room is never quite silent: compared with how loud the voice is
  const quiet = Math.max(SILENT, [...loud].sort((a, b) => a - b)[Math.floor(loud.length * 0.9)] * 0.12)
  for (let end = loud.length; end > 0; end--) {
    if (loud[end - 1] > quiet) continue
    let from = end - 1
    while (from > 0 && loud[from - 1] <= quiet) from--
    const cut = Math.round(((from + end) / 2) * FRAME)
    if (cut < LEAST) return 0
    if ((end - from) * FRAME >= PAUSE) return cut
    end = from + 1
  }
  return 0
}

export class Hearing {
  private ear: Promise<Ear>
  private told: (said: string, open: string) => void
  /** what no words are known for yet, and at which sample of the recording it begins */
  private sound = new Float32Array(0)
  private at = 0
  /** how much of it was there when it was last asked for */
  private asked = 0
  private busy?: Promise<void>
  private over = false
  private language?: string
  private heard: Heard = { by: '', parts: [], words: [] }
  /** why nothing comes any more; tried once again at the end */
  private failed: unknown

  constructor(ear: Promise<Ear>, told: (said: string, open: string) => void) {
    this.ear = ear
    this.told = told
    ear.catch((err) => (this.failed = err))
  }
  private get said() {
    return this.heard.parts.map((p) => p.text.trim()).join(' ')
  }

  push(sound: Float32Array) {
    const all = new Float32Array(this.sound.length + sound.length)
    all.set(this.sound)
    all.set(sound, this.sound.length)
    this.sound = all
    this.next()
  }

  private next() {
    if (this.busy || this.over || this.failed) return
    const { sound } = this
    const long = sound.length > MOST ? (pieces(sound)[0]?.[1] ?? sound.length) : 0, cut = pauseIn(sound) || (long < sound.length ? long : 0) || (sound.length > MOST ? sound.length : 0)
    if (cut || sound.length - this.asked >= STEP) this.busy = this.listen(cut || sound.length, !!cut).catch((err) => void (this.failed = err)).finally(() => {
      this.busy = undefined
      this.next()
    })
  }

  /** Has the first `n` samples written down; `done`: they are not asked for again. */
  private async listen(n: number, done: boolean) {
    const piece = this.sound.slice(0, n), start = this.at / RATE
    // where nobody speaks, the models make something up
    const { by, language, parts, words = [] } = pieces(piece).length ? await (await this.ear)(piece, this.language) : { by: '', language: undefined, parts: [], words: [] }
    this.asked = n
    if (!done) return this.told(this.said, parts.map((p) => p.text.trim()).join(' '))
    // the first piece says which language it is; short ones are easily mistaken for another
    if (parts.length) this.language ??= language
    this.heard.by ||= by
    this.heard.parts.push(...parts.map((p) => ({ ...p, start: p.start + start, end: p.end + start })))
    this.heard.words.push(...words.map((w) => ({ ...w, start: w.start + start, end: w.end + start })))
    this.sound = this.sound.slice(n)
    this.at += n
    this.asked = 0
    this.told(this.said, '')
  }

  /** Nothing more comes: what is still open is written down. Throws if that does not work; calling it again tries again. */
  async end(): Promise<Heard> {
    this.over = true
    await this.busy
    while (this.sound.length) await this.listen(this.sound.length > MOST ? (pieces(this.sound)[0]?.[1] ?? this.sound.length) : this.sound.length, true)
    return this.heard
  }
}
