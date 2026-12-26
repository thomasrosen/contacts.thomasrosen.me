import { tr } from '@/i18n'
import { focalPxFrom35, type Frame, type Pose, type Session } from 'splat.js'
import { findFixed, without, type Fixed } from './fixed'
import type { Photo } from './photos'

/** Where the photo is in its picture, as parts of width and height. */
export type Inset = { x: number; y: number; w: number; h: number }
export type Framed = { source: Blob; name: string; exif?: { f35: number }; pose?: Pose; inset?: Inset; holes?: Fixed['holes'] }

/** What photos were taken with that do not say so themselves. */
export const LENSES = [
  { value: 'auto', label: tr('scene.automatic') },
  { value: 'street', label: tr('scene.street-view') },
  { value: '13', label: tr('scene.phone-05') },
  { value: '26', label: tr('scene.phone-1') },
  { value: '52', label: tr('scene.phone-2') },
] as const
export type Lens = (typeof LENSES)[number]['value']

/** The diagonal of 35 mm film. */
const FILM = 43.27
/** Street View shows 75° from bottom to top unless somebody zooms, however wide the window is. */
const STREET = 0.5 / Math.tan((37.5 * Math.PI) / 180)
/** splat.js looks at 960 pixels to find the cameras. */
const LOOKED_AT = 960
const LONGEST = 2400

const middle = (numbers: number[]) => numbers.toSorted((a, b) => a - b)[numbers.length >> 1]

/**
 * splat.js takes all pictures to be from one camera: the same size, the same lens. Upright and wide
 * photos or several cameras are therefore put in the middle of pictures that are alike, each as
 * large as its lens saw it. What is around a photo is left out later (see leaveOut). Bars and
 * buttons that are on all pictures go first: they would be the best match of any two photos.
 * `exact`: the lens is known to the last digit and must not be adjusted.
 */
export async function alike(photos: Photo[], lens: Lens, onProgress: (done: number) => void): Promise<{ framed: Framed[]; exact: boolean }> {
  const found = await findFixed(photos), known = photos.flatMap((p) => p.lens ?? [])
  // pictures of a screen do not name a lens and have bars: the most likely place to take many from
  const street = lens === 'street' || (lens === 'auto' && !known.length && !!found && !photos.some((p) => p.video))
  const chosen = Number(lens) || undefined
  const parts = photos.map((p) => {
    const fixed = found && p.w === found.w && p.h === found.h ? found.fixed : undefined, { w, h } = fixed?.box ?? p
    const mm = p.lens ?? (street ? undefined : chosen), f = mm ? (mm * Math.hypot(p.w, p.h)) / FILM : street ? STREET * h : undefined
    return { fixed, w, h, lens: f && (f * FILM) / Math.hypot(w, h) }
  })
  const exact = street && !known.length, lenses = parts.flatMap((p) => p.lens ?? []), usual = lenses.length ? middle(lenses) : 28
  const file = (i: number) => (parts[i].fixed ? without(parts[i].fixed!, photos[i].file) : photos[i].file)
  // how much each photo sees: width and height at distance 1
  const seen = parts.map(({ w, h, lens = usual }) => {
    const f = (lens * Math.hypot(w, h)) / FILM
    return { f, w: w / f, h: h / f }
  })
  const shape = ({ w, h }: { w: number; h: number }) => [w, h].map((side) => Math.round((LOOKED_AT * side) / Math.max(w, h))).join()
  const framed: Framed[] = []
  if (parts.every((p, i) => shape(p) === shape(parts[0]) && Math.abs(seen[i].w / seen[0].w - 1) < 0.05)) {
    // where the camera of one video went; two videos know nothing of each other
    const followed = new Set(photos.map((p) => p.video)).size === 1 && !found
    for (const [i, { id: name, pose }] of photos.entries()) {
      const { lens, fixed } = parts[i]
      framed.push({ source: await file(i), name, exif: lens ? { f35: lens } : undefined, pose: followed ? pose : undefined, holes: fixed?.holes })
      if (found) onProgress(i + 1)
    }
    return { framed, exact }
  }

  // a single very wide photo would make all others tiny: it is cut instead
  const reach = (side: 'w' | 'h') => Math.min(Math.max(...seen.map((s) => s[side])), 1.4 * middle(seen.map((s) => s[side])))
  const wide = reach('w'), high = reach('h'), scale = Math.min(LONGEST / Math.max(wide, high), Math.max(...seen.map((s) => s.f)))
  const canvas = new OffscreenCanvas(Math.round(wide * scale), Math.round(high * scale)), { width, height } = canvas
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.imageSmoothingQuality = 'high'
  for (const [i, p] of parts.entries()) {
    const bitmap = await createImageBitmap(await file(i))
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
      name: photos[i].id,
      exif: lenses.length >= 0.6 * photos.length ? { f35: (scale * FILM) / Math.hypot(width, height) } : undefined,
      inset: { x: x / width, y: y / height, w: w / width, h: h / height },
      holes: p.fixed?.holes,
    })
    onProgress(i + 1)
  }
  return { framed, exact }
}

/** splat.js can only leave something out while it has the pictures at hand. */
export const hasGaps = (framed: Framed[]) => framed.some((f) => f.inset || f.holes)

/** What is around a photo in its picture, or covers it, is no part of the scene: transparent pixels are not looked at. */
export function leaveOut(frames: Frame[], framed: Framed[]) {
  const pictures = new Map(framed.map((f) => [f.name, f]))
  for (const { name, tw, th, rgba } of frames) {
    const { inset, holes } = pictures.get(name) ?? {}
    if (!rgba) continue
    if (inset) {
      // one pixel less all around, there the photo is already mixed with its border
      const left = Math.ceil(inset.x * tw) + 1, right = Math.floor((inset.x + inset.w) * tw) - 1, top = Math.ceil(inset.y * th) + 1, bottom = Math.floor((inset.y + inset.h) * th) - 1
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) if (x < left || x >= right || y < top || y >= bottom) rgba[(y * tw + x) * 4 + 3] = 0
    }
    if (!holes) continue
    const { x: left, y: top, w, h } = inset ?? { x: 0, y: 0, w: 1, h: 1 }
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
      const u = Math.floor((((x + 0.5) / tw - left) / w) * holes.w), v = Math.floor((((y + 0.5) / th - top) / h) * holes.h)
      if (u >= 0 && v >= 0 && u < holes.w && v < holes.h && holes.mask[v * holes.w + u]) rgba[(y * tw + x) * 4 + 3] = 0
    }
  }
}

/** What is known of the cameras before they are looked for, in the words of splat.js. */
export function knownOf({ frames }: Session, exact: boolean) {
  const lenses = frames.flatMap((f) => f.exif?.f35 || []).toSorted((a, b) => a - b), [first] = frames
  if (lenses.length < Math.max(2, 0.6 * frames.length) || lenses[lenses.length - 1] / lenses[0] > 1.1) return {}
  const focal = focalPxFrom35(lenses[lenses.length >> 1], first.fw, first.fh)
  return exact ? { focalPx: focal, lockIntrinsics: true } : { focalPrior: focal }
}
