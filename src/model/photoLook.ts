import { known as translated } from '../i18n'
import type * as Y from 'yjs'
import { isPicture, takenAt, turnOf, type Media, type MediaText, type Seen } from './media'
import { library, mediaBlob, mediaOf, patchMedia } from './mediaStore'
import { hasText, setMediaText, textNow } from './mediaText'
import { getThing, isDeleted, kindOf, resolveWho } from './ops'
import { OCR_VERSION, readPicture } from './ocr'
import list from './photoWords.json' with { type: 'json' }
import { KIND } from './schema'
import { askSeeing } from './seeing'
import { fold } from './text'

/*
 * What is in a photo and what is written in it, found on the device (photoLookRun.ts, ocrRead.ts)
 * and then known to all: the search uses it, and a photo without a place is compared with others.
 */

/** Counts up with another model or other words: photos are looked at once more. */
export const LOOK_VERSION = 1

export const lookOpen = (m: Media) => (m.props.seenBy ?? 0) < LOOK_VERSION
/** Text is read once more when the picture is turned: lying on its side it can't be. */
const textBy = (m: Media) => OCR_VERSION + (turnOf(m) ? ` ${turnOf(m)}°` : '')
export const textOpen = (m: Media) => hasText(m.id) !== textBy(m)

/** Does what nobody did yet; false when it can't be done now. `things`: also what is in it (22 MB to load). */
export async function lookAtPhoto(m: Media, by: string, things: boolean): Promise<boolean> {
  try {
    const blob = await mediaBlob(m, 1600)
    if (!blob) return false
    if (textOpen(m)) await setMediaText(m.id, { by: textBy(m), parts: await readPicture(blob) })
    if (things && lookOpen(m)) {
      const { seen } = await askSeeing(blob, 'things')
      if (!seen) return false
      const now = mediaOf(m.id) ?? m, off = now.props.seen?.off
      // turned in the meantime: it is looked at the way it is now
      if (turnOf(now) !== turnOf(m)) return false
      patchMedia(m.id, { by, props: { seen: { ...seen, ...(off ? { off } : {}) }, seenBy: LOOK_VERSION } })
    }
    return true
  } catch (err) {
    console.error('look', err)
    return false
  }
}

// ---------------------------------------------------------------- finding

const INSIDE = 'Drinnen', OUTSIDE = 'Draußen', GROUP = 'Gruppenfoto', TEXT = 'Mit Text', RECEIPT = 'Beleg'
/** So many heads make a group. */
const MANY = 3
const PAPER = ['Fahrplan', 'Etikett', 'Diagramm', 'Plakat']
/** What every receipt says. */
const SUMS = /\b(summe|gesamt(betrag)?|zu zahlen|total|mwst|ust|bar|girocard|visa|kasse)\b/, PRICES = /\d+[.,]\d\d\b/g

/** What is on a photo is kept in German; this is how it is shown. */
export const seenText = (word: string) => translated(word, 'seen')

const parts = (s: string) => fold(s).split(/[\s-]+/).filter(Boolean)
/** Every word a found word is found by: itself, its synonyms, what it is a kind of. */
const ALSO = new Map<string, Set<string>>()
const tokens = ([name, more, wider]: [string, string[], string[]]) => [name, ...more, ...wider].flatMap((w) => [fold(w), ...parts(w)])
for (const w of list as [string, string[], string[]][]) ALSO.set(w[0], new Set([...tokens(w), ...shown(w)]))
for (const [name, more] of [[INSIDE, ['innen', 'Innenraum', 'indoor']], [OUTSIDE, ['außen', 'im Freien', 'outdoor']], [GROUP, ['Gruppenbild', 'Gruppe']], [TEXT, []]] as [string, string[]][]) ALSO.set(name, new Set([...tokens([name, more, []]), ...shown([name])]))
/** The same words in the language of the app. */
function shown([name, , wider = []]: [string, string[]?, string[]?]) {
  return [name, ...wider].flatMap((w) => [fold(seenText(w)), ...parts(seenText(w))])
}
const WIDER = new Map((list as [string, string[], string[]][]).map(([name, , wider]) => [name, wider]))
const KNOWN = new Set([...ALSO.values()].flatMap((s) => [...s]))

const kept = new Map<string, { props: Media['props']; text: MediaText['parts'] | undefined; words: string[]; letters: string; tight: string }>()
function known(m: Media) {
  const before = kept.get(m.id), text = textNow(m.id)?.parts
  if (before?.props === m.props && before.text === text) return before
  const { seen, faces } = m.props, letters = isPicture(m) ? fold((text ?? []).map((p) => p.text).join(' \n')) : ''
  const receipt = SUMS.test(letters) && (letters.match(PRICES)?.length ?? 0) > 2
  const words = [
    // a receipt looks like any other paper; what it says is surer
    ...(seen?.words ?? []).filter((w) => w !== RECEIPT && !(receipt && (PAPER.includes(w) || ALSO.get(w)?.has('dokument')))),
    ...(receipt || seen?.words.includes(RECEIPT) ? [RECEIPT] : []),
    ...((faces ?? []).filter((f) => !f.off).length >= MANY ? [GROUP] : []),
    ...(seen && !seen.words.includes('Screenshot') && !receipt ? [seen.inside ? INSIDE : OUTSIDE] : []),
    ...(letters.length > 3 ? [TEXT] : []),
  ].filter((w) => !seen?.off?.includes(w))
  const now = { props: m.props, text, words, letters, /** a word can be torn apart by the reading or by the end of a line */ tight: letters.replace(/[\s-]+/g, '') }
  kept.set(m.id, now)
  return now
}
/** What is in a photo, the surest first. */
export const wordsOn = (m: Media) => known(m).words
export const lettersOn = (m: Media) => known(m).letters

/** Whether a typed word (folded) is for something in the photo. A whole word means just that, others may go on; endings don't matter ("Hunde"). */
export function shows(m: Media, typed: string) {
  const { words, letters, tight } = known(m)
  if ((typed.length > 2 && letters.includes(typed)) || (typed.length > 4 && tight.includes(typed))) return true
  const whole = KNOWN.has(typed)
  return words.some((w) => {
    const all = ALSO.get(w)
    if (!all || whole) return !!all?.has(typed)
    return [...all].some((t) => t.startsWith(typed) || (t.length > 2 && typed.startsWith(t) && typed.length - t.length < 3))
  })
}
/** Whether a photo has exactly this. A wider word ("Tier") stands for all of its kind. */
export const hasWord = (m: Media, word: string) => wordsOn(m).some((w) => w === word || ALSO.get(w)?.has(fold(word)))

/** Words to narrow down to, of what is on some photo, for what was typed. */
export function wordsFor(query: string, photos: Media[]): string[] {
  const q = fold(query.trim())
  if (q.length < 2) return []
  const count = new Map<string, number>()
  for (const m of photos) {
    const on = wordsOn(m).filter((w) => [...(ALSO.get(w) ?? [])].some((t) => t.startsWith(q)))
    for (const w of new Set([...on, ...on.flatMap((x) => WIDER.get(x) ?? []).filter((x) => [x, seenText(x)].some((t) => fold(t).startsWith(q)))])) count.set(w, (count.get(w) ?? 0) + 1)
  }
  return [...count].sort((a, b) => Number(fold(seenText(b[0])).startsWith(q)) - Number(fold(seenText(a[0])).startsWith(q)) || b[1] - a[1]).map(([w]) => w)
}

/** It is not on the photo: gone, also when the photo is looked at again. */
export function dropWord(m: Media, by: string, word: string) {
  const seen: Seen = m.props.seen ?? { words: [], inside: true, print: '' }
  patchMedia(m.id, { by, props: { seen: { ...seen, off: [...(seen.off ?? []), word] } } })
}

// ---------------------------------------------------------------- where it may have been

/**
 * So much of the prints has to be the same. Tried with two pieces of the same photo in other
 * light: about half of them are above, of 1800 others the closest one in fewer than 1 of 50.
 */
const ALIKE = 0.83
/** Minutes in which one is mostly still at the same place. */
const SOON = 60

const bytesOf = new Map<string, Uint8Array>()
const unpack = (s: string) => {
  let b = bytesOf.get(s)
  if (!b) bytesOf.set(s, (b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))))
  return b
}
export function alike(a: string, b: string) {
  const x = unpack(a), y = unpack(b)
  let other = 0
  for (let i = 0; i < x.length; i++) for (let v = x[i] ^ y[i]; v; v &= v - 1) other++
  return 1 - other / (x.length * 8)
}

const placeOn = (doc: Y.Doc, m: Media) => m.links.map((l) => resolveWho(doc, l.thing)).find((id) => kindOf(getThing(doc, id)) === KIND.place && !isDeleted(getThing(doc, id)))
const minuteOf = (m: Media) => (/T\d\d:\d\d/.test(takenAt(m)) ? new Date(takenAt(m)).getTime() / 60_000 : NaN)

/** `photo` was taken at the same place, probably: minutes apart, or it looks the same. */
export type PlaceHint = { photo: Media; geo?: string; place?: string; minutes?: number }

/** Where a photo without a place was probably taken. */
export function placeHint(doc: Y.Doc, m: Media): PlaceHint | undefined {
  if (!isPicture(m) || m.props.geo || placeOn(doc, m)) return
  const at = minuteOf(m), print = m.props.seen?.print, not = m.props.notAt ?? []
  let best: PlaceHint | undefined, much = 0
  for (const o of library().live) {
    if (o.id === m.id || !isPicture(o) || not.includes(o.id)) continue
    const place = placeOn(doc, o)
    if (!o.props.geo && !place) continue
    const off = Math.abs(minuteOf(o) - at), same = print && o.props.seen?.print ? alike(print, o.props.seen.print) : 0
    // close in time says more than looks
    const now = off <= SOON ? 2 - off / SOON : same >= ALIKE ? same : 0
    if (now <= much) continue
    much = now
    best = { photo: o, geo: o.props.geo, place, ...(off <= SOON ? { minutes: Math.round(off) } : {}) }
  }
  return best
}
