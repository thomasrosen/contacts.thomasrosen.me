import { ALL_FORMATS, AudioSampleSink, BlobSource, Input, UrlSource } from 'mediabunny'
import type { Span } from './voices'

/*
 * The sound of a recording or video, piece by piece, unpacked by the browser: hours of it never have
 * to be in memory at once, and of a video on the server only what is needed is loaded.
 */

export type Piece = { sound: Float32Array; rate: number; /** second it ends at */ to: number }
/** seconds in one piece */
const LONG = 5
/** what the browser can only unpack as a whole must be smaller than this */
const WHOLE_MOST = 60_000_000

/** All of it, or only these spans. Nothing comes when there is no sound. `length`: told once it is known. */
export async function* soundOf(source: Blob | string, { spans, length }: { spans?: Span[]; length?: (seconds: number) => void } = {}): AsyncGenerator<Piece> {
  const input = new Input({ formats: ALL_FORMATS, source: typeof source === 'string' ? new UrlSource(source, { getRetryDelay: (n) => (n < 3 ? 2 : null) }) : new BlobSource(source) })
  try {
    // some formats only the browser itself knows
    const track = (await input.canRead()) ? await input.getPrimaryAudioTrack() : undefined
    if (track === null) return
    if (!track || !(await track.canDecode())) return yield* whole(source, spans, length)
    const start = await track.getFirstTimestamp(), sink = new AudioSampleSink(track)
    length?.((await track.computeDuration()) - start)
    for (const s of spans ?? [undefined]) {
      let parts: Float32Array[] = [], n = 0, rate = 0, to = 0
      const piece = (): Piece => {
        const sound = new Float32Array(n)
        let at = 0
        for (const p of parts) {
          sound.set(p, at)
          at += p.length
        }
        parts = []
        n = 0
        return { sound, rate, to: to - start }
      }
      for await (const sample of sink.samples(...(s ? ([start + s.from, start + s.to] as const) : []))) {
        try {
          if (n && (sample.sampleRate !== rate || n >= LONG * rate)) yield piece()
          rate = sample.sampleRate
          to = sample.timestamp + sample.duration
          const one = new Float32Array(sample.numberOfFrames)
          for (let c = 0; c < sample.numberOfChannels; c++) {
            const channel = new Float32Array(sample.numberOfFrames)
            sample.copyTo(channel, { planeIndex: c, format: 'f32-planar' })
            for (let i = 0; i < one.length; i++) one[i] += channel[i] / sample.numberOfChannels
          }
          parts.push(one)
          n += one.length
        } finally {
          sample.close()
        }
      }
      if (n) yield piece()
    }
  } finally {
    input.dispose()
  }
}

async function* whole(source: Blob | string, spans?: Span[], length?: (seconds: number) => void): AsyncGenerator<Piece> {
  const file = typeof source === 'string' ? await (await fetch(source)).blob() : source
  if (file.size > WHOLE_MOST) throw new Error('This browser cannot read the sound')
  const { decode, RATE: rate } = await import('./aiSound'), sound = await decode(file), end = sound.length / rate
  length?.(end)
  for (const { from, to } of spans ?? [{ from: 0, to: end }])
    for (let at = from; at < Math.min(to, end); at += LONG) {
      const until = Math.min(at + LONG, to, end)
      yield { sound: sound.slice(Math.round(at * rate), Math.round(until * rate)), rate, to: until }
    }
}
