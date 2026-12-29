import type { Heard, Media, MediaPatch, Speaker } from './media'
import { docKind, isVideo } from './media'
import { isSoundKey, type Noise } from './soundKinds'
import { saidIn, speakerText } from './transcript'
import type { Turn } from './voiceFind'

/*
 * Who speaks when in a recording or video, and what else is to be heard. A device finds it
 * (voiceScan.ts) and keeps it with the entry (`heard`), whose voice it is is said by hand (`speakers`).
 * What a voice sounds like stays on each device (voicePrints.ts).
 */

/** Counts up when more is found than before: everything is listened to once more. */
export const HEARD_VERSION = 1

export const hasSound = (m: Pick<Media, 'name' | 'mime'>) => isVideo(m) || docKind(m) === 'audio'
export const heardOpen = (m: Media) => hasSound(m) && (m.props.heardBy ?? 0) < HEARD_VERSION

export type Span = { from: number; to: number }
/** `n`: the places in `heard.voices` (several when they were given the same name). */
export type Voice = { n: number[]; spans: Span[]; seconds: number; /** a person; '': nobody one wants to name; missing: nobody said yet */ who?: string; color: string }

const tenth = (s: number) => Math.round(s * 10)
export function packTurns(turns: Turn[]): number[][] {
  const out: number[][] = [], ends: number[] = []
  for (const { from, to, who } of turns) {
    const a = Math.max(tenth(from), ends[who] ?? 0), long = tenth(to) - a
    if (long <= 0) continue
    ;(out[who] ??= []).push(a - (ends[who] ?? 0), long)
    ends[who] = a + long
  }
  return out.filter((v) => v?.length)
}
export function spansOf(packed: number[]): Span[] {
  const out: Span[] = []
  for (let i = 0, at = 0; i + 1 < packed.length; i += 2) {
    const from = at + packed[i]
    at = from + packed[i + 1]
    out.push({ from: from / 10, to: at / 10 })
  }
  return out
}
export const noisesOf = (m: Media): Noise[] => (m.props.heard?.noises ?? []).flatMap(([kind, from, to]) => (isSoundKey(kind) ? [{ kind, from: from / 10, to: to / 10 }] : []))

/** Clearly different from each other on light and on dark, for the colour-blind as well as it goes. Whoever comes after them is grey. */
export const VOICE_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']
const GREY = '#8b98a9'
const hash = (id: string) => [...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0

const inside = (spans: Span[], at: number) => spans.some((s) => at >= s.from - 0.05 && at <= s.to + 0.05)
const far = (spans: Span[], at: number) => Math.min(...spans.map((s) => Math.max(s.from - at, at - s.to, 0)))

/** Which of the voices an answer means: the one that speaks then, or right before or after. */
function meant(all: Span[][], at: number) {
  const here = all.findIndex((s) => inside(s, at))
  if (here >= 0) return here
  const near = all.map((s, i) => ({ i, off: far(s, at) })).sort((a, b) => a.off - b.off)[0]
  return near && near.off < 3 ? near.i : -1
}

/** Everybody who speaks, in the order they are first heard. `resolve`: who somebody is now, after duplicates were merged. */
export function voicesOf(m: Media, resolve: (id: string) => string = (id) => id): Voice[] {
  const all = (m.props.heard?.voices ?? []).map(spansOf), said = new Map<number, string>()
  for (const { at, who } of m.props.speakers ?? []) {
    const n = meant(all, at)
    if (n >= 0) said.set(n, who && resolve(who))
  }
  const voices: Voice[] = []
  all.forEach((spans, n) => {
    const who = said.get(n), known = who ? voices.find((v) => v.who === who) : undefined, seconds = spans.reduce((s, x) => s + x.to - x.from, 0)
    if (known) {
      known.n.push(n)
      known.spans = [...known.spans, ...spans].sort((a, b) => a.from - b.from)
      known.seconds += seconds
    } else voices.push({ n: [n], spans, seconds, ...(who === undefined ? {} : { who }), color: '' })
  })
  // the same person has the same colour everywhere, as long as nobody else here has it
  const taken = new Set<number>(), pick = (first: number) => {
    if (taken.size === VOICE_COLORS.length) return GREY
    let i = first % VOICE_COLORS.length
    while (taken.has(i)) i = (i + 1) % VOICE_COLORS.length
    taken.add(i)
    return VOICE_COLORS[i]
  }
  for (const v of voices) if (v.who) v.color = pick(hash(v.who))
  for (const v of voices) if (!v.who) v.color = pick(0)
  return voices
}

/** A second at which this one speaks and nobody else, in the middle of the longest time. */
export function momentOf(m: Media, n: number): number {
  const all = (m.props.heard?.voices ?? []).map(spansOf), own = all[n] ?? []
  const middles = [...own].sort((a, b) => b.to - b.from - (a.to - a.from)).map((s) => Math.round((s.from + s.to) * 5) / 10)
  return middles.find((at) => !all.some((s, i) => i !== n && inside(s, at))) ?? middles[0] ?? 0
}

/** The link that says somebody is in it because their voice is. */
const linkId = (m: Media, who: string) => `voice-${m.id}-${who}`
/** Says whose voice it is: a person, '' for nobody one wants to name, null for not known any more. */
export function sayVoice(m: Media, by: string, voice: Pick<Voice, 'n'>, who: string | null): MediaPatch {
  const all = (m.props.heard?.voices ?? []).map(spansOf)
  const kept = (m.props.speakers ?? []).filter((s) => !voice.n.includes(meant(all, s.at)))
  const speakers: Speaker[] = [...kept, ...(who === null ? [] : voice.n.map((n) => ({ at: momentOf(m, n), who })))]
  // whoever was only linked because of the voice goes with it
  const gone = m.links.filter((l) => l.id === linkId(m, l.thing) && !speakers.some((s) => s.who === l.thing))
  const links = [...gone.map((l) => ({ id: l.id, gone: true as const })), ...(who && !m.links.some((l) => l.thing === who) ? [{ id: linkId(m, who), thing: who }] : [])]
  return { by, props: { speakers }, ...(links.length ? { links } : {}) }
}

/** Who speaks between two seconds: whoever does so for longest. */
export function whoSpeaks(voices: Voice[], from: number, to: number): Voice | undefined {
  let best: Voice | undefined, most = 0
  for (const v of voices) {
    let sum = 0
    for (const s of v.spans) {
      if (s.from >= to) break
      sum += Math.max(0, Math.min(s.to, to) - Math.max(s.from, from))
    }
    if (sum > most) [best, most] = [v, sum]
  }
  return best
}

/** What a speaker nobody knows is called in a transcript. */
export const NUMBERED = /^(Sprecher|Person|Speaker) \d+$/
/** Which voice is meant by each of the speakers of a transcript: the one that mostly speaks in these lines. `which`: only of these names, else of those who only have a number. */
export function meantVoices(text: string, voices: Voice[], which = (name: string, _id?: string) => NUMBERED.test(name)): Map<string, Voice> {
  const lines = saidIn(text).flatMap((x) => (x.start !== undefined && x.name ? [{ at: x.start, name: x.name, id: x.id }] : [])), votes = new Map<string, Map<Voice, number>>()
  lines.forEach(({ at, name, id }, i) => {
    if (!which(name, id)) return
    // the time is cut to a whole second
    const v = whoSpeaks(voices, at + 0.5, Math.max(at + 1.5, Math.min(at + 15, lines[i + 1]?.at ?? at + 5)))
    if (!v) return
    const of = votes.get(name) ?? new Map<Voice, number>()
    of.set(v, (of.get(v) ?? 0) + 1)
    votes.set(name, of)
  })
  return new Map([...votes].map(([name, of]) => [name, [...of].sort((a, b) => b[1] - a[1])[0][0]]))
}
/** What has to be replaced in a transcript so that this voice is called `name` there, the last first. `was`: names and IDs it had before; `id`: whom the name links to. */
export function renamed(text: string, voices: Voice[], n: number[], was: string[], name: string, id?: string): { from: number; to: number; insert: string }[] {
  const names = meantVoices(text, voices, (x, who) => NUMBERED.test(x) || was.includes(x) || (!!who && was.includes(who)))
  return saidIn(text)
    .flatMap((x) => (x.who && names.get(x.name!)?.n.some((i) => n.includes(i)) ? [{ from: x.who[0], to: x.who[1], insert: x.old ? name : speakerText(name, id) }] : []))
    .reverse()
}

/** A message on an answering machine: called so, or one voice that sounds like a telephone. */
const MAILBOX = /voice ?mail|mailbox|anrufbeantworter|answering machine/i
const LONGEST = 5 * 60
export const isVoicemail = (m: Pick<Media, 'name' | 'mime'> & { props: { title?: string } }, heard: Heard, seconds: number) =>
  docKind(m) === 'audio' && (MAILBOX.test(`${m.name} ${m.props.title ?? ''}`) || (!!heard.narrow && heard.voices.length === 1 && seconds <= LONGEST))
