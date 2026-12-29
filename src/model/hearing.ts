import { askWorker } from './askWorker'
import type { VoiceAnswer, VoiceJob } from './voices.worker'
import type { Heard } from './media'
import { soundOf } from './soundStream'
import type { Span } from './voices'

/* The worker that listens to recordings (voices.worker.ts), and how it gets their sound. Nothing of it leaves the device. */

const { ask, stop } = askWorker<VoiceJob, VoiceAnswer>(() => new Worker(new URL('./voices.worker.ts', import.meta.url), { type: 'module' }))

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
