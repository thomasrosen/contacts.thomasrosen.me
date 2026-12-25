import type { Session } from 'splat.js'
import type { Stop } from './time'

/** One splat in the trainer's memory: position 0–2, size 3–5, turn 6–9, colour 10–12, opacity 13. */
const STRIDE = 16, COLOR = 10, OPACITY = 13
/** Of 10 steps for a point in time, 7 use its own photos. */
const OWN = 0.7
/** Photos of other times count only where they agree: a spot this many times worse than usual is left out. */
const DISAGREE = 2

const opaque = (logit: number) => 1 / (1 + Math.exp(-logit))

/** Colour and opacity of every splat at one point in time. */
type Look = { at: number; values: Float32Array }

const lookOf = (at: number, data: Float32Array): Look => {
  const values = new Float32Array(data.length / 4)
  for (let from = 0, to = 0; from < data.length; from += STRIDE, to += 4) {
    values.set(data.subarray(from + COLOR, from + OPACITY), to)
    values[to + 3] = opaque(data[from + OPACITY])
  }
  return { at, values }
}

/** One scene, of which every point in time shows what was there. */
export class Timeline {
  private session: Session
  private all: Look
  private looks: Look[]
  private splats: Float32Array<ArrayBuffer>

  constructor(session: Session, all: Float32Array, looks: Look[]) {
    this.session = session
    this.splats = Float32Array.from(all)
    this.all = lookOf(0, all)
    this.looks = looks
  }

  /** The scene at a time, or all of it. `others`: how much is still seen of what was there at other times, 0 to 1. */
  show(at: number | null, others: number) {
    const { looks, splats, all: { values: all } } = this
    const next = at === null ? -1 : looks.findIndex((l) => l.at >= at)
    const b = looks.at(next)!, a = next > 0 ? looks[next - 1] : b, part = at === null || a === b ? 1 : (at - a.at) / (b.at - a.at)
    for (let i = 0, j = 0; i < splats.length; i += STRIDE, j += 4) {
      const then = a.values[j + 3] * (1 - part) + b.values[j + 3] * part, faint = others * all[j + 3]
      const whole = at === null || faint > then
      for (let c = 0; c < 3; c++) splats[i + COLOR + c] = whole ? all[j + c] : a.values[j + c] * (1 - part) + b.values[j + c] * part
      const o = Math.min(0.9997, Math.max(0.0003, at === null ? all[j + 3] : Math.max(then, faint)))
      splats[i + OPACITY] = Math.log(o / (1 - o))
    }
    const { trainer, view } = this.session
    trainer.device.queue.writeBuffer(trainer.bufParams, 0, splats)
    if (view.camera) view.setCamera(view.camera)
  }
}

/** When the training that runs now is over, by itself or because it was enough. */
export const trained = (session: Session, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const off = session.on('event', (e) => {
      if (e.kind !== 'train-complete') return
      off()
      resolve()
    })
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })

/**
 * From the scene of all photos, for every point in time: which splats were there, and in what colour.
 * They stay where they are, so any two times can be mixed; what no photo of a time shows stays as in
 * the scene of all photos.
 */
export async function trainStops(session: Session, stops: Stop[], rounds: number, signal: AbortSignal, onStop: (stop: Stop, index: number, of: number) => void) {
  const { trainer, opts } = session
  const time = new Map(stops.flatMap((s) => s.ids.map((id) => [id, s] as const)))
  const cameras = trainer.camMeta.map((m, i) => ({ i, stop: time.get(session.frames[m.imgIdx].name) })).filter((c) => !trainer.excluded?.has(c.i))
  const placed = stops.filter((s) => cameras.some((c) => c.stop === s))
  const all = (await session.exportRawState()).data, still = new Float32Array(all.length), looks: Look[] = []

  // only colour and opacity learn from here on, and no splat is moved, added or faded on principle
  Object.assign(trainer.opts, { lockGeom: true, shLr: 0, lrFinal: 0 })
  trainer.opaRegBase = trainer.adamData[24] = 0
  opts.refineEvery = Infinity
  const pick = trainer._pickCam

  for (const [index, stop] of placed.entries()) {
    signal.throwIfAborted()
    onStop(stop, index, placed.length)
    const gap = Math.min(...placed.filter((s) => s !== stop).map((s) => Math.abs(s.at - stop.at)))
    const own = cameras.filter((c) => c.stop === stop), others = cameras.filter((c) => c.stop && c.stop !== stop).map((c) => ({ ...c, weight: 1 / (1 + Math.abs(c.stop!.at - stop.at) / gap) }))
    trainer._pickCam = () => {
      const here = <T extends { i: number }>(list: T[]) => list.filter((c) => trainer.camMeta[c.i].offset >= 0)
      const near = here(own), far = here(others)
      if (!near.length && !far.length) return pick.call(trainer)
      const mine = near.length > 0 && (!far.length || trainer.rand() < OWN)
      Object.assign(trainer.opts, { robustLoss: DISAGREE, robustWarmup: mine ? Infinity : 0 })
      if (mine) return near[Math.floor(trainer.rand() * near.length)].i
      let left = trainer.rand() * far.reduce((sum, c) => sum + c.weight, 0)
      return (far.find((c) => (left -= c.weight) <= 0) ?? far[0]).i
    }
    const { queue } = trainer.device
    queue.writeBuffer(trainer.bufParams, 0, all)
    queue.writeBuffer(trainer.bufM, 0, still)
    queue.writeBuffer(trainer.bufV, 0, still)
    trainer.adamT0 = opts.maxIters = trainer.iter
    const over = trained(session, signal)
    session.continueFor(rounds)
    await over
    looks.push(lookOf(stop.at, (await session.exportRawState()).data))
  }
  return { timeline: new Timeline(session, all, looks), stops: placed }
}
