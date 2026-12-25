/** What is used here of splat.js (plain JavaScript, no types of its own). */
declare module 'splat.js' {
  /** World to camera, row by row: right, down, ahead. */
  export type Pose = { R: number[]; t: number[] }
  export type View = Pose & { f: number; cx: number; cy: number; w: number; h: number }
  export type SolvedCamera = Pose & { f: number; imgIdx: number }
  /** fw, fh: the size the cameras are found with. tw, th, rgba: what is trained with; null when it is read again later. */
  export type Frame = { name: string; fw: number; fh: number; tw: number; th: number; rgba: Uint8ClampedArray | null }
  export type Reconstruction = { cams: SolvedCamera[]; points: { X: number[]; rgb: number[] }[] }
  export type StageEvent = { stage: string; done: number; total: number; detail?: { final?: boolean } }
  export type Metrics = { iter: number; splats: number; itersPerSec: number; psnrTrain?: number }
  export type SessionEvent = { kind: 'refine' | 'train-complete' | 'device-lost' }

  /** Its insides, as they are in the commit this is pinned to: for what the session does not offer (timeline.ts). */
  export type Trainer = {
    device: GPUDevice
    /** 16 numbers for each splat, and the two memories of its optimiser */
    bufParams: GPUBuffer
    bufM: GPUBuffer
    bufV: GPUBuffer
    iter: number
    /** the step at which the optimiser began with empty memories */
    adamT0?: number
    adamData: Float32Array
    opaRegBase: number
    opts: Record<string, unknown>
    /** offset is below 0 while a picture is not on the graphics card */
    camMeta: { imgIdx: number; offset: number }[]
    excluded?: Set<number>
    rand(): number
    /** which camera the next step learns from */
    _pickCam(): number
  }

  export type Session = {
    opts: { maxIters: number; refineEvery: number }
    frames: Frame[]
    recon: Reconstruction | null
    trainer: Trainer
    view: { camera: View | null; attach(canvas: HTMLCanvasElement): void; setCamera(view: View): void }
    on(type: 'stage', fn: (e: StageEvent) => void): () => void
    on(type: 'metrics', fn: (e: Metrics) => void): () => void
    on(type: 'event', fn: (e: SessionEvent) => void): () => void
    on(type: 'log', fn: (message: string) => void): () => void
    load(files: { source: Blob; name: string; exif?: { f35: number } }[]): Promise<Frame[]>
    solve(options?: { signal?: AbortSignal }): Promise<Reconstruction>
    seed(): Promise<unknown>
    start(): void
    hold(on: boolean): void
    finish(): Promise<void>
    continueFor(rounds: number): number
    exportRawState(): Promise<{ data: Float32Array<ArrayBuffer>; n: number }>
    exportPlyBlob(): Promise<Blob>
    dispose(): void
  }

  export function createSession(options: Record<string, unknown>): Session
  export function solveTierOpts(tier: 'quick' | 'standard' | 'precise'): Record<string, unknown>
}
