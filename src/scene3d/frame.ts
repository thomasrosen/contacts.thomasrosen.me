import type { Frame } from 'splat.js'
import type { Photo } from './photos'

/** Where the photo is in its picture, as parts of width and height. */
export type Inset = { x: number; y: number; w: number; h: number }
export type Framed = { source: Blob; name: string; exif?: { f35: number }; inset?: Inset }

/** The diagonal of 35 mm film. */
const FILM = 43.27
/** splat.js looks at 960 pixels to find the cameras. */
const LOOKED_AT = 960
const LONGEST = 2400

const middle = (numbers: number[]) => numbers.toSorted((a, b) => a - b)[numbers.length >> 1]

/**
 * splat.js takes all pictures to be from one camera: the same size, the same lens. Upright and wide
 * photos or several cameras are therefore put in the middle of pictures that are alike, each as
 * large as its lens saw it. What is around a photo is left out later (see leaveOut).
 */
export async function alike(photos: Photo[], onProgress: (done: number) => void): Promise<Framed[]> {
  const known = photos.flatMap((p) => p.lens ?? []), usual = known.length ? middle(known) : 28
  // how much each photo sees: width and height at distance 1
  const seen = photos.map(({ w, h, lens = usual }) => {
    const f = (lens * Math.hypot(w, h)) / FILM
    return { f, w: w / f, h: h / f }
  })
  const shape = ({ w, h }: Photo) => [w, h].map((side) => Math.round((LOOKED_AT * side) / Math.max(w, h))).join()
  if (photos.every((p, i) => shape(p) === shape(photos[0]) && Math.abs(seen[i].w / seen[0].w - 1) < 0.05)) return photos.map((p) => ({ source: p.file, name: p.id }))

  // a single very wide photo would make all others tiny: it is cut instead
  const reach = (side: 'w' | 'h') => Math.min(Math.max(...seen.map((s) => s[side])), 1.4 * middle(seen.map((s) => s[side])))
  const wide = reach('w'), high = reach('h'), scale = Math.min(LONGEST / Math.max(wide, high), Math.max(...seen.map((s) => s.f)))
  const canvas = new OffscreenCanvas(Math.round(wide * scale), Math.round(high * scale)), { width, height } = canvas
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.imageSmoothingQuality = 'high'
  const framed: Framed[] = []
  for (const [i, p] of photos.entries()) {
    const bitmap = await createImageBitmap(p.file)
    const w = Math.round(seen[i].w * scale), h = Math.round(seen[i].h * scale), x = Math.round((width - w) / 2), y = Math.round((height - h) / 2)
    // the border goes on outwards: a hard edge would be taken for something in the scene
    if (x > 0) {
      ctx.drawImage(bitmap, 0, 0, 1, p.h, 0, y, x, h)
      ctx.drawImage(bitmap, p.w - 1, 0, 1, p.h, x + w, y, width - x - w, h)
    }
    ctx.drawImage(bitmap, x, y, w, h)
    bitmap.close()
    if (y > 0) {
      ctx.drawImage(canvas, 0, y, width, 1, 0, 0, width, y)
      ctx.drawImage(canvas, 0, y + h - 1, width, 1, 0, y + h, width, height - y - h)
    }
    framed.push({
      source: await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 }),
      name: p.id,
      exif: known.length >= 0.6 * photos.length ? { f35: (scale * FILM) / Math.hypot(width, height) } : undefined,
      inset: { x: x / width, y: y / height, w: w / width, h: h / height },
    })
    onProgress(i + 1)
  }
  return framed
}

/** What is around a photo in its picture is no part of the scene: transparent pixels are not looked at. */
export function leaveOut(frames: Frame[], framed: Framed[]) {
  const insets = new Map(framed.map((f) => [f.name, f.inset]))
  for (const { name, tw, th, rgba } of frames) {
    const inset = insets.get(name)
    if (!inset || !rgba) continue
    // one pixel less all around, there the photo is already mixed with its border
    const left = Math.ceil(inset.x * tw) + 1, right = Math.floor((inset.x + inset.w) * tw) - 1, top = Math.ceil(inset.y * th) + 1, bottom = Math.floor((inset.y + inset.h) * th) - 1
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) if (x < left || x >= right || y < top || y >= bottom) rgba[(y * tw + x) * 4 + 3] = 0
  }
}
