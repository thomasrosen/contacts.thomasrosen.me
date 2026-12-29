import type { VoiceAnswer, VoiceJob } from './voices.worker'
import type { Heard } from './media'
import { soundOf } from './soundStream'
import type { Span } from './voices'

/* The worker that listens to recordings (voices.worker.ts), and how it gets their sound. Nothing of it leaves the device. */

/** The models take a lot of memory: gone when nothing was asked for a while. */
const IDLE = 45_000
let worker: Worker | null = null
let count = 0
let idle: ReturnType<typeof setTimeout> | undefined
const asked = new Map<number, { resolve: (a: VoiceAnswer) => void; reject: (e: Error) => void }>()

function stop(err?: Error) {
  worker?.terminate()
  worker = null
  for (const { reject } of asked.values()) reject(err ?? new Error('stopped'))
  asked.clear()
}
function start() {
  const w = new Worker(new URL('./voices.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = ({ data }: MessageEvent<VoiceAnswer>) => {
    const job = asked.get(data.n)
    asked.delete(data.n)
    if (data.error) job?.reject(new Error(data.error))
    else job?.resolve(data)
    if (!asked.size) idle = setTimeout(() => stop(), IDLE)
  }
  w.onerror = (e) => stop(new Error(e.message))
  return w
}
type Without<T> = T extends unknown ? Omit<T, 'n'> : never
function ask(job: Without<VoiceJob>, give: Transferable[] = []) {
  clearTimeout(idle)
  worker ??= start()
  return new Promise<VoiceAnswer>((resolve, reject) => {
    const n = ++count
    asked.set(n, { resolve, reject })
    worker!.postMessage({ ...job, n }, give)
  })
}

let line: Promise<unknown> = Promise.resolve()
/** One recording after the other. */
const inLine = <T>(f: () => Promise<T>): Promise<T> => {
  const now = line.then(f)
  line = now.catch(() => {})
  return now
}

/** Who speaks when and what else is to be heard, and what each voice sounds like. `on`: false stops it. */
export const listenTo = (source: Blob | string, progress: (part: number) => boolean) =>
  inLine(async (): Promise<{ heard: Heard; prints: (Float32Array | null)[]; seconds: number } | null> => {
    let long = 0
    for await (const { sound, rate, to } of soundOf(source, { length: (s) => (long = s) })) {
      await ask({ sound, rate }, [sound.buffer])
      if (!progress(long ? Math.min(1, to / long) : 0)) return (stop(), null)
    }
    const { heard = { voices: [] }, prints = [], seconds = 0 } = await ask({ end: true })
    return { heard, prints, seconds }
  })

/** What the voices sound like that speak in these spans; null where it is too little. */
export const printsOf = (source: Blob | string, voices: Span[][]) =>
  inLine(async () => {
    const parts: { sound: Float32Array; rate: number }[][] = []
    for (const spans of voices) {
      const mine: { sound: Float32Array; rate: number }[] = []
      for (const s of spans) for await (const { sound, rate } of soundOf(source, { spans: [s] })) mine.push({ sound, rate })
      parts.push(mine)
    }
    return (await ask({ parts }, parts.flatMap((p) => p.map((x) => x.sound.buffer)))).prints ?? []
  })
