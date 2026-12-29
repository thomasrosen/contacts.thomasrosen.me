import type * as Y from 'yjs'
import { create } from 'zustand'
import { tr } from '../i18n'
import { transcribe } from './ai'
import { transcriptsOf } from './documents'
import { docKind, isVideo, type Media } from './media'
import { mediaOf, patchMedia } from './mediaStore'
import { mediaFile, videoSource } from './mediaPictures'
import { addText, setMediaText } from './mediaText'
import { uid } from './ops'
import { TIMED, timedParts } from './spoken'
import { transcriptText } from './transcript'
import { voiceName, voicesIn } from './voiceNames'
import { hasSound, heardOpen, noisesOf, spansOf, whoSpeaks } from './voices'

/*
 * Transcripts the app writes itself. Somebody asks for one, or, if a model on a computer of their own
 * does it (`listener` in ai.ts), every recording gets one by itself, once: whoever deletes it does
 * not get it back. The cloud is never asked without somebody wanting it.
 */

/** Which recording is being written down, and how far (0 to 1). */
export const useWriting = create<{ id: string; part: number }>(() => ({ id: '', part: 0 }))

const SAID_VERSION = 1
/** all of the sound is in memory at once */
const LONGEST = 2 * 3600
const lengthOf = (m: Media) => m.props.seconds ?? m.props.video?.seconds ?? 0
/** Whether it should get a transcript by itself: somebody speaks, and that is what it is about. */
export function saidOpen(m: Media): boolean {
  if (!hasSound(m) || heardOpen(m) || m.props.saidBy || m.deletedAt || m.purged) return false
  const long = lengthOf(m), spoken = (m.props.heard?.voices ?? []).flatMap(spansOf).reduce((n, s) => n + s.to - s.from, 0)
  const music = noisesOf(m).reduce((n, s) => n + (s.kind === 'music' ? s.to - s.from : 0), 0)
  if (!long || long > LONGEST || music > long / 2) return false
  // in most videos somebody only says a word now and then
  return (docKind(m) === 'audio' ? spoken >= 3 : spoken >= 20 && spoken > long / 3) && !transcriptsOf(m.id).length
}

const making = new Map<string, Promise<string | undefined>>()
/** Writes down what is said, as a document that belongs to it. `home`: by itself, so only on a computer of their own, and nothing if nothing is said. Gives its id. */
export function makeTranscript(doc: Y.Doc, by: string, m: Media, opts: { speakers?: boolean; home?: boolean } = {}): Promise<string | undefined> {
  let p = making.get(m.id)
  if (!p) {
    p = write(doc, by, m, opts).finally(() => {
      making.delete(m.id)
      if (useWriting.getState().id === m.id) useWriting.setState({ id: '', part: 0 })
    })
    making.set(m.id, p)
  }
  return p
}
async function write(doc: Y.Doc, by: string, m: Media, { speakers, home }: { speakers?: boolean; home?: boolean }) {
  useWriting.setState({ id: m.id, part: 0 })
  const { by: model, parts, words = [] } = await transcribe(isVideo(m) ? await videoSource(m) : await mediaFile(m), { speakers, home, onProgress: (part) => useWriting.setState({ id: m.id, part }) })
  const now = mediaOf(m.id) ?? m
  // meanwhile somebody deleted it, or another device was faster
  if (home && (now.deletedAt || now.props.saidBy || transcriptsOf(m.id).length)) return undefined
  const said = () => patchMedia(m.id, { by, props: { saidBy: SAID_VERSION } })
  if (home && !parts.length) return void said()
  // who speaks is known from the sound already
  const voices = voicesIn(doc, now), of = (p: { start: number; end: number }) => (voices.length > 1 ? whoSpeaks(voices, p.start, p.end) : undefined)
  const text = transcriptText(
    parts.map((p) => {
      const v = of(p)
      return { text: p.text, start: p.start, ...(v ? { speaker: voiceName(doc, v), id: v.who || undefined } : p.speaker ? { speaker: tr('audio.speaker', { speaker: p.speaker }).trim() } : {}) }
    }),
  )
  const id = await addTranscript(by, now, text, model)
  if (words.length) await setMediaText(id, { by: TIMED, parts: timedParts(words) })
  said()
  return id
}
/** A transcript of it, as a document that knows what it belongs to. `model`: which one wrote it. */
export const addTranscript = (by: string, m: Media, text: string, model?: string) =>
  addText({ name: 'Transkript.md', text, by, props: { transcriptOf: m.id, ...(m.props.madeBy ? { madeBy: m.props.madeBy } : {}), ...(model ? { madeWith: model } : {}), ...(m.props.dates ? { dates: m.props.dates } : {}) }, links: m.links.map((l) => ({ id: uid(), thing: l.thing })) })
