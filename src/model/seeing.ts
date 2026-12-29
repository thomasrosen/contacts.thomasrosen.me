import { askWorker } from './askWorker'
import type { SeeingAnswer, SeeingJob } from './seeing.worker'

/* The worker that reads pictures (seeing.worker.ts). No picture leaves the device for it. */

const worker = askWorker<SeeingJob, SeeingAnswer>(() => new Worker(new URL('./seeing.worker.ts', import.meta.url), { type: 'module' }))

/** A bitmap stays usable for the caller. */
export const askSeeing = (picture: Blob | ImageBitmap, want: SeeingJob['want'], sure?: number) => worker.ask({ picture, want, sure })
