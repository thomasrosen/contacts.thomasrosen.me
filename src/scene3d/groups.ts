import { createSession, focalPxFrom35, runSfM, solveTierOpts, undistortFrames, type Reconstruction, type Session } from 'splat.js'
import { alike, leaveOut, type Framed } from './frame'
import type { Photo } from './photos'
import { number, small, STEPS, type Progress, type Quality } from './reconstruct'

/** Photos that overlap enough for one scene, and where each was taken. The cameras count along `photos`. */
export type Group = { id: string; photos: Photo[]; recon: Reconstruction }

/** Fewer photos make no scene. */
const FEWEST = 3
/** From here on splat.js adjusts all cameras to each other; a scene of fewer photos stays blurred. */
export const ENOUGH = 8
/** Up to here it is asked twice, less strictly the second time: it takes seconds. */
const TWICE = 80

const log = (m: string) => console.info('[3d]', m)

/** What the lens saw, if most photos say the same about it. */
function lensOf(session: Session) {
  const known = session.frames.flatMap((f) => f.exif?.f35 || []).toSorted((a, b) => a - b), [first] = session.frames
  if (known.length < Math.max(2, 0.6 * session.frames.length) || known[known.length - 1] / known[0] > 1.1) return
  return focalPxFrom35(known[known.length >> 1], first.fw, first.fh)
}

/**
 * Puts the photos into groups that belong together. splat.js finds the largest one and leaves the
 * rest; the rest is asked again until nothing fits together any more.
 */
export async function findGroups(photos: Photo[], signal: AbortSignal, onProgress: (p: Progress) => void) {
  let part = 0, placed = 0
  /** the first look takes most of the time, the later ones know the photos already */
  const report = (stage: string, done: number, total: number) => {
    const step = STEPS[stage]
    if (!step || signal.aborted || stage === 'seed' || stage === 'train') return
    if (placed) return onProgress({ label: 'Weitere Gruppen suchen', detail: `${placed} von ${photos.length} Fotos zugeordnet`, part })
    part = Math.max(part, ((step.from + (step.to - step.from) * Math.min(1, total ? done / total : 0)) / STEPS.ba.to) * 0.9)
    onProgress({ label: step.label, detail: step.unit && total > 1 ? `${number.format(done)} von ${number.format(total)} ${step.unit}` : undefined, part })
  }
  const framed = await alike(photos, (done) => {
    signal.throwIfAborted()
    report('frame', done, photos.length)
  })
  signal.throwIfAborted()
  const session = createSession({ frames: { targetBudgetBytes: 200e6 } })
  try {
    session.on('stage', (e) => report(e.stage, e.done, e.total))
    session.on('log', log)
    const frames = await session.load(framed), focalPrior = lensOf(session)
    signal.throwIfAborted()

    const solve = async (which: number[], feats: unknown[] | undefined, less: object) => {
      const some = which.map((i) => frames[i])
      try {
        return await runSfM(some, log, (i, x, y) => some[i].sampleColor(x, y), { ...solveTierOpts('standard'), uiYield: true, ...(small() && { workers: 3 }), gpu: session.gpu, focalPrior, signal, onEvent: (e) => report(e.stage, e.done, e.total), _feats: feats, ...less })
      } catch (e) {
        signal.throwIfAborted()
        // nothing fits together: that is an answer too
        log(`${e instanceof Error ? e.message : e}`)
      }
    }

    const byId = new Map(photos.map((p) => [p.id, p])), groups: Group[] = []
    let rest = frames.map((_, i) => i), feats: unknown[] | undefined
    while (rest.length >= FEWEST) {
      const known = feats && rest.map((i) => feats![i])
      let found = await solve(rest, known, {})
      // the features stand in the order of `rest`, which is all photos the first time
      feats ??= found?._feats
      if ((found?.cams.length ?? 0) < rest.length && rest.length <= TWICE) {
        const more = await solve(rest, feats && rest.map((i) => feats![i]), { pairMinInliers: 40, pairMinInliersAdj: 15, pairRelax: false })
        // a photo more is no gain if all of them fit worse for it; small groups have no such measure
        if (more && more.cams.length > (found?.cams.length ?? 0) && (more.rmsBA == null || found?.rmsBA == null || more.rmsBA <= 1.5 * found.rmsBA)) found = more
        feats ??= more?._feats
      }
      if (!found || found.cams.length < FEWEST) break
      const cams = found.cams.toSorted((a, b) => a.imgIdx - b.imgIdx), used = new Set(cams.map((c) => rest[c.imgIdx]))
      groups.push({ id: crypto.randomUUID(), photos: cams.map((c) => byId.get(frames[rest[c.imgIdx]].name)!), recon: { ...found, cams: cams.map((c, i) => ({ ...c, imgIdx: i })) } })
      rest = rest.filter((i) => !used.has(i))
      placed += used.size
    }
    const taken = new Set(groups.flatMap((g) => g.photos))
    return { groups: groups.toSorted((a, b) => b.photos.length - a.photos.length), left: photos.filter((p) => !taken.has(p)), framed: new Map(framed.map((f) => [f.name, f])) }
  } finally {
    session.dispose()
  }
}

const between = (low: number, value: number, high: number) => Math.round(Math.max(low, Math.min(high, value)))

/**
 * How long to compute, and how fine. More rounds than the photos have to say make a scene worse,
 * not better: it learns the photos by heart and falls apart from everywhere else.
 */
function planFor(count: number, quality: Quality) {
  const [rounds, splats] = {
    quick: [between(4_000, count * 200, 7_000), 300_000],
    normal: [between(7_000, count * 400, 30_000), 900_000],
    fine: [between(12_000, count * 800, 60_000), 2_000_000],
  }[quality]
  return { rounds, splats: small() ? Math.min(600_000, splats) : splats }
}

/** Computes the scene of one group. Nothing is drawn meanwhile. */
export async function computeGroup({ photos, recon }: Group, framed: Map<string, Framed>, quality: Quality, signal: AbortSignal, onProgress: (p: Progress) => void) {
  const { rounds, splats } = planFor(photos.length, quality), few = photos.length < 30, pictures = photos.map((p) => framed.get(p.id)!)
  const session = createSession({
    maxIters: rounds,
    holdout: -1,
    // about 40 times new splats are added where the picture is still wrong, however short it runs
    refineEvery: between(150, rounds / 40, 500),
    maxViewW: 2560,
    maxViewH: 1600,
    ...(few && { excludeBlurry: false }),
    ...(small() && { lowMem: true }),
    ...(quality !== 'quick' && !small() && { initTarget: quality === 'fine' ? 200_000 : 120_000 }),
    trainer: {
      growRate: 0.1, mcmcNoise: true, scaleReg: 0.01, moveCap: 0.25, shLr: 3e-4, capMult: 16, maxSplats: splats,
      // no splat larger than this part of the scene: large ones only hide what no photo shows
      maxScale: 0.1,
      // colours that change with the direction, and thin needles, are how a few photos are learned by heart
      ...(few && { shDeg: 1, anisoReg: 0.005 }),
    },
    frames: { ...(small() && { targetBudgetBytes: 400e6 }), ...(pictures.some((f) => f.inset) && { stream: false }) },
  })
  signal.addEventListener('abort', () => session.dispose(), { once: true })
  try {
    session.on('stage', (e) => e.stage === 'decode' && onProgress({ label: STEPS.decode.label, part: 0 }))
    const frames = await session.load(pictures)
    signal.throwIfAborted()
    const at = new Map(frames.map((f, i) => [f.name, i]))
    session.useReconstruction({ ...recon, cams: recon.cams.map((c) => ({ ...c, imgIdx: at.get(photos[c.imgIdx].id)! })) })
    leaveOut(frames, pictures)
    undistortFrames(frames, session.recon!)
    await session.seed()
    signal.throwIfAborted()
    await new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      session.on('event', (e) => {
        if (e.kind === 'train-complete') resolve()
        if (e.kind === 'device-lost') reject(new Error('device lost'))
      })
      session.on('log', (m) => {
        log(m)
        // a graphics card that is gone without saying so ends the loop with nothing but this line
        if (m.startsWith('frame loop:')) reject(new Error('device lost'))
      })
      session.on('metrics', (m) => onProgress({ label: STEPS.train.label, detail: m.itersPerSec ? `noch etwa ${Math.ceil((rounds - m.iter) / m.itersPerSec / 60)} min` : undefined, part: Math.min(1, m.iter / rounds) }))
      session.start()
    })
    return session
  } catch (e) {
    session.dispose()
    throw e
  }
}
