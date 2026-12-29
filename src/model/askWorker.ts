/*
 * Asking something of a worker and waiting for its answer. Every question has a number (`n`), the
 * answer comes with the same one; `error` says that it did not work.
 */

type Numbered = { n: number; error?: string }
type Without<T> = T extends unknown ? Omit<T, 'n'> : never

/** Most of them hold models that take a lot of memory: gone when nothing was asked for a while. */
const IDLE = 45_000

/** A worker that starts with the first question and ends when nothing was asked for a while (`idle`, in ms). */
export function askWorker<Job extends { n: number }, Answer extends Numbered>(make: () => Worker, idle = IDLE) {
  let worker: Worker | null = null, count = 0, timer: ReturnType<typeof setTimeout> | undefined
  const asked = new Map<number, { resolve: (a: Answer) => void; reject: (e: Error) => void }>()
  /** Whoever still waits gets this error. */
  function stop(err = new Error('stopped')) {
    worker?.terminate()
    worker = null
    for (const { reject } of asked.values()) reject(err)
    asked.clear()
  }
  function start() {
    const w = make()
    w.onmessage = ({ data }: MessageEvent<Answer>) => {
      const job = asked.get(data.n)
      asked.delete(data.n)
      if (data.error !== undefined) job?.reject(new Error(data.error))
      else job?.resolve(data)
      if (!asked.size && idle !== Infinity) timer = setTimeout(stop, idle)
    }
    w.onerror = (e) => stop(new Error(e.message))
    return w
  }
  function ask(job: Without<Job>, give: Transferable[] = []) {
    clearTimeout(timer)
    worker ??= start()
    return new Promise<Answer>((resolve, reject) => {
      const n = ++count
      asked.set(n, { resolve, reject })
      worker!.postMessage({ ...job, n }, give)
    })
  }
  return { ask, stop: () => stop() }
}

/** One job for a worker of its own, which ends with it and gives its memory back at once. */
export function workOnce<Answer extends { error?: string }>(worker: Worker, job: unknown, give: Transferable[] = []): Promise<Answer> {
  return new Promise<Answer>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<Answer>) => (data.error !== undefined ? reject(new Error(data.error)) : resolve(data))
    worker.onerror = (e) => reject(new Error(e.message || 'worker'))
    worker.postMessage(job, give)
  }).finally(() => worker.terminate())
}
