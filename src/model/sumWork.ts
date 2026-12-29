import { workOnce } from './askWorker'

/** `sumOf`, beside the page: a video of several gigabytes takes up to a minute. */
export const sumAside = async (file: Blob) => (await workOnce<{ sum: string; error?: string }>(new Worker(new URL('./sum.worker.ts', import.meta.url), { type: 'module' }), file)).sum
