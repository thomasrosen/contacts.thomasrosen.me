import type { Frame, Reconstruction } from 'splat.js'
import Finder from '../../node_modules/splat.js/src/sfm/featworker.js?worker'
import { LightGlue, type Points } from './lightglue'
import { small } from './reconstruct'

/** What splat.js otherwise finds out by itself: the points in each photo, and which are the same in two of them. */
export type Compared = { feats: Points[]; pairs: [number, number][]; same: (Uint16Array | null)[] }

/** Points of a photo that are compared: more find more, and take their square in time. */
const POINTS = 2048, POINTS_SMALL = 1024
/** Up to here every photo is compared with every other. */
const ALL = 24
/** Otherwise a first look at the largest points says which photos have something in common. */
const GLANCE = 320, PARTNERS = 14

/** Enough for photos of white walls too: those get a second look at weaker points, as in splat.js. */
async function pointsOf(frames: Frame[], signal: AbortSignal, onProgress: (done: number) => void) {
  const found: Points[] = [], workers = Array.from({ length: Math.min(8, frames.length, Math.max(2, navigator.hardwareConcurrency - 2)) }, () => new Finder())
  let next = 0, done = 0
  const look = (worker: Worker, id: number, peakScale: number) =>
    new Promise<Points>((resolve, reject) => {
      const { gray, fw: w, fh: h } = frames[id]
      worker.onmessage = (e: MessageEvent<Points>) => resolve(e.data)
      worker.onerror = (e) => reject(new Error(`points: ${e.message}`))
      worker.postMessage({ id, gray, w, h, maxFeats: 8000, firstOctave: -1, peakScale })
    })
  try {
    await Promise.all(workers.map(async (worker) => {
      while (next < frames.length) {
        const id = next++, { fw, fh } = frames[id]
        let p = await look(worker, id, 1)
        if (p.n * 700 < fw * fh) p = await look(worker, id, 0.25)
        signal.throwIfAborted()
        found[id] = Object.assign(p, { sift: true, xn: new Float32Array(p.n), yn: new Float32Array(p.n) })
        onProgress(++done)
      }
    }))
  } finally {
    for (const w of workers) w.terminate()
  }
  return found
}

/** Finds what the photos have in common with LightGlue instead of comparing point by point. */
export async function compare(frames: Frame[], signal: AbortSignal, onProgress: (stage: 'features' | 'matching', done: number, total: number) => void): Promise<Compared> {
  const feats = await pointsOf(frames, signal, (done) => onProgress('features', done, frames.length))
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }), device = await adapter?.requestDevice()
  if (!device) throw new Error('device lost')
  try {
    const all = feats.flatMap((_, i) => feats.slice(i + 1).map((_, k): [number, number] => [i, i + 1 + k])), few = feats.length <= ALL
    const look = async (points: number, pairs: [number, number][], from: number, to: number) => {
      const net = await LightGlue.create(device, points), ready = feats.map((f, i) => net.ready(f, frames[i].fw, frames[i].fh))
      return net.matchAll(ready, pairs, signal, (done) => onProgress('matching', from + ((to - from) * done) / pairs.length, 1))
    }
    let pairs = all
    if (!few) {
      const common = (await look(GLANCE, all, 0, 0.3)).map((m) => (m?.length ?? 0) / 2), chosen = new Set<number>()
      for (let i = 0; i < feats.length; i++) for (const k of all.flatMap(([a, b], k) => (a === i || b === i ? k : [])).sort((a, b) => common[b] - common[a]).slice(0, PARTNERS)) if (common[k] >= 6) chosen.add(k)
      // and those taken one after the other
      pairs = all.filter(([a, b], k) => chosen.has(k) || b - a <= 2)
    }
    return { feats, pairs, same: await look(small() ? POINTS_SMALL : POINTS, pairs, few ? 0 : 0.3, 1) }
  } finally {
    device.destroy()
  }
}

const alikes = (m: Uint16Array | null) => (m?.length ?? 0) / 2
/** So many points in common are no accident. */
const CERTAIN = 0.1
/** This far, in pixels, a point may be from where the other photo says it has to be; and how many have to be closer. */
const OFF = 6, AGREE = 0.8

/**
 * The pairs to begin with. Two houses can look the same, or the same street a hundred metres on:
 * one such mistake bends the whole scene. Each photo therefore hangs on the others by the best
 * way there is, and only pairs with very many points in common come on top.
 */
export function firm({ pairs, same }: Compared, which: number[]) {
  const group = new Map(which.map((i) => [i, i])), certain = CERTAIN * (small() ? POINTS_SMALL : POINTS)
  const root = (i: number): number => (group.get(i) === i ? i : root(group.get(i)!))
  const order = pairs.flatMap(([a, b], k) => (group.has(a) && group.has(b) && alikes(same[k]) ? [k] : [])).sort((a, b) => alikes(same[b]) - alikes(same[a]))
  return new Set(order.filter((k) => {
    const a = root(pairs[k][0]), b = root(pairs[k][1])
    group.set(a, b)
    return a !== b || alikes(same[k]) >= certain
  }))
}

/** And the others that fit what was found with these. The cameras count along `which`. */
export function agreeing({ feats, pairs, same }: Compared, which: number[], frames: Frame[], recon: Reconstruction, believed: Set<number>) {
  const { fFeat: f, k1 = 0, k2 = 0, aspect = 1 } = recon, cams = new Map(recon.cams.map((c) => [which[c.imgIdx], c]))
  /** the direction a point is seen in, without the bend of the lens */
  const seen = (i: number, p: number) => {
    const x = (feats[i].x[p] - frames[i].fw / 2) / f, y = (feats[i].y[p] - frames[i].fh / 2) / (f * aspect)
    let u = x, v = y
    for (let k = 0; k < 5; k++) {
      const r = u * u + v * v, bend = 1 + k1 * r + k2 * r * r
      u = x / bend
      v = y / bend
    }
    return [u, v, 1]
  }
  return new Set([...believed, ...pairs.flatMap(([a, b], k) => {
    const m = same[k], A = cams.get(a), B = cams.get(b)
    if (believed.has(k) || !m || alikes(m) < 25 || !A || !B) return []
    // turn and way from one camera to the other, and from both the plane each point has to lie in
    const R = [0, 1, 2].map((r) => [0, 1, 2].map((c) => [0, 1, 2].reduce((sum, i) => sum + B.R[r * 3 + i] * A.R[c * 3 + i], 0)))
    const t = [0, 1, 2].map((r) => B.t[r] - [0, 1, 2].reduce((sum, c) => sum + R[r][c] * A.t[c], 0)), long = Math.hypot(...t) || 1
    const E = [0, 1, 2].map((c) => [t[1] * R[2][c] - t[2] * R[1][c], t[2] * R[0][c] - t[0] * R[2][c], t[0] * R[1][c] - t[1] * R[0][c]].map((v) => v / long))
    let fit = 0
    for (let i = 0; i < m.length; i += 2) {
      const p = seen(a, m[i]), q = seen(b, m[i + 1]), l = [0, 1, 2].map((r) => E[0][r] * p[0] + E[1][r] * p[1] + E[2][r]), n = [0, 1].map((c) => E[c][0] * q[0] + E[c][1] * q[1] + E[c][2])
      if (Math.abs(q[0] * l[0] + q[1] * l[1] + l[2]) / Math.hypot(l[0], l[1], n[0], n[1]) < OFF / f) fit++
    }
    return fit >= AGREE * alikes(m) ? [k] : []
  })])
}

/** What was compared for some of the photos, which are then counted anew, in the words of splat.js. */
export function only({ feats, pairs, same }: Compared, which: number[], believed: Set<number>) {
  const at = new Map(which.map((i, k) => [i, k])), some = pairs.flatMap(([a, b], k) => (at.has(a) && at.has(b) ? [{ pair: [at.get(a)!, at.get(b)!], raw: believed.has(k) ? same[k] : null }] : []))
  return { _feats: which.map((i) => feats[i]), _matched: { pairs: some.map((s) => s.pair), raw: some.map((s) => s.raw) } }
}
