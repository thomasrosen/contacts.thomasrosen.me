/** `sumOf`, beside the page: a video of several gigabytes takes up to a minute. */
export function sumAside(file: Blob): Promise<string> {
  const w = new Worker(new URL('./sum.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<string>((resolve, reject) => {
    w.onmessage = ({ data }: MessageEvent<string | { error: string }>) => (typeof data === 'string' ? resolve(data) : reject(new Error(data.error)))
    w.onerror = (e) => reject(new Error(e.message || 'sum worker'))
    w.postMessage(file)
  }).finally(() => w.terminate())
}
