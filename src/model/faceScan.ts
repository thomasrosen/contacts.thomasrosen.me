import type * as Y from 'yjs'
import { create } from 'zustand'
import { facesOpen, lookForFaces } from './faces'
import { canMatch, describeFaces, loadPrints, unseen } from './faceMatch'
import { isPicture, type Media } from './media'
import { library, loadMedia, mediaOf, onMediaChange } from './mediaStore'
import { liveThings } from './ops'
import { cutToFace, faceToCut } from './profilePhoto'
import { KIND } from './schema'
import { currentSync, getSync } from './sync'

/*
 * Makes sure that sooner or later somebody looked for faces in every photo, one after the other:
 * - photos added by whoever uses this device: right after the upload
 * - all others nobody looked at yet: on a computer, while nobody does anything
 * - all of them once more when asked for in the settings: the ones never looked at first, then
 *   those looked at by an older version, then those not looked at for the longest time. What is
 *   done is known from the photos themselves, so it goes on after the app was closed.
 * - profile pictures are cut out again when the face in them was found or marked, and whoever has
 *   none gets one from a photo they are on (profilePhoto.ts)
 * - then what the faces look like (faceMatch.ts), which every device finds out for itself: a phone
 *   only those with a name, and only a few of each person
 */

const SINCE_KEY = 'facesSince'
const DAY = 86_400_000
/** after somebody did something */
const QUIET = 15_000
/** what could not be loaded is tried again later */
const AGAIN = 10 * 60_000
/** pictures of a person to compare with, before others get their turn */
const FEW = 3

/** How far the look at all photos is; null: not running. */
export const useFaceScan = create<{ run: { done: number; total: number } | null }>(() => ({ run: null }))

const since = () => Number(localStorage.getItem(SINCE_KEY)) || 0
const failed = new Map<string, number>()
let me = ''
let doc: Y.Doc | null = null
let active = 0
let working = false
let timer: ReturnType<typeof setTimeout> | undefined

const usable = (m: Media) => m.ready && isPicture(m) && (m.preview === 'ok' || m.preview === 'self')
const resting = (m: { id: string }) => Date.now() - (failed.get(m.id) ?? 0) < AGAIN
const lookedAt = (m: Media) => m.props.facesAt ?? 0
const byNeed = (a: Media, b: Media) => Number(!!a.props.faces) - Number(!!b.props.faces) || (a.props.facesBy ?? 1) - (b.props.facesBy ?? 1) || lookedAt(a) - lookedAt(b)

/** A computer, not a phone on its battery and somebody's data plan. */
const strong = () => matchMedia('(pointer: fine)').matches && (navigator.hardwareConcurrency ?? 2) >= 4 && !(navigator as { connection?: { saveData?: boolean } }).connection?.saveData

/** Pictures with a face this device has not compared yet: with a name first, they are what the others are compared with. */
function toCompare(all: Media[]): Media | undefined {
  if (!canMatch()) return
  const phone = !strong(), have = new Map<string, number>()
  if (phone && (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return
  const names = (m: Media) => m.links.filter((l) => l.thing && l.shape?.t === 'circle').map((l) => l.thing)
  const open = all.filter((m) => {
    const left = unseen(m).length > 0
    if (!left) for (const id of names(m)) have.set(id, (have.get(id) ?? 0) + 1)
    return left && !resting(m)
  })
  return open.find((m) => names(m).some((id) => (have.get(id) ?? 0) < FEW)) ?? (phone ? undefined : open[0])
}

const inSync = () => {
  const p = currentSync()?.provider
  return !!p?.wsconnected && p.synced
}

/** Somebody whose profile picture is not cut around their face yet, or who has none but is on a photo. */
function toCut(): { who: string; idle: boolean } | undefined {
  // not before the newest is here: somebody may have chosen a picture on another device
  if (!doc || !inSync()) return
  const here = Date.now() - active < 30_000
  let later: { who: string; idle: boolean } | undefined
  for (const [who] of liveThings(doc, KIND.person)) {
    const todo = faceToCut(doc, who)
    if (!todo || resting({ id: who })) continue
    // whoever marked it does it at once; other devices only when nobody did
    if (todo.m.updatedBy === me && here && Date.now() - todo.m.updatedAt < DAY) return { who, idle: false }
    if (strong() && Date.now() - todo.m.updatedAt > 60_000) later ??= { who, idle: true }
  }
  return later
}

type Job = { pause: number; idle?: boolean } & ({ m: Media; compare?: boolean } | { cut: string })
function next(): Job | null {
  const all = library().live.filter(usable)
  // just marked by somebody who wants to see it
  const cut = toCut()
  if (cut && !cut.idle) return { cut: cut.who, pause: 0 }
  const from = since()
  if (from) {
    const left = all.filter((m) => lookedAt(m) < from && !resting(m))
    useFaceScan.setState({ run: { done: all.length - left.length, total: all.length } })
    if (left.length) return { m: left.reduce((a, b) => (byNeed(a, b) <= 0 ? a : b)), pause: 0 }
    localStorage.removeItem(SINCE_KEY)
  }
  if (useFaceScan.getState().run) useFaceScan.setState({ run: null })
  const open = all.filter((m) => facesOpen(m) && !resting(m))
  const own = open.find((m) => m.createdBy === me && Date.now() - m.createdAt < DAY)
  if (own) return { m: own, pause: 300 }
  if (cut) return { cut: cut.who, pause: 300, idle: true }
  if (open.length && strong()) return { m: open.reduce((a, b) => (byNeed(a, b) <= 0 ? a : b)), pause: 1500, idle: true }
  const m = toCompare(all)
  return m ? { m, pause: 2000, idle: true, compare: true } : null
}

function soon(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => void work(), ms)
}

async function work() {
  if (working || !me || !navigator.onLine) return
  const job = next()
  if (!job) return
  if (job.idle) {
    const wait = active + QUIET - Date.now()
    if (document.hidden) return
    if (wait > 0) return soon(wait)
  }
  working = true
  try {
    const look = async () => {
      if ('cut' in job) {
        if (!(await cutToFace(doc!, job.cut).catch(() => false))) failed.set(job.cut, Date.now())
        return
      }
      const ok = (job.compare || (await lookForFaces(job.m, me))) && (!canMatch() || (await describeFaces(mediaOf(job.m.id) ?? job.m)))
      if (!ok) failed.set(job.m.id, Date.now())
    }
    // only one of several open windows
    if (navigator.locks) await navigator.locks.request('faces', look)
    else await look()
  } finally {
    working = false
    soon(job.pause)
  }
}

/** Goes through all photos once. */
export function scanAllFaces() {
  localStorage.setItem(SINCE_KEY, String(Date.now()))
  failed.clear()
  soon(0)
}
export function stopFaceScan() {
  localStorage.removeItem(SINCE_KEY)
  useFaceScan.setState({ run: null })
}

/** Starts looking, for as long as the app is open. */
export function watchFaces(book: Y.Doc, user: string, accessKey: string) {
  me = user
  doc = book
  const seen = () => {
    active = Date.now()
  }
  const wake = () => !working && soon(2000)
  const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const
  for (const e of events) addEventListener(e, seen, { passive: true })
  addEventListener('online', wake)
  document.addEventListener('visibilitychange', wake)
  const off = onMediaChange(() => {
    if (!working) soon(2000)
  })
  const { provider } = getSync(accessKey)
  provider.on('sync', wake)
  void Promise.all([loadMedia(accessKey), loadPrints()]).then(wake)
  return () => {
    me = ''
    clearTimeout(timer)
    off()
    provider.off('sync', wake)
    for (const e of events) removeEventListener(e, seen)
    removeEventListener('online', wake)
    document.removeEventListener('visibilitychange', wake)
  }
}

