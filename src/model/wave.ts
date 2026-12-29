/* How loud a recording is, to draw it small: a few bars from its start to its end. */

export const WAVE_BARS = 36
/** Larger files are only listened to at some places: unpacked they would fill the memory of a phone. */
export const WAVE_MOST = 40_000_000

/** The bars of a sound, 0 to 100; the loudest part of it is 100. */
export function barsOf(sound: Float32Array, count = WAVE_BARS): number[] {
  const loud = Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * sound.length) / count), to = Math.max(from + 1, Math.floor(((i + 1) * sound.length) / count))
    let sum = 0
    for (let k = from; k < to; k++) sum += (sound[k] ?? 0) ** 2
    return Math.sqrt(sum / (to - from))
  })
  const most = Math.max(...loud)
  return loud.map((v) => (most > 0.0005 ? Math.round((v / most) * 100) : 0))
}

/** The bars of a large file, from eight places in each of them. */
export async function waveOfLarge(source: Blob | string): Promise<{ wave: number[]; seconds: number }> {
  const { loud, seconds } = await (await import('./videoWork')).soundAt(source, WAVE_BARS * 8)
  return { wave: barsOf(loud), seconds }
}

/** Unpacked at a low rate: enough for the bars, and a sixth of the memory. */
export async function waveOf(file: Blob): Promise<{ wave: number[]; seconds: number }> {
  const sound = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await file.arrayBuffer())
  return { wave: barsOf(sound.getChannelData(0)), seconds: Math.round(sound.duration * 10) / 10 }
}
