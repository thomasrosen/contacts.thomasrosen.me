import type { ObjectDetector } from '@mediapipe/tasks-vision'
import model from '@/assets/head.onnx?url'
import { ort, startOnce } from './faceOrt'

/*
 * Whether there really is a head where one was found. The pose of a body (faces.worker.ts) always
 * finds one, also on a hand, a jacket or an ice cream, and says it is sure. So every spot is looked
 * at twice more: by a small model that only knows heads, from all sides, and others (head.onnx, made
 * by scripts/head-check.py), and by the one that finds people, which has to see somebody there again
 * when it only gets the head and what is around it. Runs in the worker of faces.ts.
 *
 * Measured on 845 photos of Open Images it was not made with, sorted by eye: of 111 wrong spots 16 are
 * left. Clear faces are not checked (CLEAR in faces.worker.ts), of less clear ones 97 in 100 stay, and
 * three in four heads without a face; half of the others are tiny or blurred.
 */

const start = startOnce(model)

/** In pixels of the picture. */
type Spot = { x: number; y: number; r: number }

/** The spot in the middle of a square, `wide` times as big as the head. */
function around(bitmap: ImageBitmap, { x, y, r }: Spot, wide: number, size: number) {
  const canvas = new OffscreenCanvas(size, size), ctx = canvas.getContext('2d', { willReadFrequently: true })!, k = size / (r * 2 * wide)
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, size, size)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, size / 2 - x * k, size / 2 - y * k, bitmap.width * k, bitmap.height * k)
  return { canvas, ctx }
}

const SIDE = 64

/** How much it looks like a head: above 0 more than not. */
async function headLike(rgba: Uint8ClampedArray) {
  const n = SIDE * SIDE, input = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[c * n + i] = rgba[i * 4 + c] / 255
  const s = await start(), out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIDE, SIDE]) })
  return (out[s.outputNames[0]].data as Float32Array)[0]
}

/** How much of what is to be seen in the middle is smaller than a fifth of the head, 0 to 1: nearly nothing where it is only a blur. */
export function detail(rgba: Uint8ClampedArray) {
  // the middle 40 px in fields of 5
  const from = 12, field = 5, fields = 8, grey: number[][] = Array.from({ length: fields * fields }, () => [])
  for (let y = 0; y < field * fields; y++)
    for (let x = 0; x < field * fields; x++) {
      const i = ((y + from) * SIDE + x + from) * 4
      grey[Math.floor(y / field) * fields + Math.floor(x / field)].push((rgba[i] + rgba[i + 1] + rgba[i + 2]) / 3)
    }
  const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length
  const spread = (l: number[], m = mean(l)) => mean(l.map((v) => (v - m) ** 2))
  // a dark picture has noise, which is no detail
  return Math.sqrt(mean(grey.map((l) => spread(l)))) / (Math.sqrt(spread(grey.flat())) + 5)
}

/** Does the model for people see somebody in the middle? 0 to 1. */
function somebody(canvas: OffscreenCanvas, people: ObjectDetector) {
  const mid = canvas.width / 2
  const on = people.detect(canvas).detections.filter(({ boundingBox: b }) => b && b.originX < mid && b.originX + b.width > mid && b.originY < mid && b.originY + b.height > mid)
  return Math.max(0, ...on.map((d) => d.categories[0]?.score ?? 0))
}

/** So much somebody seen there by the model for people counts beside how much it looks like a head. */
const SOMEBODY = 5
/** So much both have to be together: less where a face was seen too, which already says something. */
const ENOUGH = 3.3, ENOUGH_FACE = 2.5
/** Smaller ones (radius in px) or ones without any detail are nobody who could be told by it. */
const SMALL = 12, BLUR = 0.18

/** `guessed`: no face was seen there, only a body. */
export async function isHead(bitmap: ImageBitmap, spot: Spot, people: ObjectDetector, guessed: boolean): Promise<boolean> {
  if (guessed && spot.r < SMALL) return false
  const { data } = around(bitmap, spot, 1.25, SIDE).ctx.getImageData(0, 0, SIDE, SIDE)
  if (guessed && detail(data) < BLUR) return false
  return (await headLike(data)) + SOMEBODY * somebody(around(bitmap, spot, 3, 384).canvas, people) >= (guessed ? ENOUGH : ENOUGH_FACE)
}
