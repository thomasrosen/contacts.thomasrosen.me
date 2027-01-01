import type { FaceDetector, FaceLandmarker, ObjectDetector, PoseLandmarker } from '@mediapipe/tasks-vision'
import type { Look } from './faceLook'
import { roundShape, type Circle, type Face } from './media'

/*
 * Looks for heads in a picture, beside the page (faces.ts asks for it), with small models of
 * MediaPipe. Faces come from BlazeFace; whoever has none (seen from the side or from behind) is
 * found as a whole person (EfficientDet), and the head by the pose of the body (BlazePose). That
 * one finds a head on anything, so whatever is not clearly a face is checked (headCheck.ts). The
 * version of the package is pinned: later ones report their use to Google.
 */

type Models = { faces: FaceDetector; people: ObjectDetector; /** only when somebody has no face */ pose: () => Promise<PoseLandmarker>; /** only for how good faces look */ looks: () => Promise<FaceLandmarker> }
let loading: Promise<Models> | null = null
const models = () =>
  (loading ??= (async () => {
    const [vision, loader, binary, face, person] = await Promise.all([
      import('@mediapipe/tasks-vision'),
      import('@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'),
      import('@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'),
      import('@/assets/face.tflite?url'),
      import('@/assets/person.tflite?url'),
    ])
    const { default: factory } = (await import(/* @vite-ignore */ loader.default)) as { default: unknown }
    // taken away again by each model that starts, so one after the other
    const files = () => {
      Object.assign(self, { ModuleFactory: factory })
      return { wasmLoaderPath: '', wasmBinaryPath: binary.default }
    }
    const base = (modelAssetPath: string) => ({ baseOptions: { modelAssetPath, delegate: 'CPU' as const }, runningMode: 'IMAGE' as const })
    let pose: Promise<PoseLandmarker> | null = null, looks: Promise<FaceLandmarker> | null = null
    return {
      faces: await vision.FaceDetector.createFromOptions(files(), { ...base(face.default), minDetectionConfidence: 0.55 }),
      people: await vision.ObjectDetector.createFromOptions(files(), { ...base(person.default), scoreThreshold: 0.35, categoryAllowlist: ['person'], maxResults: 30 }),
      pose: () =>
        (pose ??= import('@/assets/pose.task?url')
          .then((model) => vision.PoseLandmarker.createFromOptions(files(), { ...base(model.default), numPoses: 2, minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3 }))
          .catch((err) => {
            pose = null
            throw err
          })),
      looks: () =>
        (looks ??= import('@/assets/looks.task?url')
          .then((model) => vision.FaceLandmarker.createFromOptions(files(), { ...base(model.default), numFaces: 3, minFaceDetectionConfidence: 0.4, minFacePresenceConfidence: 0.4, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true }))
          .catch((err) => {
            looks = null
            throw err
          })),
    }
  })().catch((err) => {
    loading = null
    throw err
  }))

type Box = { x: number; y: number; w: number; h: number; score: number }
/** In pixels of the picture; the whole head, not only the face. */
type Head = { x: number; y: number; r: number }

/** How much of the smaller one lies in the other. */
const shared = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0
}

function drawing(size: number) {
  const canvas = new OffscreenCanvas(size, size)
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! }
}

/** The model sees 128 px: small faces are only found in pieces of the picture, which overlap by half. */
const PIECES = [1, 0.5, 0.3]

function findBoxes(d: FaceDetector, bitmap: ImageBitmap): Box[] {
  const { width: W, height: H } = bitmap
  const { canvas, ctx } = drawing(256)
  const found: Box[] = []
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
      }
  }
  return found.sort((a, b) => b.score - a.score)
}

/** Of faces this sure none was wrong; all others are checked. */
const CLEAR = 0.9

/** Only head and shoulders are to be seen of this person. */
const squat = (p: Box) => p.h < p.w * 1.3
/** The head is above this. */
const headEnd = (p: Box) => p.y + p.h * (squat(p) ? 0.8 : 0.6)

/** The head of somebody whose face was not found, from the pose of the body. */
function headOf(p: Box, pose: PoseLandmarker, bitmap: ImageBitmap, { canvas, ctx }: ReturnType<typeof drawing>): Head | null {
  const { width: W, height: H } = bitmap, size = canvas.width
  let best: (Head & { sure: number }) | null = null
  // all of them, and closer
  for (const part of [1, 0.5]) {
    const h = Math.max(p.h * part, Math.min(p.h, p.w)), side = Math.max(p.w, h) * 1.15
    const left = p.x + p.w / 2 - side / 2, top = p.y - side * 0.07, k = size / side, more = p.w * 0.04
    const x0 = Math.max(0, p.x - more), y0 = Math.max(0, p.y - more), x1 = Math.min(W, p.x + p.w + more), y1 = Math.min(H, p.y + h)
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, size, size)
    // nobody next to them
    ctx.drawImage(bitmap, x0, y0, x1 - x0, y1 - y0, (x0 - left) * k, (y0 - top) * k, (x1 - x0) * k, (y1 - y0) * k)
    for (const marks of pose.detect(canvas).landmarks) {
      const at = marks.map((l) => ({ x: left + l.x * side, y: top + l.y * side }))
      // the first eleven are nose, eyes, ears and mouth, then the shoulders
      const face = at.slice(0, 11), [ear1, ear2] = [at[7], at[8]], [a, b] = [at[11], at[12]]
      const x = face.reduce((sum, l) => sum + l.x, 0) / 11, y = face.reduce((sum, l) => sum + l.y, 0) / 11
      const sure = marks.slice(0, 11).reduce((sum, l) => sum + l.visibility, 0) / 11
      if (x < Math.max(0, p.x) || y < Math.max(0, p.y) || x > Math.min(W, p.x + p.w) || y > Math.min(H, p.y + p.h * 0.5)) continue
      const neck = Math.hypot((a.x + b.x) / 2 - x, (a.y + b.y) / 2 - y)
      const r = Math.min(p.w * 0.5, Math.max(squat(p) ? Math.min(p.w, p.h) * 0.3 : 0, Math.hypot(ear1.x - ear2.x, ear1.y - ear2.y) * 0.75, neck * 0.62, Math.hypot(a.x - b.x, a.y - b.y) * 0.3))
      if (!best || sure > best.sure + 0.1) best = { x, y: y - r * 0.12, r, sure }
    }
  }
  if (best) return best
  // no pose either: on top of the person, unless the picture ends there
  if (p.score < 0.5 || p.y < H * 0.012 || p.h < H * 0.15 || (squat(p) && p.y + p.h < H * 0.97)) return null
  const r = Math.min(p.w * 0.42, p.h * (squat(p) ? 0.45 : 0.1))
  return { x: p.x + p.w / 2, y: p.y + r * 1.05, r }
}

const check = () => import('./headCheck')

async function find(bitmap: ImageBitmap): Promise<Face[]> {
  const { faces, people, pose } = await models()
  const { width: W, height: H } = bitmap
  const boxes = findBoxes(faces, bitmap)
  const seenAs: Box[] = people.detect(bitmap).detections.flatMap(({ boundingBox: b, categories }) => (b ? [{ x: b.originX, y: b.originY, w: b.width, h: b.height, score: categories[0]?.score ?? 0 }] : []))
  // an arm can look like somebody of its own: not if it is in somebody bigger and not sure
  const persons = seenAs.filter((p) => p.score >= 0.6 || !seenAs.some((o) => o.score > p.score && o.w * o.h > p.w * p.h && shared(o, p) > 0.85))
  const heads: Head[] = [], kept: Box[] = []
  for (const b of boxes) {
    if (kept.some((k) => shared(k, b) > 0.35)) continue
    // a wall or a leaf can look like a face: less sure ones need somebody they belong to (and who has no other, see below)
    const x = b.x + b.w / 2, y = b.y + b.h / 2
    if (b.score < 0.85 && !persons.some((p) => p.score >= 0.5 && x > p.x && x < p.x + p.w && y > p.y && y < headEnd(p))) continue
    // the whole head, a little above the middle of the face
    const head = { x, y: b.y + b.h * 0.42, r: Math.max(b.w, b.h) * 0.72 }
    if (b.score < CLEAR && !(await (await check()).isHead(bitmap, head, people, false))) continue
    kept.push(b)
    heads.push(head)
  }
  // whose face is whose: the ones that fit best first
  const pairs = persons.flatMap((p, i) =>
    heads.flatMap((h, j) => (h.x < p.x - p.w * 0.05 || h.x > p.x + p.w * 1.05 || h.y < p.y - p.h * 0.05 || h.y > headEnd(p) ? [] : [{ i, j, off: Math.abs(h.x - p.x - p.w / 2) / p.w + Math.max(0, h.y - h.r - p.y) / p.h }])),
  )
  const seen = new Set<number>(), taken = new Set<number>()
  for (const { i, j } of pairs.sort((a, b) => a.off - b.off)) {
    if (seen.has(i) || taken.has(j)) continue
    seen.add(i)
    taken.add(j)
  }
  // a part of somebody whose face is known (an arm, say) is nobody of their own
  const sure = heads.filter((_, j) => kept[j].score >= 0.85 || taken.has(j))
  const faceless = persons.filter((p, i) => !seen.has(i) && !persons.some((o, j) => seen.has(j) && shared(o, p) > 0.85))
  if (faceless.length) {
    const model = await pose(), sheet = drawing(320)
    for (const p of faceless) {
      const head = headOf(p, model, bitmap, sheet)
      if (head && !sure.some((h) => Math.hypot(h.x - head.x, h.y - head.y) < Math.max(h.r, head.r) * 0.8) && (await (await check()).isHead(bitmap, head, people, true))) sure.push(head)
    }
  }
  return sure.sort((a, b) => a.x - b.x).map((h) => roundShape({ t: 'circle', x: (h.x / W) * 100, y: (h.y / H) * 100, r: (h.r / W) * 100 }))
}

/** `spots`: what the faces there look like, instead of where faces are; `rate`: how good they look. */
export type FaceJob = { n: number; blob: Blob; spots?: Circle[]; rate?: boolean }
export type FaceAnswer = { n: number; faces?: Face[]; prints?: (Float32Array | null)[]; looks?: Look[]; error?: string }

async function prints(bitmap: ImageBitmap, spots: Circle[]) {
  const { facePrint } = await import('./facePrint'), { faces } = await models(), out = []
  for (const s of spots) out.push(await facePrint(bitmap, s, faces))
  return out
}

async function rated(bitmap: ImageBitmap, spots: Circle[]) {
  const { faceLook } = await import('./faceLook'), model = await (await models()).looks()
  return spots.map((s) => faceLook(bitmap, s, model))
}

self.onmessage = async ({ data: { n, blob, spots, rate } }: MessageEvent<FaceJob>) => {
  let answer: FaceAnswer
  try {
    const bitmap = await createImageBitmap(blob)
    try {
      answer = spots && rate ? { n, looks: await rated(bitmap, spots) } : spots ? { n, prints: await prints(bitmap, spots) } : { n, faces: await find(bitmap) }
    } finally {
      bitmap.close()
    }
  } catch (err) {
    answer = { n, error: String(err) }
  }
  self.postMessage(answer)
}
