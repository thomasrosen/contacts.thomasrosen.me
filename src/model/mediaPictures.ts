import { ask, request, jsonBody } from '../browser/page'
import { unpack } from '../server/pack'
import { turnOf, mediaKind, isHeic, isVideo, isPdf, AT_ONCE_OF, type PreviewSize, type Turn, type Media, type ExifTag } from './media'
import { drawable, turned, redrawn } from './mediaFile'
import { limitNow } from './mediaKeep'
import { handing, api, library, mediaOf, ops } from './mediaStore'
import { MEND_MAX } from './mediaMend'
import { justArrived } from './newHere'
import { lineOf, nearestFirst } from './onScreen'
import { sourceOf } from './servers'

/*
 * Pictures and files of the library to show (the library itself: mediaStore.ts): previews, whole
 * pictures, single pictures of a video, from this browser or loaded once and kept for a while.
 */

type Source = PreviewSize | 'original' | 'full' | 'file' | `at-${number}`
export const cacheKey = (id: string, size: Source | 'stream', turn: Turn = 0) => `${size}/${id}${turn ? `/${turn}` : ''}`
const urls = new Map<string, string>()
/** so many pictures stay ready to show in memory; the least used go first */
const URLS_KEEP = 1200
/** and no more than this together: a HEIC made readable has 10 MB. Whole files are read from the disk and don't count. */
const URLS_BYTES = 300_000_000
const urlBytes = new Map<string, number>()
let bytesKept = 0

export function remember(key: string, blob: Blob) {
  const url = URL.createObjectURL(blob), bytes = /^(original|stream)\//.test(key) ? 0 : blob.size
  bytesKept += bytes - (urlBytes.get(key) ?? 0)
  urls.set(key, url)
  urlBytes.set(key, bytes)
  while (urls.size > URLS_KEEP || (bytesKept > URLS_BYTES && urls.size > 1)) {
    const [oldest, old] = urls.entries().next().value!
    urls.delete(oldest)
    bytesKept -= urlBytes.get(oldest) ?? 0
    urlBytes.delete(oldest)
    // whoever shows it still has time to finish loading
    setTimeout(() => URL.revokeObjectURL(old), 60_000)
  }
  return url
}

/** One made here out of another one: turned, as this browser can show it, out of a video. */
async function madeHere(key: string): Promise<Blob | null> {
  const res = await ask(`/device/made/${key}`)
  return res.ok ? res.blob() : null
}
function keepMade(key: string, blob: Blob) {
  void ask(`/device/made/${key}`, { method: 'PUT', body: blob })
  return remember(key, blob)
}

export const cachedPicture = (key: string) => urls.get(key)
/** The same for a picture of any other kind: known, kept on this device, or made now. `key`: what it is, the id of its file, and how ("paper/id/…"). */
export function pictureMade(key: string, make: () => Promise<Blob | null>): Promise<string | null> {
  const known = urls.get(key)
  if (known) return Promise.resolve(known)
  let p = inflight.get(key)
  if (!p) {
    p = (async () => {
      const kept = await madeHere(key), blob = kept ?? (await make())
      return blob && (kept ? remember(key, kept) : keepMade(key, blob))
    })().finally(() => inflight.delete(key))
    inflight.set(key, p)
  }
  return p
}

export const cachedMediaSrc = (m: Media, size: Source) => urls.get(cacheKey(m.id, size, turnOf(m)))

const unturned = (m: Media): Media => ({ ...m, props: { ...m.props, edits: undefined } })
/** Safari can't draw more at once. */
const mostPixels = () => (showsHeic() ? 16_777_216 : 100_000_000)

/** The middle previews, many of which are asked for while somebody scrolls: those already scrolled past come last. One that hangs holds nobody up. */
const middles = lineOf(12, 10_000)
/** Resolves once the pictures that are shown are there; what is loaded for later waits for it, but not forever. */
export async function afterShown() {
  for (let i = 0; i < 50 && middles.busy(); i++) await new Promise((resolve) => setTimeout(resolve, 200))
}

const inflight = new Map<string, Promise<string | null>>()
/** Object URL of a picture: from this device, else loaded once and kept. */
export function mediaSrc(m: Media, size: Source): Promise<string | null> {
  const turn = turnOf(m), key = cacheKey(m.id, size, turn)
  const known = urls.get(key)
  if (known) {
    // used again: last in line
    urls.delete(key)
    urls.set(key, known)
    return Promise.resolve(known)
  }
  let p = inflight.get(key)
  if (!p) {
    p = (async () => {
      if (turn || size === 'full') {
        const made = await madeHere(key)
        if (made) return remember(key, made)
      }
      if (turn) {
        const src = await mediaSrc(unturned(m), size)
        const blob = src && (await turned(await (await fetch(src)).blob(), turn, mostPixels()))
        return blob ? keepMade(key, blob) : null
      }
      const file = handing.get(m.id)?.file
      // just chosen: the file itself, if the browser can show it
      if (file && size === 'full') return whole(m, file)
      if (file && size !== 64 && size !== 400) return mediaKind(m) === 'raw' || (isHeic(m) && !showsHeic()) || (size === 1600 && isVideo(m)) ? null : remember(key, file)
      if (file && !m.ready) return null
      // no preview yet: big, it is shown from the file itself if the browser can
      if (size === 1600 && m.preview === 'client' && mediaKind(m) === 'image' && m.size <= MEND_MAX) return fullSrc(m)
      if (size !== 'original' && size !== 'full' && m.preview !== 'ok' && m.preview !== 'self') return null
      if (size === 64 && m.preview === 'ok') {
        const tiny = await tinyNow(m.id)
        return tiny && remember(key, tiny)
      }
      const load = () => ask(`/media/${m.id}/${size === 'full' ? 'original' : size}`)
      const res = await (size === 400 ? middles.add(m.id, load) : load())
      if (!res.ok) return null
      return size === 'full' ? whole(m, await res.blob()) : remember(key, await res.blob())
    })().finally(() => inflight.delete(key))
    inflight.set(key, p)
  }
  return p
}

/** The whole picture of a file this browser can't show itself (HEIC outside Safari). */
async function whole(m: Media, file: Blob) {
  const picture = await redrawn(file, m.name)
  return picture && keepMade(cacheKey(m.id, 'full'), picture)
}

/** The picture itself, for looking at it closely; doesn't push out what somebody looked at. */
export async function mediaBlob(m: Media, size: PreviewSize): Promise<Blob | null> {
  const turn = turnOf(m)
  if (turn) {
    const blob = await mediaBlob(unturned(m), size)
    return blob && turned(blob, turn, mostPixels())
  }
  if (handing.has(m.id) || (m.preview !== 'ok' && m.preview !== 'self')) {
    const src = await mediaSrc(m, size)
    return src ? (await fetch(src)).blob() : null
  }
  const res = await ask(`/media/${m.id}/${size}?keep=0`)
  return res.ok ? res.blob() : null
}

// one picture of a video, taken out of it on this device where something was found: kept nowhere else

/** one after the other: many are asked for at once */
const frames = lineOf(1)
/** The picture at that second; from its small version, of which only that part is loaded. */
export function frameBlob(m: Media, at: number): Promise<Blob | null> {
  const key = cacheKey(m.id, `at-${at}`)
  const take = async () => {
    const kept = await madeHere(key)
    if (kept) return kept
    const blob = await (await import('./videoWork')).pictureAt(await videoSource(m), at)
    if (blob) keepFrame(m.id, at, blob)
    return blob
  }
  return frames.add(m.id, take).catch(() => null)
}
export const keepFrame = (id: string, at: number, blob: Blob) => keepMade(cacheKey(id, `at-${at}`), blob)
export const cachedFrame = (id: string, at: number) => urls.get(cacheKey(id, `at-${at}`))
export async function frameSrc(m: Media, at: number): Promise<string | null> {
  const known = cachedFrame(m.id, at)
  if (known) return known
  const blob = await frameBlob(m, at)
  return blob && (cachedFrame(m.id, at) ?? remember(cacheKey(m.id, `at-${at}`), blob))
}
/** A whole file if it is in this browser: nothing is loaded for it. */
async function here(id: string, what: 'original' | 'stream'): Promise<Blob | null> {
  const file = what === 'original' ? handing.get(id)?.file : undefined
  if (file) return file
  const res = await ask(`/device/file/${id}/${what}`)
  return res.ok ? res.blob() : null
}
/** The file itself: in this browser, else its address, so that only what is needed of it is loaded. */
export const originalOf = async (m: Media): Promise<Blob | string> => (await here(m.id, 'original')) ?? fileUrl(m.id)
/** What a video is read from: its small version or the file, in this browser or else in the cloud. */
export const videoSource = async (m: Media): Promise<Blob | string> => (await here(m.id, 'stream')) ?? (await here(m.id, 'original')) ?? (m.props.video?.stream ? api(`/media/${m.id}/stream`) : fileUrl(m.id))

/** Safari shows HEIC itself (every browser on the iPhone is one). */
const showsHeic = () => /iphone|ipad/i.test(navigator.userAgent) || /^((?!chrome|android|edg|firefox).)*safari/i.test(navigator.userAgent)

/** The whole picture in the best form this browser can show (for zooming in). */
export async function fullSrc(m: Media): Promise<string | null> {
  if (mediaKind(m) !== 'image') return null
  return mediaSrc(m, isHeic(m) && !showsHeic() ? 'full' : 'original')
}

/** The whole picture to calculate with, at most `longest` px on its longer side. */
export async function wholePicture(m: Media, longest: number): Promise<ImageBitmap | null> {
  const src = await fullSrc(m), blob = src ? await (await fetch(src)).blob() : await mediaBlob(m, 1600)
  const whole = blob && (await drawable(blob, m.name))
  if (!whole || Math.max(whole.width, whole.height) <= longest) return whole
  const k = longest / Math.max(whole.width, whole.height)
  const small = await createImageBitmap(whole, { resizeWidth: Math.round(whole.width * k), resizeHeight: Math.round(whole.height * k), resizeQuality: 'high' })
  whole.close()
  return small
}

let keeping: Promise<void> = Promise.resolve()
/** Has the pictures of all laid maps in this browser before they are needed, the newest first; those no longer laid may go. */
export function keepSheets(): Promise<void> {
  return (keeping = keeping.then(async () => {
    let bytes = 0
    const most = Math.min(KEEP_SHEETS, limitNow() / 2)
    const laid = library().live.filter((m) => m.props.sheet && m.ready && (isPdf(m) || mediaKind(m) === 'image') && (bytes += m.size) <= most)
    await request('/device/laid', jsonBody(laid.map((m) => m.id)))
    if (!navigator.onLine || justArrived()) return
    for (const m of laid) {
      // one that has no preview yet or can't be read must not keep the others from coming
      for (const what of [1600, 'original']) await ask(`/media/${m.id}/${what}?fetch=1`)
      // decoded here first
      if (isHeic(m) && !showsHeic()) await mediaSrc(m, 'full').catch(() => null)
    }
    // offline or no room: next time
  }).catch(() => {}))
}

/** The file itself. Documents stay in this browser (`keep`). */
export async function mediaFile(m: Media, keep = m.size <= KEEP_FILE): Promise<Blob> {
  const file = handing.get(m.id)?.file
  if (file) return file
  if (m.props.written) {
    const text = await written?.(m.id)
    if (text !== undefined) return new Blob([text], { type: m.mime })
  }
  return (await request(`/media/${m.id}/original${keep ? '' : '?keep=0'}`)).blob()
}

const whereFrom = (id: string) => {
  const m = mediaOf(id)
  return m && sourceOf(m)
}
/** `copy`: under the name of that original (copies.ts). */
export const downloadUrl = (id: string, copy?: string) => api(`/media/${id}/original?download=1${copy ? `&copy=${encodeURIComponent(copy)}` : ''}`, whereFrom(id))
export const fileUrl = (id: string) => api(`/media/${id}/original`, whereFrom(id))
/** Where a video plays from, best first: what is in this browser, else its small version or the file in the cloud, of which the player only loads what is watched. */
export async function videoSources(m: Media): Promise<string[]> {
  const out: string[] = []
  for (const what of ['original', 'stream'] as const) {
    const key = cacheKey(m.id, what), blob = urls.has(key) ? null : await here(m.id, what)
    if (blob) remember(key, blob)
    if (urls.has(key)) out.push(urls.get(key)!)
  }
  return [...out, ...(m.props.video?.stream ? [api(`/media/${m.id}/stream`)] : []), ...(m.ready ? [fileUrl(m.id)] : [])]
}

export async function loadExif(id: string): Promise<ExifTag[]> {
  const waitingOp = ops.find((op) => op.id === id && op.kind === 'create')
  if (waitingOp?.kind === 'create') return waitingOp.body.exif ?? []
  return (await request(`/media/${id}/exif`)).json()
}
/** What a text says that is not kept as a file; also from there. */
export let written: ((id: string) => Promise<string | undefined>) | null = null
export const onWritten = (f: typeof written) => void (written = f)

// ---- previews, many in one request

/** there are none of these */
const noTiny = new Set<string>()
/** Has those previews brought to this browser, as many as fit into one request (`AT_ONCE_OF`); how many bytes came. */
export async function loadPreviews(ids: string[], size: 64 | 400): Promise<number> {
  return ((await (await request(`/media/previews?size=${size}&fetch=1`, jsonBody(ids))).json()) as { bytes: number }).bytes
}
/** Of which pictures that preview could still be loaded. */
export async function notHere(list: Media[], size: 64 | 400): Promise<string[]> {
  const ids = list.filter((m) => m.preview === 'ok' && !m.purged && !(size === 64 && noTiny.has(m.id))).map((m) => m.id)
  return ids.length ? (await request('/device/missing', jsonBody({ size, ids }))).json() : []
}

let asked = new Map<string, (blob: Blob | null) => void>()
/** The smallest one of what is shown right now: a whole view of pictures asks once. */
export function tinyNow(id: string): Promise<Blob | null> {
  if (noTiny.has(id)) return Promise.resolve(null)
  if (!asked.size) setTimeout(() => void askTiny(), 20)
  return new Promise((done) => asked.set(id, done))
}
async function askTiny() {
  const all = nearestFirst([...asked].map(([id, done]) => ({ id, done })))
  asked = new Map()
  for (let i = 0; i < all.length; i += AT_ONCE_OF[64]) {
    const some = all.slice(i, i + AT_ONCE_OF[64])
    const res = await ask('/media/previews?size=64', jsonBody(some.map(({ id }) => id)))
    const found = new Map(res.ok ? unpack(await res.arrayBuffer()).map(({ id, type, data }) => [id, new Blob([data], { type })]) : [])
    for (const { id, done } of some) {
      // everybody was asked
      if (res.ok && !res.headers.has('x-kind') && !found.has(id)) noTiny.add(id)
      done(found.get(id) ?? null)
    }
  }
}

/*
 * The library of photos and files on this page (what it is: media.ts, the server: src/server/media.ts).
 *
 * - Everything is asked from the server of this browser (src/browser), which has it or gets it from
 *   the cloud. Documents and the newest photos are in memory here; older photos only while something
 *   shows them (`want`, `mediaOf`), found by the server (mediaFar.ts). A small library is here as a whole.
 * - Changes and new files show at once and are handed to that server right away. From there they go
 *   to the cloud as soon as it can be reached (src/server/peers.ts), also after the app was closed.
 * - Previews are loaded when they are shown, and those that probably come next (mediaSoon.ts). The
 *   whole file comes when somebody zooms in or downloads it. What stays here: src/browser/keep.ts.
 * - All previews are made here, by the device that adds a file, and sent along with it.
 */

/** bigger documents are not kept for offline */
export const KEEP_FILE = 50_000_000
/** all pictures of laid maps together */
export const KEEP_SHEETS = 400_000_000
