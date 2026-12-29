import { useSyncExternalStore } from 'react'
import type * as Y from 'yjs'
import { printsOf } from './hearing'
import type { Media } from './media'
import { library } from './mediaStore'
import { videoSource } from './mediaPictures'
import { resolveWho } from './ops'
import { momentOf, spansOf, voicesOf, type Span, type Voice } from './voices'

/*
 * Whose voice it probably is. Voices somebody gave a name to are what the others are compared with, so
 * it gets better with every name. All of it happens and stays on this device: what a voice sounds like is
 * never sent anywhere, and signing out deletes it.
 * Measured with half a minute of 16 readers: the twelve who read two books are known again in the other
 * one; of two strangers one in a hundred sounds as much alike.
 */

const DB = 'voiceprints'
/** Counts up with another model: older prints can't be compared with newer ones. */
const PRINT_VERSION = 1
const ALIKE = 0.53

/** `at`: a second at which this voice speaks */
type Seen = { at: number; print: Float32Array | null }
type Entry = { id: string; v: number; seen: Seen[] }

const entries = new Map<string, Entry>()
let version = 0, known: { lib: Media[]; people: Map<string, { m: string; print: Float32Array }[]> } | null = null
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
/** Re-renders when another voice can be compared. */
export const useVoicePrints = () => useSyncExternalStore(subscribe, () => version)
function changed() {
  version++
  known = null
  listeners.forEach((f) => f())
}

let dbp: Promise<IDBDatabase> | null = null
const db = () =>
  (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('prints', { keyPath: 'id' })
    req.onsuccess = () => {
      // signing out deletes it
      req.result.onversionchange = () => req.result.close()
      resolve(req.result)
    }
    req.onerror = () => reject(req.error)
  }))
let loaded: Promise<void> | null = null
/** Reads what this device knows already (once). */
export const loadVoicePrints = () =>
  (loaded ??= db()
    .then(
      (d) =>
        new Promise<void>((resolve, reject) => {
          const req = d.transaction('prints').objectStore('prints').getAll()
          req.onsuccess = () => {
            for (const e of req.result as Entry[]) if (e.v === PRINT_VERSION) entries.set(e.id, e)
            changed()
            resolve()
          }
          req.onerror = () => reject(req.error)
        }),
    )
    // no IndexedDB (private mode): works for this session
    .catch(() => {}))

/** Keeps what the voices of a recording sound like, in the order of `heard.voices`. */
export async function keepVoices(m: Media, prints: (Float32Array | null)[]) {
  const entry: Entry = { id: m.id, v: PRINT_VERSION, seen: prints.map((print, n) => ({ at: momentOf(m, n), print })) }
  entries.set(m.id, entry)
  changed()
  await db()
    .then((d) => d.transaction('prints', 'readwrite').objectStore('prints').put(entry))
    .catch(() => {})
}

const speaks = (spans: Span[], at: number) => spans.some((s) => at >= s.from - 0.05 && at <= s.to + 0.05)
const seenOf = (m: Media, v: Pick<Voice, 'spans'>) => entries.get(m.id)?.seen.filter((s) => speaks(v.spans, s.at)) ?? []
/** This device does not know what the voices of a recording sound like. */
export const unheard = (m: Media) => !!m.props.heard?.voices.length && voicesOf(m).some((v) => !seenOf(m, v).length)

/** As much of each voice is enough: three times at most eight seconds. */
const TIMES = 3, SECONDS = 8
/** Finds out what the voices of a recording sound like that another device listened to. */
export async function describeVoices(m: Media): Promise<boolean> {
  await loadVoicePrints()
  if (!unheard(m)) return true
  try {
    const all = m.props.heard!.voices.map(spansOf)
    const best = all.map((spans, n) => {
      const alone = spans.filter((s) => !all.some((o, i) => i !== n && o.some((x) => x.from < s.to && x.to > s.from)))
      return [...(alone.length ? alone : spans)].sort((a, b) => b.to - b.from - (a.to - a.from)).slice(0, TIMES).map((s) => ({ from: s.from, to: Math.min(s.to, s.from + SECONDS) }))
    })
    await keepVoices(m, await printsOf(await videoSource(m), best))
    return true
  } catch (err) {
    console.warn('voices', m.name, err)
    return false
  }
}

const likeness = (a: Float32Array, b: Float32Array) => {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i]
  return sum
}
function people(doc: Y.Doc) {
  const { live } = library()
  if (known?.lib !== live) {
    const map: NonNullable<typeof known>['people'] = new Map()
    for (const m of live) {
      if (!m.props.speakers?.length || !entries.has(m.id)) continue
      for (const v of voicesOf(m, (id) => resolveWho(doc, id))) if (v.who) for (const { print } of seenOf(m, v)) if (print) map.set(v.who, [...(map.get(v.who) ?? []), { m: m.id, print }])
    }
    known = { lib: live, people: map }
  }
  return known.people
}

/** Whom each voice of a recording sounds like that has no name yet, most alike first. Somebody who speaks in it already is nobody else in it. */
export function likelyVoices(doc: Y.Doc, m: Media, voices: Voice[]): Map<Voice, string[]> {
  const here = new Set(voices.map((v) => v.who)), out = new Map<Voice, string[]>()
  const all = voices.filter((v) => v.who === undefined).flatMap((v) => {
    const mine = seenOf(m, v).flatMap((s) => s.print ?? [])
    return mine.length ? [...people(doc)].filter(([who]) => !here.has(who)).map(([who, list]) => ({ v, who, much: Math.max(...list.flatMap((x) => mine.map((p) => likeness(p, x.print)))) })) : []
  }).filter((x) => x.much >= ALIKE).sort((a, b) => b.much - a.much)
  const first = new Map<string, Voice>()
  for (const { v, who } of all) {
    // two voices of one recording are not both the same person
    if (!first.has(who)) first.set(who, v)
    if (first.get(who) === v) out.set(v, [...(out.get(v) ?? []), who])
  }
  return out
}
