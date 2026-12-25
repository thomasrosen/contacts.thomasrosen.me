/** What is used here of splat.js (plain JavaScript, no types of its own). */
declare module 'splat.js' {
  /** World to camera, row by row: right, down, ahead. */
  export type Pose = { R: number[]; t: number[] }
  export type View = Pose & { f: number; cx: number; cy: number; w: number; h: number }
  export type SolvedCamera = Pose & { f: number; imgIdx: number }
  export type Frame = { name: string; fw: number; fh: number }
  export type Reconstruction = { cams: SolvedCamera[]; points: { X: number[]; rgb: number[] }[] }
  export type StageEvent = { stage: string; done: number; total: number; detail?: { final?: boolean } }
  export type Metrics = { iter: number; splats: number; itersPerSec: number; psnrTrain?: number }
  export type SessionEvent = { kind: 'refine' | 'train-complete' | 'device-lost' }

  export type Session = {
    frames: Frame[]
    recon: Reconstruction | null
    view: { attach(canvas: HTMLCanvasElement): void; setCamera(view: View): void }
    on(type: 'stage', fn: (e: StageEvent) => void): () => void
    on(type: 'metrics', fn: (e: Metrics) => void): () => void
    on(type: 'event', fn: (e: SessionEvent) => void): () => void
    on(type: 'log', fn: (message: string) => void): () => void
    load(files: { source: Blob; name: string }[]): Promise<Frame[]>
    solve(options?: { signal?: AbortSignal }): Promise<Reconstruction>
    seed(): Promise<unknown>
    start(): void
    hold(on: boolean): void
    finish(): Promise<void>
    exportPlyBlob(): Promise<Blob>
    dispose(): void
  }

  export function createSession(options: Record<string, unknown>): Session
  export function solveTierOpts(tier: 'quick' | 'standard' | 'precise'): Record<string, unknown>
}
