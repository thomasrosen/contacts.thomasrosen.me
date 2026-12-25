import type { FaceAnswer, FaceJob } from './faces.worker'
import { turnOf, type Circle, type Face, type Media } from './media'
import { mediaBlob, mediaOf, patchMedia } from './mediaStore'

/*
 * Where heads are in a picture. Found on this device (faces.worker.ts) and then known to all of
 * them; no picture is sent anywhere for it.
 */

/** Counts up when more is found than before: pictures that were looked at earlier are looked at once more. */
export const FACES_VERSION = 2

/** What was found before and what was said about it: what is no face stays none. */
function withAnswers(m: Media, found: Face[]): Face[] {
  const off = (m.props.faces ?? []).filter((f) => f.off)
  return [...found.filter((f) => !off.some((o) => sameSpot(o, f, m))), ...off]
}
/** Nobody looked for faces yet, or not as well as it goes now. */
export const facesOpen = (m: Media) => !m.props.faces || (m.props.facesBy ?? 1) < FACES_VERSION

// ---------------------------------------------------------------- the worker

/** The models take a lot of memory: gone when nothing was asked for a while. */
const IDLE = 45_000
let worker: Worker | null = null
let count = 0
let idle: ReturnType<typeof setTimeout> | undefined
const asked = new Map<number, { resolve: (a: FaceAnswer) => void; reject: (e: Error) => void }>()

function stop(err?: Error) {
  worker?.terminate()
  worker = null
  for (const { reject } of asked.values()) reject(err ?? new Error('stopped'))
  asked.clear()
}
function start() {
  const w = new Worker(new URL('./faces.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = ({ data }: MessageEvent<FaceAnswer>) => {
    const job = asked.get(data.n)
    asked.delete(data.n)
    if (data.error) job?.reject(new Error(data.error))
    else job?.resolve(data)
    if (!asked.size) idle = setTimeout(() => stop(), IDLE)
  }
  w.onerror = (e) => stop(new Error(e.message))
  return w
}
function ask(blob: Blob, spots?: Circle[], rate?: boolean) {
  clearTimeout(idle)
  worker ??= start()
  return new Promise<FaceAnswer>((resolve, reject) => {
    const job: FaceJob = { n: ++count, blob, spots, rate }
    asked.set(job.n, { resolve, reject })
    worker!.postMessage(job)
  })
}
/** What the faces at these spots look like (facePrint.ts), null where none can be seen. */
export const facePrints = async (blob: Blob, spots: Circle[]) => (await ask(blob, spots)).prints ?? []

/** How good the faces at these spots look (faceLook.ts). */
const faceLooks = async (blob: Blob, spots: Circle[]) => (await ask(blob, spots, true)).looks ?? []

const busy = new Map<string, Promise<boolean>>()
/** Looks for faces in a picture of the library and keeps what is found; false when it can't be done now. */
export function lookForFaces(m: Media, by: string): Promise<boolean> {
  let p = busy.get(m.id)
  if (!p) {
    p = (async () => {
      const blob = await mediaBlob(m, 1600)
      if (!blob) return false
      const found = (await ask(blob)).faces ?? []
      // what was said in the meantime counts too
      const now = mediaOf(m.id) ?? m
      // turned in the meantime: these are not the places any more
      if (turnOf(now) !== turnOf(m)) return false
      patchMedia(m.id, { by, props: { faces: withAnswers(now, found), facesBy: FACES_VERSION, facesAt: Date.now() } })
      return true
    })()
      .catch((err) => (console.error('faces', err), false))
      .finally(() => busy.delete(m.id))
    busy.set(m.id, p)
  }
  return p
}

// ---------------------------------------------------------------- how good they look

/** Counts up when faces are judged differently: then all of them are looked at once more. */
const LOOKS_VERSION = 1
/** 0–100, undefined: not known yet. */
export const lookOf = (m: Media, at: Circle) => (m.props.looksBy === LOOKS_VERSION ? m.props.looks?.find((l) => sameSpot({ t: 'circle', ...l }, at, m))?.q : undefined)

/** Judges the faces at these spots and keeps it with the picture; false when it can't be done now. */
export async function rateFaces(m: Media, by: string, spots: Circle[]): Promise<boolean> {
  try {
    const blob = await mediaBlob(m, 1600)
    if (!blob) return false
    const looks = await faceLooks(blob, spots)
    if (turnOf(mediaOf(m.id) ?? m) !== turnOf(m)) return false
    patchMedia(m.id, { by, props: { looks: spots.map(({ x, y, r }, i) => ({ x, y, r, q: looks[i]?.q ?? 0 })), looksBy: LOOKS_VERSION } })
    return true
  } catch (err) {
    console.error('looks', err)
    return false
  }
}

// ---------------------------------------------------------------- what was found

/** Whether two circles mean the same head (in a picture of that shape). */
export function sameSpot(a: Circle, b: Circle, m: Pick<Media, 'w' | 'h'>) {
  const flat = (m.h ?? 1) / (m.w ?? 1)
  return Math.hypot(a.x - b.x, (a.y - b.y) * flat) < Math.max(a.r, b.r) * 0.8
}
/** Faces nobody is connected with yet. */
export const openFaces = (m: Media) =>
  (m.props.faces ?? []).map((face, i) => ({ face, i })).filter(({ face }) => !face.off && !m.links.some((l) => l.shape?.t === 'circle' && sameSpot(l.shape, face, m)))
