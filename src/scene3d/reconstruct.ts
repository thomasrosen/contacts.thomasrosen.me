import { locale, tr } from '@/i18n'
import { createSession, solveTierOpts, type Metrics, type Session } from 'splat.js'
import { alike, hasGaps, knownOf, leaveOut, type Lens } from './frame'
import type { Photo } from './photos'
import type { Stop } from './time'
import { trained, trainStops, type Timeline } from './timeline'

export type Quality = 'quick' | 'normal' | 'fine'
export type Progress = { label: string; detail?: string; part: number; stop?: boolean }

/** At least 3 photos have to fit together; below MIN there is hardly ever enough overlap. */
export const PHOTOS = { min: 8, good: [40, 100], max: 200, each: 3 } as const

const ROUNDS: Record<Quality, number> = { quick: 7_000, normal: 30_000, fine: 60_000 }
/** For each point in time, after the scene of all photos. */
const STOP_ROUNDS: Record<Quality, number> = { quick: 500, normal: 1_000, fine: 1_500 }

/** Where each step begins and ends on the progress bar. */
export const STEPS: Record<string, { label: string; from: number; to: number; unit?: string }> = {
  frame: { label: tr('scene.match-photos'), from: 0, to: 0.02, unit: tr('scene.unit-photos') },
  decode: { label: tr('scene.read-photos'), from: 0.02, to: 0.04, unit: tr('scene.unit-photos') },
  features: { label: tr('scene.find-points'), from: 0.04, to: 0.15, unit: tr('scene.unit-photos') },
  matching: { label: tr('scene.compare-photos'), from: 0.15, to: 0.28, unit: tr('scene.unit-pairs') },
  focal: { label: tr('scene.find-lens'), from: 0.28, to: 0.32 },
  register: { label: tr('scene.find-cameras'), from: 0.32, to: 0.46, unit: tr('scene.unit-photos') },
  ba: { label: tr('scene.refine-cameras'), from: 0.46, to: 0.48 },
  seed: { label: tr('scene.create-scene'), from: 0.48, to: 0.5 },
  train: { label: tr('scene.compute-scene'), from: 0.5, to: 1 },
}

export const number = new Intl.NumberFormat(locale)

/** Phones and tablets have less memory for one page than the graphics card could use. */
export const small = () => matchMedia('(any-pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 820

export async function hasWebGpu() {
  try {
    return !!(await navigator.gpu?.requestAdapter())
  } catch {
    return false
  }
}

/** The same settings as the app of splat.js itself, measured there. */
function optionsFor(quality: Quality, { gaps, times }: { gaps: boolean; times: boolean }) {
  const rounds = ROUNDS[quality], phone = small()
  return {
    maxIters: rounds,
    holdout: -1,
    refineEvery: 500,
    maxViewW: 2560,
    maxViewH: 1600,
    sfm: { ...solveTierOpts(phone || quality === 'quick' ? 'quick' : quality === 'normal' ? 'standard' : 'precise'), uiYield: true, ...(phone && { workers: 3 }) },
    trainer: { growRate: 0.05, mcmcNoise: true, scaleReg: 0.01, moveCap: 0.25, shLr: 3e-4, capMult: 8, maxSplats: Math.max(150_000, Math.min(phone ? 600_000 : 2_000_000, rounds * 35)),
      // the more a colour may change with the direction, the more it hides what changed with time
      ...(times && { shDeg: 1, robustLoss: 1, robustWarmup: Infinity }) },
    // old photos are less sharp than new ones, and are the only ones of their time
    ...(times && { excludeBlurry: false }),
    ...(phone && { lowMem: true, initTarget: 60_000 }),
    // what is around a photo can only be left out while the pictures are at hand
    frames: { ...(phone && { targetBudgetBytes: 400e6 }), ...(gaps && { stream: false }) },
  }
}

type Listeners = {
  signal: AbortSignal
  onProgress: (p: Progress) => void
  onReady: (session: Session) => void
  onDone: (times?: { timeline: Timeline; stops: Stop[] }) => void
  onLost: () => void
}

/** Photos to cameras to a scene that is ready to be trained and looked at. With stops, the scene then learns what was there when. */
export async function reconstruct(photos: Photo[], lens: Lens, quality: Quality, stops: Stop[] | undefined, { signal, onProgress, onReady, onDone, onLost }: Listeners) {
  const rounds = ROUNDS[quality], stopRounds = STOP_ROUNDS[quality]
  /** the part of the training bar the scene of all photos takes */
  const share = stops ? rounds / (rounds + stops.length * stopRounds) : 1
  let part = 0, before = 0, stop: { label: string; index: number; of: number } | undefined
  const report = (stage: string, done: number, total: number, metrics?: Metrics) => {
    const step = STEPS[stage]
    if (!step || signal.aborted) return
    const gone = stage !== 'train' ? done / (total || 1) : stop ? share + ((1 - share) * (stop.index + Math.max(0, done - before) / stopRounds)) / stop.of : (share * done) / rounds
    // some steps run more than once (another lens is tried): the bar never goes back
    part = Math.max(part, step.from + (step.to - step.from) * Math.min(1, gone))
    const toDo = stop ? (stop.of - stop.index) * stopRounds - (done - before) : rounds - done + (stops?.length ?? 0) * stopRounds
    const left = metrics?.itersPerSec ? Math.ceil(toDo / metrics.itersPerSec / 60) : 0
    const detail = stage === 'train' ? (metrics ? tr('scene.time-left', { left }) : undefined) : step.unit && total > 1 ? tr('scene.n-of', { done: number.format(done), total: number.format(total), unit: step.unit }) : undefined
    onProgress({ label: stop ? tr('scene.train-stop', { label: stop.label }) : step.label, detail, part, stop: !!stop })
  }

  const { framed, exact } = await alike(photos, lens, (done) => {
    signal.throwIfAborted()
    report('frame', done, photos.length)
  })
  signal.throwIfAborted()
  const session = createSession(optionsFor(quality, { gaps: hasGaps(framed), times: !!stops }))
  signal.addEventListener('abort', () => session.dispose(), { once: true })
  session.on('stage', (e) => report(e.stage, e.done, e.total))
  session.on('metrics', (m) => report('train', m.iter, rounds, m))
  session.on('log', (m) => {
    console.info('[3d]', m)
    // a graphics card that is gone without saying so ends the loop with nothing but this line
    if (m.startsWith('frame loop:') && !signal.aborted) onLost()
  })
  session.on('event', (e) => {
    if (!signal.aborted && e.kind === 'device-lost') onLost()
  })

  await session.load(framed)
  signal.throwIfAborted()
  leaveOut(session.frames, framed)
  await session.solve({ signal, ...knownOf(session, exact) })
  signal.throwIfAborted()
  if ((session.recon?.cams.length ?? 0) < 3) throw new Error('reconstruction too sparse')
  await session.seed()
  signal.throwIfAborted()
  const over = trained(session, signal)
  onReady(session)
  session.start()
  await over
  if (!stops) return onDone()
  const times = await trainStops(session, stops, stopRounds, signal, (s, index, of) => {
    before = session.trainer.iter
    stop = { label: s.label, index, of }
    report('train', before, rounds)
  })
  signal.throwIfAborted()
  onDone(times)
}
