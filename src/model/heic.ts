import type { HeicAnswer } from './heic.worker'

/*
 * HEIC as something every browser can draw. Safari does it itself, all others with heic.worker.ts.
 */

/** What decoded one keeps a lot of memory: gone when nothing was asked for a while. */
const IDLE = 30_000
let worker: Worker | null = null
let count = 0
let idle: ReturnType<typeof setTimeout> | undefined
const asked = new Map<number, (bitmap: ImageBitmap | null) => void>()

function stop() {
  worker?.terminate()
  worker = null
  for (const answer of asked.values()) answer(null)
  asked.clear()
}
function start() {
  const w = new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = ({ data }: MessageEvent<HeicAnswer>) => {
    asked.get(data.n)?.(data.bitmap)
    asked.delete(data.n)
    if (!asked.size) idle = setTimeout(stop, IDLE)
  }
  w.onerror = stop
  return w
}

/** null: it could not be read. */
export function decodeHeic(file: Blob): Promise<ImageBitmap | null> {
  clearTimeout(idle)
  worker ??= start()
  return new Promise((resolve) => {
    asked.set(++count, resolve)
    worker!.postMessage({ n: count, file })
  })
}
