/*
 * Sound for Whisper (see ai.ts): 16,000 numbers a second, in pieces of at most half a minute, cut
 * where nobody speaks.
 */

export const RATE = 16_000
/** Whisper listens to half a minute at a time */
const MAX = 30 * RATE
const MIN = 15 * RATE
const WINDOW = RATE / 5
/** quieter than this is silence (of 1) */
export const SILENT = 0.003

/** Any recording the browser can play, as one channel. */
export async function decode(file: Blob): Promise<Float32Array> {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer())
  const out = audio.getChannelData(0)
  for (let c = 1; c < audio.numberOfChannels; c++) {
    const other = audio.getChannelData(c)
    for (let i = 0; i < out.length; i++) out[i] += (other[i] - out[i]) / (c + 1)
  }
  return out
}

export const loudness = (s: Float32Array, from: number, to: number) => {
  let sum = 0
  for (let i = from; i < to; i++) sum += s[i] * s[i]
  return Math.sqrt(sum / Math.max(1, to - from))
}

/** Where to cut: [from, to) of every piece in which there is something to hear. */
export function pieces(sound: Float32Array): [number, number][] {
  const out: [number, number][] = []
  for (let from = 0; from < sound.length; ) {
    let to = sound.length
    if (to - from > MAX) {
      let quiet = Infinity
      for (let at = from + MIN; at + WINDOW <= from + MAX; at += WINDOW / 2) {
        const l = loudness(sound, at, at + WINDOW)
        // the last of equally quiet ones: fewer pieces
        if (l <= quiet) {
          quiet = l
          to = at + WINDOW / 2
        }
      }
    }
    let loud = 0
    for (let at = from; at < to; at += WINDOW) loud = Math.max(loud, loudness(sound, at, Math.min(at + WINDOW, to)))
    if (loud > SILENT) out.push([from, to])
    from = to
  }
  return out
}

/** A WAV file (16 bit, one channel). */
export function wav(sound: Float32Array): Blob {
  const data = new DataView(new ArrayBuffer(44 + sound.length * 2))
  const word = (at: number, s: string) => [...s].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)))
  word(0, 'RIFF')
  data.setUint32(4, 36 + sound.length * 2, true)
  word(8, 'WAVEfmt ')
  data.setUint32(16, 16, true)
  data.setUint16(20, 1, true)
  data.setUint16(22, 1, true)
  data.setUint32(24, RATE, true)
  data.setUint32(28, RATE * 2, true)
  data.setUint16(32, 2, true)
  data.setUint16(34, 16, true)
  word(36, 'data')
  data.setUint32(40, sound.length * 2, true)
  sound.forEach((x, i) => data.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true))
  return new Blob([data.buffer], { type: 'audio/wav' })
}
