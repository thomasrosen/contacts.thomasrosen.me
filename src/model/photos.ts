/**
 * Profile pictures: a small square cut out of a picture in the library (see profilePhoto.ts), so
 * lists, graph and map have every face offline and the iPhone gets it as the contact's photo.
 *
 * - Resized in the browser to 512×512 (around the spot marked in the picture, else its middle) and encoded as WebP (JPEG fallback) with a size
 *   budget of ~45 KB. 10,000 photos ≈ 350–450 MB, well inside the 1 GB of the Durable Object.
 * - Stored on the server by id (immutable), referenced from the Y.Doc. The server of this browser
 *   (src/browser) has each that was shown once, and sends new ones to the cloud when it can.
 */
import { cropSquare, type Shape } from './media'
import { ask, request } from '@/browser/page'

const SIZE = 512
const BUDGET = 45_000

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

/** Shows at once. */
export async function storePhoto(id: string, blob: Blob) {
  objectUrls.set(id, URL.createObjectURL(blob))
  notify()
  await request(`/photos/${id}`, { method: 'PUT', body: blob, headers: { 'content-type': blob.type } })
}

const inflight = new Map<string, Promise<string | null>>()

/** Object URL for a photo. */
export function photoSrc(id: string): Promise<string | null> {
  const known = objectUrls.get(id)
  if (known) return Promise.resolve(known)
  let p = inflight.get(id)
  if (!p) {
    p = (async () => {
      const res = await ask(`/photos/${id}`)
      if (!res.ok) return null
      const url = URL.createObjectURL(await res.blob())
      objectUrls.set(id, url)
      return url
    })().finally(() => inflight.delete(id))
    inflight.set(id, p)
  }
  return p
}

export const cachedPhotoSrc = (id: string) => objectUrls.get(id)

/** Has all given photos brought to this browser, so they are there offline. */
export async function prefetchPhotos(ids: string[]) {
  for (const id of ids) {
    if (objectUrls.has(id)) continue
    const src = await photoSrc(id)
    if (src) notify()
  }
}
