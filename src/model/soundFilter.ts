import { RATE } from './voiceFeatures'

/* Sound of any rate as the models of voices.worker.ts want it, piece by piece, and whether it came over a telephone. */

/** so many swings of the filter to each side */
const SWINGS = 12
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/** Makes RATE samples a second of `rate`, without what is too high for that. */
export class Resample {
  private rate: number
  private phases: Float32Array[]
  private half: number
  private kept: Float32Array
  /** the sample in the middle of the next one to come out, counted from the start of `kept`, and how far behind it (in parts of `phases`) */
  private at: number
  private phase = 0

  constructor(rate: number) {
    this.rate = rate
    const count = RATE / gcd(rate, RATE), cut = Math.min(1, RATE / rate) * 0.94
    this.half = Math.ceil(SWINGS / cut)
    this.phases = Array.from({ length: count }, (_, p) => {
      const taps = Float32Array.from({ length: this.half * 2 + 1 }, (_, i) => {
        const x = i - this.half - p / count, w = Math.abs(x) >= this.half ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * x) / this.half)
        return w * cut * (x === 0 ? 1 : Math.sin(Math.PI * x * cut) / (Math.PI * x * cut))
      })
      const sum = taps.reduce((a, b) => a + b, 0)
      return taps.map((t) => t / sum)
    })
    this.kept = new Float32Array(this.half)
    this.at = this.half
  }

  push(sound: Float32Array): Float32Array {
    if (this.rate === RATE) return sound
    const all = new Float32Array(this.kept.length + sound.length)
    all.set(this.kept)
    all.set(sound, this.kept.length)
    const out = new Float32Array(Math.max(0, Math.ceil(((all.length - this.half - this.at) * RATE) / this.rate) + 1)), { half } = this, count = this.phases.length, step = (this.rate * count) / RATE
    let n = 0
    while (this.at + half < all.length) {
      const taps = this.phases[this.phase]
      let sum = 0
      for (let i = 0, k = this.at - half; i < taps.length; i++, k++) sum += taps[i] * all[k]
      out[n++] = sum
      const next = this.phase + step
      this.at += Math.floor(next / count)
      this.phase = next % count
    }
    const over = Math.min(all.length, this.at - half)
    this.kept = all.slice(over)
    this.at -= over
    return out.subarray(0, n)
  }
  /** What is still in it. */
  end = () => this.push(new Float32Array(this.half + 1))
}

const SIZE = 1024
const COS = Float64Array.from({ length: SIZE }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE))
/** looked at twice a second, for the first minutes */
const EVERY = RATE / 2, MOST = 600
/**
 * A telephone lets nothing through above 3.4 kHz. Measured with eight calls and 23 other recordings: in
 * nine of ten moments of a call all that is higher is more than 36 dB quieter, in others at most 30.
 */
const QUIETER = -33
/** Whether all of it sounds like that. */
export class Telephone {
  private quieter: number[] = []
  private left = 0
  push(sound: Float32Array) {
    let at = this.left
    for (; at + SIZE <= sound.length && this.quieter.length < MOST; at += EVERY) {
      let low = 0, high = 0
      for (let k = 5; k < SIZE / 2; k += 5) {
        let re = 0, im = 0
        for (let i = 0; i < SIZE; i++) {
          const w = sound[at + i] * (0.5 - 0.5 * COS[i]), p = (k * i) % SIZE
          re += w * COS[p]
          im += w * COS[(p + SIZE / 4) % SIZE]
        }
        const hz = (k * RATE) / SIZE, much = re * re + im * im
        if (hz < 3600) low += much
        else if (hz > 4200) high += much
      }
      // silence says nothing
      if (low > 1) this.quieter.push(10 * Math.log10((high + 1e-9) / low))
    }
    this.left = Math.max(0, at - sound.length)
  }
  get narrow() {
    const all = [...this.quieter].sort((a, b) => a - b)
    return all.length >= 6 && all[Math.floor(all.length * 0.9)] < QUIETER
  }
}
