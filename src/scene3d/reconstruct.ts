import { createSession, solveTierOpts, type Metrics, type Session } from 'splat.js'

export type Quality = 'quick' | 'normal' | 'fine'
export type Photo = { id: string; file: File; url: string }
export type Progress = { label: string; detail?: string; part: number; metrics?: Metrics }

/** At least 3 photos have to fit together; below MIN there is hardly ever enough overlap. */
export const PHOTOS = { min: 8, good: [40, 100], max: 200 } as const

const ROUNDS: Record<Quality, number> = { quick: 7_000, normal: 30_000, fine: 60_000 }

/** Where each step begins and ends on the progress bar. */
const STEPS: Record<string, { label: string; from: number; to: number; unit?: string }> = {
  decode: { label: 'Fotos lesen', from: 0, to: 0.04, unit: 'Fotos' },
  features: { label: 'Markante Punkte suchen', from: 0.04, to: 0.15, unit: 'Fotos' },
  matching: { label: 'Fotos vergleichen', from: 0.15, to: 0.28, unit: 'Paare' },
  focal: { label: 'Objektiv bestimmen', from: 0.28, to: 0.32 },
  register: { label: 'Kamerapositionen berechnen', from: 0.32, to: 0.46, unit: 'Fotos' },
  ba: { label: 'Kamerapositionen verfeinern', from: 0.46, to: 0.48 },
  seed: { label: '3D-Szene anlegen', from: 0.48, to: 0.5 },
  train: { label: '3D-Szene berechnen', from: 0.5, to: 1 },
}

const number = new Intl.NumberFormat('de-DE')

/** Phones and tablets have less memory for one page than the graphics card could use. */
const small = () => matchMedia('(any-pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 820

export async function hasWebGpu() {
  try {
    return !!(await navigator.gpu?.requestAdapter())
  } catch {
    return false
  }
}

/** The same settings as the app of splat.js itself, measured there. */
function optionsFor(quality: Quality) {
  const rounds = ROUNDS[quality], phone = small()
  return {
    maxIters: rounds,
    holdout: -1,
    refineEvery: 500,
    maxViewW: 2560,
    maxViewH: 1600,
    sfm: { ...solveTierOpts(phone || quality === 'quick' ? 'quick' : quality === 'normal' ? 'standard' : 'precise'), uiYield: true, ...(phone && { workers: 3 }) },
    trainer: { growRate: 0.05, mcmcNoise: true, scaleReg: 0.01, moveCap: 0.25, shLr: 3e-4, capMult: 8, maxSplats: Math.max(150_000, Math.min(phone ? 600_000 : 2_000_000, rounds * 35)) },
    ...(phone && { lowMem: true, initTarget: 60_000, frames: { targetBudgetBytes: 400e6 } }),
  }
}

/** Photos to cameras to a scene that is ready to be trained and looked at. Nothing leaves the device. */
export async function reconstruct(photos: Photo[], quality: Quality, { signal, onProgress, onReady, onDone, onLost }: { signal: AbortSignal; onProgress: (p: Progress) => void; onReady: (session: Session) => void; onDone: () => void; onLost: () => void }) {
  const session = createSession(optionsFor(quality)), rounds = ROUNDS[quality]
  signal.addEventListener('abort', () => session.dispose(), { once: true })
  let part = 0
  const report = (stage: string, done: number, total: number, metrics?: Metrics) => {
    const step = STEPS[stage]
    if (!step || signal.aborted) return
    // some steps run more than once (another lens is tried): the bar never goes back
    part = Math.max(part, step.from + (step.to - step.from) * Math.min(1, total ? done / total : 0))
    const left = metrics?.itersPerSec ? Math.ceil((rounds - metrics.iter) / metrics.itersPerSec / 60) : 0
    const detail = stage === 'train' ? (metrics ? `noch etwa ${left} min` : undefined) : step.unit && total > 1 ? `${number.format(done)} von ${number.format(total)} ${step.unit}` : undefined
    onProgress({ label: step.label, detail, part, metrics })
  }
  session.on('stage', (e) => report(e.stage, e.done, e.total))
  session.on('metrics', (m) => report('train', m.iter, rounds, m))
  session.on('log', (m) => {
    console.info('[3d]', m)
    // a graphics card that is gone without saying so ends the loop with nothing but this line
    if (m.startsWith('frame loop:') && !signal.aborted) onLost()
  })
  session.on('event', (e) => {
    if (signal.aborted) return
    if (e.kind === 'train-complete') onDone()
    if (e.kind === 'device-lost') onLost()
  })

  await session.load(photos.map(({ id, file }) => ({ source: file, name: id })))
  signal.throwIfAborted()
  await session.solve({ signal })
  signal.throwIfAborted()
  if ((session.recon?.cams.length ?? 0) < 3) throw new Error('reconstruction too sparse')
  await session.seed()
  signal.throwIfAborted()
  onReady(session)
  session.start()
}
