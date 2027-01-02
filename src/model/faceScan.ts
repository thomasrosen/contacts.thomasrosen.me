import type * as Y from 'yjs'
import { create } from 'zustand'
import { guarded, leftAlone, tryAgain } from './crashGuard'
import { FACES_OPEN, facesOpen, lookForFaces, lookOf, rateFaces } from './faces'
import { canMatch, comparable, describeFaces, loadPrints, namedFaces, unseen } from './faceMatch'
import { docKind, hasPicture, isDocument, isPdf, isPicture, isSvg, isVideo, type Media } from './media'
import type { Find } from './mediaFar'
import { hasAll, library, loadMedia, mediaOf, nextPortion, onMediaChange } from './mediaStore'
import { strong } from './mediaMend'
import { justArrived, savesData } from './newHere'
import { hasText, loadTexts, pullTexts } from './mediaText'
import { liveThings, resolveWho } from './ops'
import { labelFile, lookAtPhoto, lookOpen, textOpen } from './photoLook'
import { bookingOpen, placeBooking } from './bookingRead'
import { paperOpen, placePaper, wasPaper } from './paper'
import { pieceOpen, piecesOpen, placePiece } from './paperTogether'
import { placeSheet, sheetOpen } from './sheetFind'
import { nearest, nearestFirst, nearness } from './onScreen'
import { givePrints, printOpen, PRINTS } from './photoPrintRun'
import { photoTodo, updatePhoto } from './profilePhoto'
import { currentSync, getSync } from './sync'

/*
 * Makes sure that sooner or later somebody looked for faces in every photo, one after the other:
 * - photos added by whoever uses this device: right after the upload
 * - all others nobody looked at yet: on a computer, while nobody does anything
 * - all of them once more when asked for in the settings: the ones never looked at first, then
 *   those looked at by an older version, then those not looked at for the longest time. What is
 *   done is known from the photos themselves, so it goes on after the app was closed.
 * - how good the faces of named people look (faceLook.ts), to find the best profile picture
 * - profile pictures: the best one, unless somebody chose one, and cut out again when the face in
 *   them was found or marked (profilePhoto.ts)
 * - what is on each photo and written there (photoLook.ts), for its labels and the search; of all once
 *   more when asked for in the settings, files too
 * - their fingerprints, for stacks of photos that look the same (photoPrintRun.ts), many at once
 * - when a sheet of paper lies on it: where its edges are, to show only that (paper.ts)
 *   All of them once more when asked for in the settings: then better ways to do it reach older ones too
 * - when others near it show parts of the same sheet: how they belong together (paperTogether.ts)
 * - when it is a receipt: what was spent there (bookingRead.ts), also of PDFs
 * - when it looks like a map: where on the big map it belongs (sheetFind.ts)
 * - then what the faces look like (faceMatch.ts), which every device finds out for itself: a phone
 *   only those with a name, and only a few of each person; not on the first day (newHere.ts). With more
 *   photos than are in memory (mediaStore.ts) a computer does the same, and those it added itself
 * - older photos that are not in memory come a part at a time once nothing else is left to do (`older`)
 *
 * Within each of these what is on screen comes first (onScreen.ts), and of what waits until nobody does
 * anything also before all the rest.
 *
 * A photo the page ended at twice is left alone here (crashGuard.ts), until somebody asks for all of them.
 */

const SINCE_KEY = 'facesSince'
/** somebody asked for the labels of all photos and files on this device, and when */
const SEE_KEY = 'seeAll'
/** the same for documents in photos */
const PAPERS_KEY = 'papersAll'
const asked = (key: string) => Number(localStorage.getItem(key)) || 0
const DAY = 86_400_000
/** after somebody did something */
const QUIET = 15_000
/** what could not be loaded is tried again later */
const AGAIN = 10 * 60_000
/** pictures of a person to compare with, before others get their turn */
const FEW = 3

type Run = { done: number; total: number }
/** How far the look at all photos is (`see`: for what is on them, `papers`: for documents); null: not running. `now`: what is done this moment, and with which photo. */
export const useFaceScan = create<{ run: Run | null; see: Run | null; papers: Run | null; now: { id: string; step: 'faces' | 'see' | 'paper' | 'booking' | 'map' } | null }>(() => ({ run: null, see: null, papers: null, now: null }))

const since = () => Number(localStorage.getItem(SINCE_KEY)) || 0
const failed = new Map<string, number>()
let me = ''
let doc: Y.Doc | null = null
let active = 0
let working = false
let timer: ReturnType<typeof setTimeout> | undefined

const usable = (m: Media) => m.ready && hasPicture(m) && (m.preview === 'ok' || m.preview === 'self')
/** What labels are found on: whatever there is a picture of. A drawing made of shapes is its own. */
const visible = (m: Media) => m.ready && (usable(m) || (isPdf(m) && m.preview === 'ok') || isSvg(m))
/** Files that are only known by what they say. */
const wordy = (m: Media) => isDocument(m) && !visible(m) && ['pdf', 'text', 'file'].includes(docKind(m)) && !!hasText(m.id)
const resting = (m: { id: string }) => leftAlone(m.id) || Date.now() - (failed.get(m.id) ?? 0) < AGAIN
/** A video needs its small version, and who is who in it; a phone only does short ones. */
const canLook = (m: Media) => !isVideo(m) || (m.props.video?.stream !== undefined && canMatch() && (strong() || m.props.video.seconds <= 60))
const lookedAt = (m: Media) => m.props.facesAt ?? 0
const byNeed = (a: Media, b: Media) => Number(!!a.props.faces) - Number(!!b.props.faces) || (a.props.facesBy ?? 1) - (b.props.facesBy ?? 1) || lookedAt(a) - lookedAt(b)

/** Pictures with a face this device has not compared yet: with a name first, they are what the others are compared with. */
function toCompare(all: Media[]): Media | undefined {
  if (!canMatch() || !doc) return
  const phone = !strong()
  // every picture it compares comes over the net
  if (justArrived() || (phone && savesData())) return
  const names = (m: Media) => m.links.filter((l) => l.thing && l.shape?.t === 'circle').map((l) => resolveWho(doc!, l.thing))
  // with more pictures than fit in memory only those of whoever is here, and a few of everybody: each has to be loaded big
  const few = phone || !hasAll()
  const open = nearestFirst(all.filter((m) => unseen(m).length > 0 && !resting(m)))
  return open.find((m) => names(m).some((id) => comparable(doc!, id) < FEW)) ?? (few ? open.find(isOwn) : open[0])
}

const inSync = () => {
  const p = currentSync()?.provider
  return !!p?.wsconnected && p.synced
}

/** Whoever did it sees the result at once; other devices only do what nobody did. */
const whose = (by: string, since: number) => {
  const now = Date.now()
  if (by === me && now - active < 30_000 && now - since < DAY) return 'now'
  return strong() && now - since > 60_000 ? 'idle' : null
}

/** Somebody who should have another profile picture. */
function toCut(): { who: string; idle: boolean } | undefined {
  // not before the newest is here: somebody may have chosen a picture on another device
  if (!doc || !inSync()) return
  let later: { who: string; idle: boolean } | undefined
  for (const [who] of liveThings(doc)) {
    if (resting({ id: who })) continue
    const todo = photoTodo(doc, who), when = todo && whose(todo.by, todo.since)
    if (when === 'now') return { who, idle: false }
    if (when) later ??= { who, idle: true }
  }
  return later
}

/** A picture with faces of named people nobody judged yet. */
function toRate(all: Media[]): { m: Media; idle: boolean } | undefined {
  if (!doc) return
  let later: { m: Media; idle: boolean } | undefined
  for (const m of all) {
    if (!m.links.length || !isPicture(m) || resting({ id: `look:${m.id}` })) continue
    const when = whose(m.updatedBy, m.updatedAt)
    if (!when || (later && when === 'idle') || !namedFaces(doc, m).some(({ at }) => lookOf(m, at) === undefined)) continue
    if (when === 'now') return { m, idle: false }
    later = { m, idle: true }
  }
  return later
}

/** Just added by whoever uses this device. */
const isOwn = (m: Media) => m.createdBy === me && Date.now() - m.createdAt < DAY

export type StepKey = 'faces' | 'compare' | 'see' | 'paper' | 'booking' | 'map'
/** What still happens to a photo by itself once it is uploaded. `here`: this device does it, else a computer does. */
export function stepsLeft(m: Media): { key: StepKey; here: boolean }[] {
  if (!hasPicture(m) || m.deletedAt || (m.ready && !usable(m) && m.preview !== 'wait')) return []
  const computer = strong(), here = computer || (isOwn(m) && canLook(m)), faces = facesOpen(m), text = textOpen(m)
  const steps: { key: StepKey; here: boolean }[] = []
  if (faces) steps.push({ key: 'faces', here })
  // every device compares for itself, a phone only a few: nobody waits for those there
  if (canMatch() && here && (faces || (computer && hasAll() && unseen(m).length > 0))) steps.push({ key: 'compare', here })
  // a phone only reads the text of its own
  if (text || lookOpen(m)) steps.push({ key: 'see', here: computer || (here && text) })
  if (paperOpen(m) || pieceOpen(m)) steps.push({ key: 'paper', here: computer || isOwn(m) })
  if (bookingOpen(m)) steps.push({ key: 'booking', here: computer || isOwn(m) })
  if (sheetOpen(m)) steps.push({ key: 'map', here: computer || isOwn(m) })
  return steps
}

// ---- older photos, which are not in memory

type Walk = { /** all of them, or those nobody looked at yet */ all: boolean; before?: Find['before']; /** looked at, of so many */ done: number; total: number; over?: boolean }
let walk: Walk | null = null
/** with what is left for others to do, the older ones are gone through once a day */
const WALKED = 'olderSeen'
/** Goes on with older ones once nothing is left to do in memory; false: all were looked at. */
async function older(): Promise<boolean> {
  const all = !!since() || !!asked(SEE_KEY) || !!asked(PAPERS_KEY)
  if (hasAll() || (!all && (!strong() || document.hidden || Date.now() - Number(localStorage.getItem(WALKED)) < DAY))) return false
  if (walk?.all !== all) walk = { all, done: 0, total: 0 }
  if (walk.over) return false
  const { next, n, total } = await nextPortion({ ...(all ? {} : { tags: [[...FACES_OPEN, 'unseen', 'unprinted']] }), before: walk.before, ...(walk.total ? {} : { count: true }) })
  walk = { ...walk, before: next, done: walk.done + n, total: walk.total || (total ?? 0), over: !next }
  if (!next && !all) localStorage.setItem(WALKED, String(Date.now()))
  return true
}
/** Nothing older is left either. */
const walked = () => hasAll() || (!!walk?.all && !!walk.over)
/** How far it is, of those in memory or of all. */
const partDone = (here: number, left: number): Run => (hasAll() || !walk?.all ? { done: here - left, total: here } : { done: Math.max(0, walk.done - left), total: walk.total })

type Job = { pause: number; idle?: boolean } & ({ m: Media; compare?: boolean } | { see: Media; things: boolean; again?: boolean } | { prints: Media[] } | { paper: Media } | { piece: Media } | { receipt: Media } | { map: Media } | { rate: Media } | { cut: string })
function next(): Job | null {
  const all = library().live.filter(usable), near = nearness()
  const first = (list: Media[]) => nearest(list, near), own = (list: Media[]) => first(list.filter(isOwn)), byNear = (a: Media, b: Media) => near(b.id) - near(a.id) || byNeed(a, b)
  // just marked by somebody who wants to see it
  const cut = toCut()
  if (cut && !cut.idle) return { cut: cut.who, pause: 0 }
  const rate = toRate(all)
  if (rate && !rate.idle) return { rate: rate.m, pause: 0 }
  const from = since()
  if (from) {
    const left = all.filter((m) => lookedAt(m) < from && canLook(m) && !resting(m))
    useFaceScan.setState({ run: partDone(all.length, left.length) })
    if (left.length) return { m: left.reduce((a, b) => (byNear(a, b) <= 0 ? a : b)), pause: 0 }
    if (!walked()) return null
    localStorage.removeItem(SINCE_KEY)
  }
  if (useFaceScan.getState().run) useFaceScan.setState({ run: null })
  const open = all.filter((m) => facesOpen(m) && canLook(m) && !resting(m))
  const mine = own(open)
  if (mine) return { m: mine, pause: 300 }
  const big = strong(), bare = all.filter((m) => printOpen(m) && (big || isOwn(m)) && !resting({ id: `print:${m.id}` }))
  if (bare.length) return { prints: nearestFirst(bare, near).slice(0, PRINTS), pause: 300, idle: !bare.some(isOwn) }
  // a phone does not load the big model by itself, only the one for text; computers do the rest
  const seeAt = asked(SEE_KEY), seeable = library().live.filter(visible)
  if (seeAt) {
    const every = library().live.filter((m) => visible(m) || wordy(m)), left = every.filter((m) => (m.props.seenAt ?? 0) < seeAt && !resting({ id: `see:${m.id}` }))
    useFaceScan.setState({ see: left.length || !walked() ? partDone(every.length, left.length) : null })
    if (left.length) return { see: first(left)!, things: true, again: true, pause: 0 }
    if (!walked()) return null
    localStorage.removeItem(SEE_KEY)
  }
  const unread = seeable.filter((m) => ((textOpen(m) && canLook(m)) || (big && lookOpen(m))) && !resting({ id: `see:${m.id}` }))
  const added = own(unread)
  if (added) return { see: added, things: big, pause: 300 }
  const papersAt = asked(PAPERS_KEY)
  if (papersAt) {
    const every = all.filter(wasPaper), left = every.filter((m) => (m.props.paperAt ?? 0) < papersAt && !resting({ id: `paper:${m.id}` }))
    // first all sheets, then what belongs together: that is done for several at once
    const then = left.length ? [] : piecesOpen(all).filter((m) => !resting({ id: `piece:${m.id}` }))
    useFaceScan.setState({ papers: left.length || then.length || !walked() ? partDone(every.length, left.length || then.length) : null })
    if (left.length) return { paper: first(left)!, pause: 0 }
    if (then.length) return { piece: first(then)!, pause: 0 }
    if (!walked()) return null
    localStorage.removeItem(PAPERS_KEY)
  }
  const papers = all.filter((m) => paperOpen(m) && !resting({ id: `paper:${m.id}` })), paper = own(papers)
  if (paper) return { paper, pause: 300 }
  const pieces = piecesOpen(all).filter((m) => !resting({ id: `piece:${m.id}` })), piece = own(pieces)
  if (piece) return { piece, pause: 300 }
  // not before the address book is here: whose receipt it is may be in it
  const receipts = !doc || !currentSync()?.local.synced ? [] : library().live.filter((m) => (usable(m) || (isPdf(m) && m.ready)) && bookingOpen(m) && !resting({ id: `booking:${m.id}` })), receipt = own(receipts)
  if (receipt) return { receipt, pause: 300 }
  const maps = all.filter((m) => sheetOpen(m) && !resting({ id: `map:${m.id}` })), map = own(maps)
  if (map) return { map, pause: 300 }
  const later: { id: string; job: Job }[] = []
  if (rate) later.push({ id: rate.m.id, job: { rate: rate.m, pause: 300, idle: true } })
  if (cut) later.push({ id: '', job: { cut: cut.who, pause: 300, idle: true } })
  if (big) {
    if (open.length) {
      const m = open.reduce((a, b) => (byNear(a, b) <= 0 ? a : b))
      later.push({ id: m.id, job: { m, pause: 1500, idle: true } })
    }
    const see = first(unread), paper = first(papers), piece = first(pieces), receipt = first(receipts), map = first(maps)
    if (see) later.push({ id: see.id, job: { see, things: true, pause: 1000, idle: true } })
    if (paper) later.push({ id: paper.id, job: { paper, pause: 1000, idle: true } })
    if (piece) later.push({ id: piece.id, job: { piece, pause: 1000, idle: true } })
    if (receipt) later.push({ id: receipt.id, job: { receipt, pause: 1000, idle: true } })
    if (map) later.push({ id: map.id, job: { map, pause: 1000, idle: true } })
  }
  const then = nearest(later, near)
  if (then) return then.job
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
  if (!job) {
    const wait = since() || asked(SEE_KEY) || asked(PAPERS_KEY) ? 0 : active + QUIET - Date.now()
    if (hasAll()) return
    if (wait > 0) return soon(wait)
    working = true
    const more = await older().catch((err) => (console.error('older', err), false)).finally(() => (working = false))
    return more ? soon(50) : undefined
  }
  if (job.idle) {
    const wait = active + QUIET - Date.now()
    if (document.hidden) return
    if (wait > 0) return soon(wait)
  }
  working = true
  useFaceScan.setState({ now: 'm' in job ? { id: job.m.id, step: 'faces' } : 'see' in job ? { id: job.see.id, step: 'see' } : 'paper' in job ? { id: job.paper.id, step: 'paper' } : 'piece' in job ? { id: job.piece.id, step: 'paper' } : 'receipt' in job ? { id: job.receipt.id, step: 'booking' } : 'map' in job ? { id: job.map.id, step: 'map' } : null })
  try {
    const look = async () => {
      if ('cut' in job) {
        if (!(await updatePhoto(doc!, job.cut).catch(() => false))) failed.set(job.cut, Date.now())
        return
      }
      if ('see' in job) {
        const m = mediaOf(job.see.id) ?? job.see
        if (job.again && !visible(m)) return labelFile(m, me)
        if (!(await lookAtPhoto(m, me, job.things, job.again))) failed.set(`see:${job.see.id}`, Date.now())
        return
      }
      if ('prints' in job) return givePrints(job.prints, me, (id) => failed.set(`print:${id}`, Date.now()))
      if ('paper' in job) {
        if (!(await placePaper(mediaOf(job.paper.id) ?? job.paper, me))) failed.set(`paper:${job.paper.id}`, Date.now())
        return
      }
      if ('piece' in job) {
        if (!(await placePiece(mediaOf(job.piece.id) ?? job.piece, me))) failed.set(`piece:${job.piece.id}`, Date.now())
        return
      }
      if ('receipt' in job) {
        if (!(await placeBooking(doc!, mediaOf(job.receipt.id) ?? job.receipt, me))) failed.set(`booking:${job.receipt.id}`, Date.now())
        return
      }
      if ('map' in job) {
        if (!(await placeSheet(mediaOf(job.map.id) ?? job.map, me)).done) failed.set(`map:${job.map.id}`, Date.now())
        return
      }
      if ('rate' in job) {
        const m = mediaOf(job.rate.id) ?? job.rate
        if (!(await rateFaces(m, me, namedFaces(doc!, m).map((f) => f.at)))) failed.set(`look:${m.id}`, Date.now())
        return
      }
      const ok = (job.compare || (await lookForFaces(job.m, me))) && (!canMatch() || (await describeFaces(mediaOf(job.m.id) ?? job.m)))
      if (!ok) failed.set(job.m.id, Date.now())
    }
    // the names `resting` knows them by; fingerprints are made of the smallest previews, many at once
    const key = 'cut' in job ? job.cut : 'see' in job ? `see:${job.see.id}` : 'paper' in job ? `paper:${job.paper.id}` : 'piece' in job ? `piece:${job.piece.id}` : 'receipt' in job ? `booking:${job.receipt.id}` : 'map' in job ? `map:${job.map.id}` : 'rate' in job ? `look:${job.rate.id}` : 'm' in job ? job.m.id : ''
    const safe = () => (key ? guarded(key, look) : look())
    // only one of several open windows
    if (navigator.locks) await navigator.locks.request('faces', safe)
    else await safe()
  } catch (err) {
    console.error('look', err)
  } finally {
    working = false
    useFaceScan.setState({ now: null })
    soon(job.pause)
  }
}

/** Something changed that it doesn't notice by itself. */
export const wakeFaceScan = () => {
  if (!working) soon(0)
}

/** Goes through all photos once. */
export function scanAllFaces() {
  localStorage.setItem(SINCE_KEY, String(Date.now()))
  walk = null
  failed.clear()
  tryAgain()
  soon(0)
}
export function stopFaceScan() {
  localStorage.removeItem(SINCE_KEY)
  useFaceScan.setState({ run: null })
}

/** Labels every photo and file anew, right away; what was given or taken off by hand stays. */
export function seeAll() {
  localStorage.setItem(SEE_KEY, String(Date.now()))
  walk = null
  failed.clear()
  tryAgain()
  soon(0)
}
export function stopSeeing() {
  localStorage.removeItem(SEE_KEY)
  useFaceScan.setState({ see: null })
}

/** Looks for the documents in all photos once more and puts them together anew, right away; what was done by hand stays. */
export function checkPapers() {
  localStorage.setItem(PAPERS_KEY, String(Date.now()))
  walk = null
  failed.clear()
  tryAgain()
  soon(0)
}
export function stopPapers() {
  localStorage.removeItem(PAPERS_KEY)
  useFaceScan.setState({ papers: null })
}

/** Starts looking, for as long as the app is open. */
export function watchFaces(book: Y.Doc, user: string) {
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
  const { provider } = getSync()
  provider.on('sync', wake)
  void Promise.all([loadMedia(), loadPrints(), loadTexts().then(pullTexts)]).then(wake)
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
