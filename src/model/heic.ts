import { askWorker } from './askWorker'
import type { HeicAnswer, HeicJob } from './heic.worker'

/*
 * HEIC as something every browser can draw. Safari does it itself, all others with heic.worker.ts.
 */

const worker = askWorker<HeicJob, HeicAnswer>(() => new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' }), 30_000)

/** null: it could not be read. */
export const decodeHeic = (file: Blob): Promise<ImageBitmap | null> => worker.ask({ file }).then((a) => a.bitmap, () => null)
