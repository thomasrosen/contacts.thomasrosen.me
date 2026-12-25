import type { SeeingAnswer, SeeingJob } from './seeing.worker'

/* The worker that reads pictures (seeing.worker.ts). No picture leaves the device for it. */

/** The models take a lot of memory: gone when nothing was asked for a while. */
const IDLE = 45_000
let worker: Worker | null = null
let count = 0
let idle: ReturnType<typeof setTimeout> | undefined
const asked = new Map<number, { resolve: (a: SeeingAnswer) => void; reject: (e: Error) => void }>()

function stop(err?: Error) {
  worker?.terminate()
  worker = null
  for (const { reject } of asked.values()) reject(err ?? new Error('stopped'))
  asked.clear()
}
function start() {
  const w = new Worker(new URL('./seeing.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = ({ data }: MessageEvent<SeeingAnswer>) => {
    const job = asked.get(data.n)
    asked.delete(data.n)
    if (data.error) job?.reject(new Error(data.error))
    else job?.resolve(data)
    if (!asked.size) idle = setTimeout(() => stop(), IDLE)
  }
  w.onerror = (e) => stop(new Error(e.message))
  return w
}

/** A bitmap stays usable for the caller. */
export function askSeeing(picture: Blob | ImageBitmap, want: SeeingJob['want'], sure?: number) {
  clearTimeout(idle)
  worker ??= start()
  return new Promise<SeeingAnswer>((resolve, reject) => {
    const job: SeeingJob = { n: ++count, picture, want, sure }
    asked.set(job.n, { resolve, reject })
    worker!.postMessage(job)
  })
}
