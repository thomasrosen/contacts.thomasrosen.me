import type { FaceDetector } from '@mediapipe/tasks-vision'
import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import model from '@/assets/who.onnx?url'
import type { Circle } from './media'

/*
 * What a face looks like, as 128 numbers: those of the same person are close to each other
 * (faceMatch.ts compares them). Model: SFace from the OpenCV zoo (Apache 2.0). Runs in the
 * worker of faces.ts.
 */

ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = { wasm }
ort.env.logLevel = 'error'

let session: Promise<ort.InferenceSession> | null = null
const start = () =>
  (session ??= ort.InferenceSession.create(model, { executionProviders: ['wasm'], logSeverityLevel: 3 }).catch((err) => {
    session = null
    throw err
  }))

type Point = { x: number; y: number }
/** Where the eyes, the nose and the middle of the mouth have to be in the 112 px the model sees. */
const PLACES: Point[] = [{ x: 38.29, y: 51.7 }, { x: 73.53, y: 51.5 }, { x: 56.03, y: 71.74 }, { x: 56.14, y: 92.28 }]
const SIZE = 112
const CROP = 320

/** Turns and scales `from` onto `to` as well as possible: x' = ax - by + c, y' = bx + ay + d. */
function onto(from: Point[], to: Point[]) {
  const mean = (l: Point[]) => ({ x: l.reduce((s, p) => s + p.x, 0) / l.length, y: l.reduce((s, p) => s + p.y, 0) / l.length })
  const f = mean(from), t = mean(to)
  let a = 0, b = 0, n = 0
  from.forEach((p, i) => {
    const x = p.x - f.x, y = p.y - f.y, u = to[i].x - t.x, v = to[i].y - t.y
    a += x * u + y * v
    b += x * v - y * u
    n += x * x + y * y
  })
  a /= n
  b /= n
  return { a, b, c: t.x - a * f.x + b * f.y, d: t.y - b * f.x - a * f.y }
}

/** null: no face to be seen there (from behind, too small). */
export async function facePrint(bitmap: ImageBitmap, { x, y, r }: Circle, faces: FaceDetector): Promise<Float32Array | null> {
  const { width: W, height: H } = bitmap
  const cx = (x / 100) * W, cy = (y / 100) * H, radius = (r / 100) * W
  // too few pixels say nothing about who it is
  if (radius < 14) return null
  const crop = new OffscreenCanvas(CROP, CROP), ctx = crop.getContext('2d')!
  const side = radius * 3.2, k = CROP / side
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, CROP, CROP)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (side / 2 - cx) * k, (side / 2 - cy) * k, W * k, H * k)
  const mid = CROP / 2
  const [face] = faces
    .detect(crop)
    .detections.flatMap(({ boundingBox: b, keypoints }) => (b && keypoints.length >= 4 ? [{ points: keypoints, off: Math.hypot(b.originX + b.width / 2 - mid, b.originY + b.height / 2 - mid) }] : []))
    .filter((f) => f.off < radius * k * 0.7)
    .sort((a, b) => a.off - b.off)
  if (!face) return null
  const { a, b, c, d } = onto(face.points.slice(0, 4).map((p) => ({ x: p.x * CROP, y: p.y * CROP })), PLACES)
  const small = new OffscreenCanvas(SIZE, SIZE), out = small.getContext('2d', { willReadFrequently: true })!
  out.imageSmoothingQuality = 'high'
  out.setTransform(a, b, -b, a, c, d)
  out.drawImage(crop, 0, 0)
  const { data } = out.getImageData(0, 0, SIZE, SIZE)
  // the face and its mirror image: together they say more
  const n = SIZE * SIZE, s = await start(), sum = new Float32Array(128)
  for (const mirrored of [false, true]) {
    const input = new Float32Array(3 * n)
    for (let row = 0; row < SIZE; row++)
      for (let col = 0; col < SIZE; col++) {
        const from = (row * SIZE + (mirrored ? SIZE - 1 - col : col)) * 4, to = row * SIZE + col
        input[to] = data[from + 2]
        input[n + to] = data[from + 1]
        input[2 * n + to] = data[from]
      }
    const result = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) })
    const print = unit(result[s.outputNames[0]].data as Float32Array)
    for (let i = 0; i < 128; i++) sum[i] += print[i]
  }
  return unit(sum)
}
function unit(v: Float32Array) {
  const len = Math.hypot(...v) || 1
  return v.map((x) => x / len)
}
