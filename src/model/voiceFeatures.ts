/*
 * What the model for voices (voices.worker.ts) sees of a sound: how loud each of 80 pitches is, a
 * hundred times a second. Exactly as the program Kaldi does it, because the model learned from that.
 */

export const RATE = 16_000
export const BINS = 80
const WIDE = 400, STEP = 160, FFT = 512
const mel = (hz: number) => 1127 * Math.log(1 + hz / 700)

const WINDOW = Float32Array.from({ length: WIDE }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (WIDE - 1)))
/** For each pitch: the first place of the spectrum it hears, and how much of it and the next ones. */
const PITCHES = (() => {
  const low = mel(20), each = (mel(RATE / 2) - low) / (BINS + 1)
  return Array.from({ length: BINS }, (_, b) => {
    const left = low + b * each, weights: number[] = []
    let first = 0
    for (let i = 0; i < FFT / 2; i++) {
      const m = mel((i * RATE) / FFT)
      if (m <= left || m >= left + 2 * each) continue
      if (!weights.length) first = i
      weights.push(m <= left + each ? (m - left) / each : (left + 2 * each - m) / each)
    }
    return { first, weights: Float32Array.from(weights) }
  })
})()

const COS = Float32Array.from({ length: FFT / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / FFT)), SIN = Float32Array.from({ length: FFT / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / FFT))
const TURNED = Uint16Array.from({ length: FFT }, (_, i) => {
  let out = 0
  for (let bit = 1, x = i; bit < FFT; bit <<= 1, x >>= 1) out = (out << 1) | (x & 1)
  return out
})
/** Fourier transform in place; what goes in is already in the order of `TURNED`. */
function fourier(re: Float32Array, im: Float32Array) {
  for (let size = 2; size <= FFT; size *= 2) {
    const half = size / 2, skip = FFT / size
    for (let from = 0; from < FFT; from += size)
      for (let i = 0; i < half; i++) {
        const c = COS[i * skip], s = SIN[i * skip], a = from + i, b = a + half
        const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c
        re[b] = re[a] - x
        im[b] = im[a] - y
        re[a] += x
        im[a] += y
      }
  }
}

export const framesOf = (length: number) => (length < WIDE ? 0 : 1 + Math.floor((length - WIDE) / STEP))

/** `sound` from -1 to 1. BINS numbers for each frame, the average of each pitch taken out. */
export function pitches(sound: Float32Array): Float32Array {
  const frames = framesOf(sound.length), out = new Float32Array(frames * BINS)
  const re = new Float32Array(FFT), im = new Float32Array(FFT), part = new Float32Array(FFT), sums = new Float64Array(BINS)
  for (let f = 0; f < frames; f++) {
    const at = f * STEP
    let mean = 0
    for (let i = 0; i < WIDE; i++) mean += sound[at + i]
    mean /= WIDE
    for (let i = 0; i < WIDE; i++) {
      const now = sound[at + i] - mean, before = i ? sound[at + i - 1] - mean : now
      // the model was made for numbers of 16 bits
      part[i] = (now - 0.97 * before) * WINDOW[i] * 32768
    }
    for (let i = 0; i < FFT; i++) re[i] = part[TURNED[i]]
    im.fill(0)
    fourier(re, im)
    for (let b = 0; b < BINS; b++) {
      const { first, weights } = PITCHES[b]
      let sum = 0
      for (let i = 0; i < weights.length; i++) sum += weights[i] * (re[first + i] ** 2 + im[first + i] ** 2)
      const v = Math.log(Math.max(sum, 1.1920929e-7))
      out[f * BINS + b] = v
      sums[b] += v
    }
  }
  for (let b = 0; b < BINS; b++) sums[b] /= frames || 1
  for (let i = 0; i < out.length; i++) out[i] -= sums[i % BINS]
  return out
}
