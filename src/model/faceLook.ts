import type { FaceLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision'
import type { Circle } from './media'

/*
 * How well a face shows who somebody is, from 0 to 100: seen from the front, friendly, eyes open,
 * well lit, sharp and big enough, better without sunglasses. Only this number is kept. Runs in the
 * worker of faces.ts. Says nothing about the person: brightness is only compared within the face.
 */

const CROP = 320
const clamp = (v: number) => Math.min(Math.max(v, 0), 1)

/** Of the 478 points of the model: around the eyes with the brows, the cheeks and forehead, the outline. */
const EYES = [[33, 133, 159, 145], [362, 263, 386, 374]]
const SKIN = [50, 280, 101, 330, 151, 9, 205, 425]
const [LEFT, RIGHT, TOP, BOTTOM] = [234, 454, 10, 152]

/** Brightness (0–255) in a box around points: the middle and how much it varies. */
function light(grey: Float32Array, x0: number, y0: number, x1: number, y1: number) {
  let n = 0, sum = 0, squares = 0
  for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(CROP - 1, y1); y++)
    for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(CROP - 1, x1); x++) {
      const v = grey[y * CROP + x]
      n++
      sum += v
      squares += v * v
    }
  const mean = n ? sum / n : 0
  return { mean, spread: Math.sqrt(Math.max(0, n ? squares / n - mean * mean : 0)) }
}

export type Look = { q: number; front: number; smile: number; eyes: number; lit: number; sharp: number; size: number; shades: number }

/** q 0: somebody is there, but no face to be seen (a mask, from behind, far away). */
export function faceLook(bitmap: ImageBitmap, { x, y, r }: Circle, model: FaceLandmarker): Look {
  const none: Look = { q: 0, front: 0, smile: 0, eyes: 0, lit: 0, sharp: 0, size: 0, shades: 0 }
  const { width: W, height: H } = bitmap
  const cx = (x / 100) * W, cy = (y / 100) * H, radius = (r / 100) * W
  if (radius < 10) return none
  const crop = new OffscreenCanvas(CROP, CROP), ctx = crop.getContext('2d', { willReadFrequently: true })!
  const side = radius * 3, k = CROP / side
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, CROP, CROP)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (side / 2 - cx) * k, (side / 2 - cy) * k, W * k, H * k)
  const found = model.detect(crop), mid = CROP / 2
  const at = (p: NormalizedLandmark) => ({ x: p.x * CROP, y: p.y * CROP })
  let i = -1, best = radius * k * 0.7
  found.faceLandmarks.forEach((marks, n) => {
    const a = at(marks[LEFT]), b = at(marks[RIGHT]), off = Math.hypot((a.x + b.x) / 2 - mid, (a.y + b.y) / 2 - mid)
    if (off < best) [i, best] = [n, off]
  })
  if (i < 0) return none
  const marks = found.faceLandmarks[i], shape = Object.fromEntries((found.faceBlendshapes[i]?.categories ?? []).map((c) => [c.categoryName, c.score]))
  const two = (name: string) => ((shape[`${name}Left`] ?? 0) + (shape[`${name}Right`] ?? 0)) / 2

  // the third row of the turn: where the face looks to
  const m = found.facialTransformationMatrixes[i]?.data ?? []
  const yaw = Math.abs(Math.atan2(m[8] ?? 0, m[10] ?? 1)) * 57.3, pitch = Math.abs(Math.asin(Math.min(1, Math.max(-1, m[9] ?? 0)))) * 57.3
  // lying down or a tilted head
  const roll = Math.abs(Math.atan2(marks[263].y - marks[33].y, marks[263].x - marks[33].x)) * 57.3
  const front = clamp(1 - Math.max(0, yaw - 8) / 40) * clamp(1 - Math.max(0, pitch - 12) / 40) * clamp(1 - Math.max(0, roll - 20) / 90)

  const { data } = ctx.getImageData(0, 0, CROP, CROP), grey = new Float32Array(CROP * CROP)
  for (let p = 0; p < grey.length; p++) grey[p] = data[p * 4] * 0.299 + data[p * 4 + 1] * 0.587 + data[p * 4 + 2] * 0.114
  const xs = marks.map((p) => p.x * CROP), ys = marks.map((p) => p.y * CROP)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)

  // too dark or burnt out to see anything, and how strong the edges are for the contrast there is
  let n = 0, lost = 0, edges = 0
  for (let v = Math.max(1, Math.round(y0)); v < Math.min(CROP - 1, y1); v++)
    for (let u = Math.max(1, Math.round(x0)); u < Math.min(CROP - 1, x1); u++) {
      const p = v * CROP + u, g = grey[p]
      n++
      if (g < 16 || g > 248) lost++
      edges += (4 * g - grey[p - 1] - grey[p + 1] - grey[p - CROP] - grey[p + CROP]) ** 2
    }
  const face = light(grey, x0, y0, x1, y1)
  const lit = n ? clamp(1 - (lost / n) * 3) * clamp((face.mean - 12) / 30) * clamp(face.spread / 22) : 0
  const sharp = n ? clamp((Math.sqrt(edges / n) / (face.spread + 6)) * 5) : 0

  // sunglasses: both eyes much darker than the skin around them, with little to be seen in them
  const reach = (x1 - x0) * 0.04
  const skin = SKIN.map((p) => { const a = at(marks[p]); return light(grey, a.x - reach, a.y - reach, a.x + reach, a.y + reach).mean }).sort((a, b) => a - b)[SKIN.length / 2]
  const dark = EYES.map((eye) => {
    const p = eye.map((e) => at(marks[e])), ex = p.map((q) => q.x), ey = p.map((q) => q.y), pad = (y1 - y0) * 0.03
    const box = light(grey, Math.min(...ex), Math.min(...ey) - pad, Math.max(...ex), Math.max(...ey) + pad)
    return clamp((0.55 - box.mean / Math.max(skin, 1)) / 0.2) * clamp((36 - box.spread) / 12)
  })
  const shades = Math.min(...dark)
  // shouting pulls the mouth wide too, but the brows go down
  // nothing of the eyes can be known behind them
  const eyes = shades > 0.5 ? 0.7 : clamp(1.3 - two('eyeBlink') * 1.4), smile = clamp(two('mouthSmile') * 1.4) * (1 - 0.7 * clamp(two('browDown') * 1.3 - 0.2)) * (1 - 0.5 * clamp(((shape.jawOpen ?? 0) - 0.45) / 0.3))
  // in the original, not the crop
  const size = clamp((Math.hypot(xs[LEFT] - xs[RIGHT], ys[LEFT] - ys[RIGHT]) / k - 25) / 150 + (Math.hypot(xs[TOP] - xs[BOTTOM], ys[TOP] - ys[BOTTOM]) / k - 35) / 1500)
  const q = (34 * front + 20 * smile + 18 * lit + 16 * sharp + 12 * eyes) * (0.45 + 0.55 * size) - 10 * shades
  return { q: Math.round(Math.min(100, Math.max(1, q))), front, smile, eyes, lit, sharp, size, shades }
}
