import type { FaceDetector } from '@mediapipe/tasks-vision'
import type { Circle, Face, Media, MediaLink } from './media'
import { roundShape } from './media'
import { mediaSrc } from './mediaStore'

/*
 * Where faces are in a picture. Found on this device by a small model (MediaPipe BlazeFace), which
 * is only loaded when a picture is looked at closely; no picture is sent anywhere for it. The
 * version of the package is pinned: later ones report their use to Google.
 */

let loading: Promise<FaceDetector> | null = null
const detector = () =>
  (loading ??= (async () => {
    const [{ FaceDetector }, loader, binary, model] = await Promise.all([
      import('@mediapipe/tasks-vision'),
      import('@mediapipe/tasks-vision/vision_wasm_internal.js?url'),
      import('@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'),
      import('@/assets/face.tflite?url'),
    ])
    return FaceDetector.createFromOptions({ wasmLoaderPath: loader.default, wasmBinaryPath: binary.default }, { baseOptions: { modelAssetPath: model.default, delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: 0.55 })
  })().catch((err) => {
    loading = null
    throw err
  }))

type Box = { x: number; y: number; w: number; h: number; score: number }
/** How much of the smaller one lies in the other. */
const shared = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0
}

/** The model sees 128 px: small faces are only found in pieces of the picture, which overlap by half. */
const PIECES = [1, 0.5, 0.3]

async function find(bitmap: ImageBitmap): Promise<Face[]> {
  const d = await detector()
  const { width: W, height: H } = bitmap
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const found: Box[] = []
  let since = performance.now()
  for (const part of PIECES) {
    const side = part === 1 ? Math.max(W, H) : Math.min(W, H) * part
    const steps = (len: number) => (len <= side ? [0] : Array.from({ length: Math.ceil((len - side) / (side / 2)) + 1 }, (_, i, n = Math.ceil((len - side) / (side / 2))) => ((len - side) * i) / n))
    for (const y of steps(H))
      for (const x of steps(W)) {
        ctx.fillStyle = '#808080'
        ctx.fillRect(0, 0, 256, 256)
        const w = Math.min(side, W - x), h = Math.min(side, H - y)
        ctx.drawImage(bitmap, x, y, w, h, 0, 0, (w / side) * 256, (h / side) * 256)
        for (const { boundingBox: b, categories } of d.detect(canvas).detections) {
          if (!b) continue
          // cut off by the edge of the piece: the next one has all of it
          const edge = part !== 1 && ((b.originX < 4 && x > 0) || (b.originY < 4 && y > 0) || (b.originX + b.width > 252 && x + side < W - 1) || (b.originY + b.height > 252 && y + side < H - 1))
          const score = categories[0]?.score ?? 0
          // pieces see many things that only look a little like a face
          if (edge || score < (part === 1 ? 0.55 : 0.7)) continue
          const k = side / 256
          found.push({ x: x + b.originX * k, y: y + b.originY * k, w: b.width * k, h: b.height * k, score })
        }
        if (performance.now() - since > 12) {
          await new Promise((r) => setTimeout(r))
          since = performance.now()
        }
      }
  }
  const kept: Box[] = []
  for (const b of found.sort((a, b) => b.score - a.score)) if (!kept.some((k) => shared(k, b) > 0.35)) kept.push(b)
  // the whole head, a little above the middle of the face
  return kept.sort((a, b) => a.x - b.x).map((b) => roundShape({ t: 'circle', x: ((b.x + b.w / 2) / W) * 100, y: ((b.y + b.h * 0.42) / H) * 100, r: ((Math.max(b.w, b.h) * 0.72) / W) * 100 }))
}

const busy = new Map<string, Promise<Face[] | null>>()
/** Looks for faces in a picture of the library; null when it can't be done now. */
export function findFaces(m: Media): Promise<Face[] | null> {
  let p = busy.get(m.id)
  if (!p) {
    p = (async () => {
      const src = await mediaSrc(m, 1600)
      if (!src) return null
      const bitmap = await createImageBitmap(await (await fetch(src)).blob())
      try {
        return await find(bitmap)
      } finally {
        bitmap.close()
      }
    })()
      .catch((err) => (console.error('faces', err), null))
      .finally(() => busy.delete(m.id))
    busy.set(m.id, p)
  }
  return p
}

/** Whether two circles mean the same head (in a picture of that shape). */
export function sameSpot(a: Circle, b: Circle, m: Pick<Media, 'w' | 'h'>) {
  const flat = (m.h ?? 1) / (m.w ?? 1)
  return Math.hypot(a.x - b.x, (a.y - b.y) * flat) < Math.max(a.r, b.r) * 0.8
}
/** Faces nobody is connected with yet. */
export const openFaces = (m: Media) =>
  (m.props.faces ?? []).map((face, i) => ({ face, i })).filter(({ face }) => !face.off && !m.links.some((l) => l.shape?.t === 'circle' && sameSpot(l.shape, face, m)))

/** One person without a spot and one face without a person: probably the same. */
export function suggestion(m: Media, isPerson: (l: MediaLink) => boolean) {
  const people = m.links.filter((l) => !l.shape && isPerson(l)), faces = openFaces(m).filter(({ face }) => !face.no)
  return people.length === 1 && faces.length === 1 ? { link: people[0], ...faces[0] } : null
}
