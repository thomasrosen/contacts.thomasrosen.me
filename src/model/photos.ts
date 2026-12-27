/**
 * Profile pictures: a small square cut out of a picture in the library (see profilePhoto.ts), so
 * lists, graph and map have every face offline and the iPhone gets it as the contact's photo.
 *
 * - Resized in the browser to 512×512 (around the spot marked in the picture, else its middle) and encoded as WebP (JPEG fallback) with a size
 *   budget of ~45 KB. 10,000 photos ≈ 350–450 MB, well inside the 1 GB of the Durable Object.
 * - Stored on the server by id (immutable), referenced from the Y.Doc.
 * - Cached locally in Cache Storage, so they are available offline. Uploads made offline wait in the
 *   cache and a pending list until the server is reachable again.
 */
import { cropSquare, type Shape } from './media'
import { ROOM } from './room'
import { reasonOf, request } from './transfer'

export const CACHE = 'contact-photos-v1'
const PENDING_KEY = 'pendingPhotos'
const SIZE = 512
const BUDGET = 45_000

let accessKey = ''
export const setPhotoKey = (key: string) => {
  accessKey = key
}

const serverUrl = (id: string) => `/parties/address-book/${ROOM}/photos/${id}?key=${encodeURIComponent(accessKey)}`
/** Cache key without the password, so a changed password doesn't invalidate the cache. */
const cacheKey = (id: string) => `/photo-cache/${id}`

const objectUrls = new Map<string, string>()
const listeners = new Set<() => void>()
export const onPhotosChanged = (f: () => void) => {
  listeners.add(f)
  return () => listeners.delete(f)
}
const notify = () => listeners.forEach((f) => f())

function encode(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality))
}

/** Square crop, 512 px, smallest quality that stays within the byte budget. `around`: a spot in percent of the picture. */
export async function resizePhoto(file: Blob, around?: Shape): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const { width: w, height: h } = bitmap
  const { x, y, side } = around ? cropSquare(around, w, h) : { x: (w - Math.min(w, h)) / 2, y: (h - Math.min(w, h)) / 2, side: Math.min(w, h) }
  const size = Math.max(1, Math.round(Math.min(SIZE, side)))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, x, y, side, side, 0, 0, size, size)
  bitmap.close()

  const probe = await encode(canvas, 'image/webp', 0.8)
  const type = probe?.type === 'image/webp' ? 'image/webp' : 'image/jpeg'
  let best: Blob | null = null
  for (const q of [0.82, 0.74, 0.66, 0.58, 0.5]) {
    best = await encode(canvas, type, q)
    if (best && best.size <= BUDGET) break
  }
  return best!
}

async function cachePut(id: string, blob: Blob) {
  const cache = await caches.open(CACHE)
  await cache.put(cacheKey(id), new Response(blob, { headers: { 'content-type': blob.type } }))
}

const pending = (): string[] => JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]')
const setPending = (ids: string[]) => localStorage.setItem(PENDING_KEY, JSON.stringify(ids))
export const pendingPhotoIds = () => pending()
export const hasPendingPhotos = () => pending().length > 0

/** Save locally right away, upload in the background (retried when back online). */
export async function storePhoto(id: string, blob: Blob) {
  await cachePut(id, blob)
  objectUrls.set(id, URL.createObjectURL(blob))
  notify()
  setPending([...new Set([...pending(), id])])
  void flushPendingPhotos()
}

let fault = ''
/** Why they are not on the server yet, '' when nothing went wrong. */
export const photoFault = () => (hasPendingPhotos() ? fault : '')

let flushing = false
let timer: ReturnType<typeof setTimeout> | undefined
export async function flushPendingPhotos() {
  if (flushing || !hasPendingPhotos()) return
  flushing = true
  clearTimeout(timer)
  fault = ''
  try {
    const cache = await caches.open(CACHE)
    for (const id of pending()) {
      const res = await cache.match(cacheKey(id))
      if (!res) {
        setPending(pending().filter((x) => x !== id))
        continue
      }
      const blob = await res.blob()
      try {
        await request(serverUrl(id), { method: 'PUT', body: blob, headers: { 'content-type': blob.type } })
        setPending(pending().filter((x) => x !== id))
      } catch (err) {
        fault = reasonOf(err)
        // no connection: the others would not get through either
        if (!(err as { status?: number }).status) break
      }
    }
  } finally {
    flushing = false
    if (hasPendingPhotos()) timer = setTimeout(() => void flushPendingPhotos(), 60_000)
    notify()
  }
}

const inflight = new Map<string, Promise<string | null>>()

/** Object URL for a photo: from the local cache, else downloaded once and cached. */
export function photoSrc(id: string): Promise<string | null> {
  const known = objectUrls.get(id)
  if (known) return Promise.resolve(known)
  let p = inflight.get(id)
  if (!p) {
    p = (async () => {
      const cache = await caches.open(CACHE)
      let res = await cache.match(cacheKey(id))
      if (!res) {
        try {
          const net = await fetch(serverUrl(id))
          if (!net.ok) return null
          await cache.put(cacheKey(id), net.clone())
          res = net
        } catch {
          return null
        }
      }
      const url = URL.createObjectURL(await res.blob())
      objectUrls.set(id, url)
      return url
    })().finally(() => inflight.delete(id))
    inflight.set(id, p)
  }
  return p
}

export const cachedPhotoSrc = (id: string) => objectUrls.get(id)

/** Download all given photos that are not cached yet, so they are there offline. */
export async function prefetchPhotos(ids: string[]) {
  for (const id of ids) {
    if (objectUrls.has(id)) continue
    const src = await photoSrc(id)
    if (src) notify()
  }
}

/** How much the profile pictures take on this device. */
export async function photoCacheBytes() {
  let bytes = 0
  if (await caches.has(CACHE)) for (const res of await (await caches.open(CACHE)).matchAll()) bytes += (await res.blob()).size
  return bytes
}

export async function clearPhotoCache() {
  await caches.delete(CACHE)
  localStorage.removeItem(PENDING_KEY)
  objectUrls.clear()
}
