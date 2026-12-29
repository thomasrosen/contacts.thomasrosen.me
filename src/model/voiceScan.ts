import type * as Y from 'yjs'
import { create } from 'zustand'
import { guarded, leftAlone } from './crashGuard'
import { canMatch } from './faceMatch'
import { listenTo } from './hearing'
import { ALGORITHM, foundLabels } from './mediaLabels'
import { docKind, isVideo, type Media } from './media'
import { inReach, library, loadMedia, mediaOf, onMediaChange, patchMedia, strong, videoSource } from './mediaStore'
import { justArrived, savesData } from './newHere'
import { describeVoices, keepVoices, loadVoicePrints, unheard } from './voicePrints'
import { heardOpen, HEARD_VERSION, isVoicemail } from './voices'

/*
 * Makes sure that sooner or later somebody listened to every recording and video, one after the other:
 * - those that are open, and those just added by whoever uses this device: right away; a phone only
 *   does short ones
 * - all others: on a computer, while nobody does anything
 * - then what the voices in them sound like, which every computer finds out for itself (voicePrints.ts),
 *   those with a name first: they are what the others are compared with
 */

const DAY = 86_400_000
/** after somebody did something */
const QUIET = 15_000
/** what could not be loaded is tried again later */
const AGAIN = 10 * 60_000
/** a phone does as long ones, a computer these */
const PHONE_SECONDS = 10 * 60, MAX_SECONDS = 5 * 3600

/** The recording that is being listened to, and how far (0 to 1). */
export const useHearing = create<{ id: string; part: number }>(() => ({ id: '', part: 0 }))

let me = '', doc: Y.Doc | null = null, active = 0, working = false
let timer: ReturnType<typeof setTimeout> | undefined
/** opened now: comes first */
const wanted = new Set<string>()
const failed = new Map<string, number>()

const secondsOf = (m: Media) => m.props.seconds ?? m.props.video?.seconds ?? 0
/** Whether this device can do it at all. */
export const canHear = (m: Media) => !m.deletedAt && !m.purged && m.size > 0 && inReach(m) && canMatch() && secondsOf(m) <= (strong() ? MAX_SECONDS : PHONE_SECONDS) && (!isVideo(m) || m.props.video?.stream !== undefined)
/** Also one the page ended at twice (crashGuard.ts). */
const resting = (key: string) => leftAlone(`hear:${key}`) || Date.now() - (failed.get(key) ?? 0) < AGAIN

const busy = new Map<string, Promise<boolean>>()
/** Listens to a recording and keeps what is heard; false when it can't be done now. */
export function listen(m: Media, by: string): Promise<boolean> {
  let p = busy.get(m.id)
  if (!p) {
    p = (async () => {
      useHearing.setState({ id: m.id, part: 0 })
      const found = await listenTo(await videoSource(m), (part) => {
        useHearing.setState({ id: m.id, part })
        return !mediaOf(m.id)?.deletedAt
      })
      if (!found) return false
      const now = mediaOf(m.id) ?? m, { heard, prints, seconds } = found
      const props = { heard, heardBy: HEARD_VERSION, ...(docKind(m) === 'audio' ? { auto: foundLabels(now, isVoicemail(now, heard, seconds) ? [{ key: 'voicemail', by: ALGORITHM }] : []) } : {}) }
      await keepVoices({ ...now, props: { ...now.props, heard } }, prints)
      patchMedia(m.id, { by, props })
      return true
    })()
      .catch((err) => (console.warn('voices', m.name, err), false))
      .finally(() => {
        busy.delete(m.id)
        if (useHearing.getState().id === m.id) useHearing.setState({ id: '', part: 0 })
      })
    busy.set(m.id, p)
  }
  return p
}

type Job = { m: Media; idle?: boolean; describe?: boolean }
function next(): Job | null {
  const { live } = library(), open = live.filter((m) => heardOpen(m) && canHear(m) && !resting(m.id))
  const now = open.find((m) => wanted.has(m.id)) ?? open.find((m) => m.createdBy === me && Date.now() - m.createdAt < DAY)
  if (now) return { m: now }
  const strange = live.filter((m) => !heardOpen(m) && unheard(m) && canHear(m) && !resting(`print:${m.id}`)), here = strange.find((m) => wanted.has(m.id))
  if (here) return { m: here, describe: true }
  // each of them comes over the net
  if (!strong() || justArrived() || savesData()) return null
  const named = strange.find((m) => m.props.speakers?.some((s) => s.who)) ?? strange[0]
  return named ? { m: named, idle: true, describe: true } : open[0] ? { m: open[0], idle: true } : null
}
function soon(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => void work(), ms)
}
async function work() {
  if (working || !me || !doc) return
  const job = next()
  if (!job) return
  if (job.idle) {
    const wait = active + QUIET - Date.now()
    if (document.hidden || !navigator.onLine) return
    if (wait > 0) return soon(wait)
  }
  working = true
  try {
    const run = async () => {
      // another window may have done it meanwhile
      const m = mediaOf(job.m.id) ?? job.m
      if (job.describe ? !unheard(m) : !heardOpen(m)) return
      if (!(await (job.describe ? describeVoices(m) : listen(m, me)))) failed.set(job.describe ? `print:${m.id}` : m.id, Date.now())
    }
    const safe = () => guarded(`hear:${job.describe ? 'print:' : ''}${job.m.id}`, run)
    // only one of several open windows
    if (navigator.locks) await navigator.locks.request('voices', safe)
    else await safe()
  } catch (err) {
    console.error('voices', err)
  } finally {
    working = false
    soon(job.idle ? 1500 : 0)
  }
}

/** It is open: whoever looks at it wants to see who speaks. Gives back how to say that it is not any more. */
export function wantHeard(id: string) {
  wanted.add(id)
  if (!working) soon(500)
  return () => void wanted.delete(id)
}

/** Starts listening, for as long as the app is open. */
export function watchVoices(book: Y.Doc, user: string) {
  me = user
  doc = book
  const seen = () => {
    active = Date.now()
  }
  const wake = () => !working && soon(3000)
  const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const
  for (const e of events) addEventListener(e, seen, { passive: true })
  addEventListener('online', wake)
  document.addEventListener('visibilitychange', wake)
  const off = onMediaChange(wake)
  void Promise.all([loadMedia(), loadVoicePrints()]).then(wake)
  return () => {
    me = ''
    clearTimeout(timer)
    off()
    for (const e of events) removeEventListener(e, seen)
    removeEventListener('online', wake)
    document.removeEventListener('visibilitychange', wake)
  }
}
