import { request } from '../browser/page'
import { leftAlone, guarded } from './crashGuard'
import { uid } from './ids'
import { PREVIEW_SIZES, isPicture, isPdf, isVideo, PART_BYTES, type Media } from './media'
import type { Find } from './mediaFar'
import { drawable, shrink } from './mediaFile'
import { originalOf } from './mediaPictures'
import { putBody, handing, complete, findMedia, put, entries, patchMedia, answer } from './mediaStore'
import { nearest } from './onScreen'
import { mainHas, sourceOf } from './servers'

/*
 * What a picture or video of the library still lacks is made here afterwards, one after the other:
 * previews, and of videos a small version to watch. What is on screen comes first (onScreen.ts).
 */

/** Previews made here; null: this browser can't read the file. */
async function makePreviews(id: string, file: Blob, name: string): Promise<Media | null> {
  const bitmap = await drawable(file, name)
  return bitmap && sendPreviews(id, bitmap)
}
async function sendPreviews(id: string, bitmap: ImageBitmap): Promise<Media> {
  let entry: Media
  try {
    for (const px of PREVIEW_SIZES) {
      const blob = await shrink(bitmap, px)
      entry = await putBody(`/media/${id}/preview/${px}?w=${bitmap.width}&h=${bitmap.height}`, blob, blob.type)
    }
  } finally {
    // also when it could not be sent: a whole picture takes its pixels until then
    bitmap.close()
  }
  return entry!
}

// ---- pictures without previews: added by the API, or by a device that could not read them

export const MEND_MAX = 30_000_000, MEND_MAX_STRONG = 100_000_000
/** whoever uploads it is still at it */
const MEND_AFTER = 2 * 60_000
const unreadable = new Set<string>()
/** An archive makes the previews of its files itself; only with a way to the file could this browser help. */
export const inReach = (m: Media) => m.ready && (!m.away || mainHas(m) || !!sourceOf(m))
export const needsMending = (m: Media) =>
  inReach(m) && !m.purged && !m.deletedAt && (isPicture(m) || isPdf(m)) && m.size <= (strong() ? MEND_MAX_STRONG : MEND_MAX) && !unreadable.has(m.id) && !leftAlone(`preview:${m.id}`) && !handing.has(m.id) && (m.preview === 'client' || m.preview === 'wait' || (m.preview === 'self' && !m.w) || (m.preview === 'none' && isPdf(m)))
let mending = false
/** where the search for older ones that lack something goes on; null: all were looked at */
let mendFrom: Find['before'] | null
/** More of those that are not in memory; false: there are none. */
async function mendOlder() {
  if (complete || mendFrom === null) return false
  const found = await findMedia({ tags: [['todo:picture', 'todo:stream']], limit: 100, before: mendFrom })
  mendFrom = found.next ?? null
  put(found.entries)
  return found.entries.length > 0
}
let mendTimer: ReturnType<typeof setTimeout> | undefined
export function mendSoon(ms = 3000) {
  clearTimeout(mendTimer)
  mendTimer = setTimeout(() => void mend(), ms)
}
/** Any device that can read such a picture makes what is missing, one after the other. */
async function mend() {
  if (mending || !navigator.onLine) return
  mending = true
  try {
    for (;;) {
      const all = [...entries.values()].filter(needsMending)
      const m = nearest(all.filter((x) => Date.now() - x.updatedAt > MEND_AFTER))
      if (!m) {
        if (all.length) mendSoon(MEND_AFTER)
        await mendVideos()
        if (await mendOlder()) continue
        return
      }
      // never the same one twice
      unreadable.add(m.id)
      try {
        // a page that ends in the middle of it would begin with the same one again (crashGuard.ts)
        const entry = await guarded(`preview:${m.id}`, async () => makePreviews(m.id, await (await request(`/media/${m.id}/original?keep=0`)).blob(), m.name))
        if (entry) put([entry])
      } catch (err) {
        const { status } = err as { status?: number }
        if (status && status < 500 && status !== 401) continue
        unreadable.delete(m.id)
        throw err
      }
    }
  } catch {
    // offline or the server is down
    mendSoon(120_000)
  } finally {
    mending = false
  }
}

// ---- videos: one picture, and a small version to watch (video.ts)

/** A computer, not a phone on its battery and somebody's data plan. */
export const strong = () => matchMedia('(pointer: fine)').matches && (navigator.hardwareConcurrency ?? 2) >= 4 && !(navigator as { connection?: { saveData?: boolean } }).connection?.saveData
/** longer ones are left to a computer, */
export const PHONE_SECONDS = 5 * 60
/** and these play from the file itself: the small version is made in memory */
export const MAX_SECONDS = 40 * 60
/** whoever added it may still be making it */
const VIDEO_AFTER = 20 * 60_000
export const making = new Set<string>()
export const needsStream = (m: Media) => inReach(m) && !m.purged && !m.deletedAt && isVideo(m) && !making.has(m.id) && !unreadable.has(m.id) && !leftAlone(`stream:${m.id}`) && !handing.has(m.id) && (m.preview !== 'ok' || (m.props.video?.stream === undefined && (m.props.video?.seconds ?? 0) <= MAX_SECONDS))

let line: Promise<unknown> = Promise.resolve()
/** One after the other: each needs the video hardware for itself. */
export function makeStream(m: Media, file?: File): Promise<void> {
  making.add(m.id)
  const run = async () => {
    const { smallVideo } = await import('./videoWork')
    const now = entries.get(m.id) ?? m
    if (now.deletedAt || now.props.video?.stream !== undefined || (now.props.video?.seconds ?? 0) > MAX_SECONDS) return
    const small = await smallVideo(file ?? (await originalOf(m)), m.size)
    // another device may be able to
    if (!small) return void unreadable.add(m.id)
    if (small === 'same') return patchMedia(m.id, { by: m.createdBy, props: { video: { seconds: 0, ...entries.get(m.id)?.props.video, stream: 0 } } }, true)
    const run = `of=stream&run=${uid()}`
    for (let n = 1; (n - 1) * PART_BYTES < small.size; n++) await request(`/media/${m.id}/parts/${n}?${run}`, { method: 'PUT', body: small.slice((n - 1) * PART_BYTES, n * PART_BYTES) })
    put([await answer(await request(`/media/${m.id}/parts?${run}`, { method: 'POST' }))])
  }
  const done = line.then(() => guarded(`stream:${m.id}`, run)).finally(() => making.delete(m.id))
  line = done.catch((err) => {
    console.error('video', m.id, err)
    unreadable.add(m.id)
  })
  return line as Promise<void>
}

/** Videos from before they were understood, or whose device could not do it: what they say, a picture, the small version. */
async function mendVideos() {
  if (!strong()) return
  for (;;) {
    const all = [...entries.values()].filter(needsStream)
    const m = nearest(all.filter((x) => x.preview === 'none' || Date.now() - x.updatedAt > VIDEO_AFTER))
    if (!m) return all.length ? mendSoon(VIDEO_AFTER) : undefined
    if (!m.props.video) {
      const info = await guarded(`stream:${m.id}`, async () => (await import('./videoWork')).readVideo(await originalOf(m)))
      if (!info) {
        unreadable.add(m.id)
        continue
      }
      // what somebody wrote stays
      patchMedia(m.id, { by: m.createdBy, props: { ...info.props, ...(m.props.dates ? { dates: m.props.dates } : {}), ...(m.props.geo ? { geo: m.props.geo } : {}) } }, true)
    }
    if (m.preview !== 'ok') {
      const bitmap = await guarded(`stream:${m.id}`, async () => (await import('./videoWork')).videoPicture(await originalOf(m)))
      if (bitmap) put([await sendPreviews(m.id, bitmap)])
      else {
        unreadable.add(m.id)
        continue
      }
    }
    await makeStream(entries.get(m.id) ?? m)
  }
}
