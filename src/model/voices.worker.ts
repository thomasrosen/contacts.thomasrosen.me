import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { Heard } from './media'
import { Resample, Telephone } from './soundFilter'
import { EAR, EVERY, heardKinds, noises, type SoundKey } from './soundKinds'
import { BINS, pitches, RATE } from './voiceFeatures'
import { Listener, unit } from './voiceFind'
import { packTurns } from './voices'

/*
 * Listens to a recording beside the page (voiceScan.ts sends it, piece by piece). Three small models:
 * who speaks when (pyannote segmentation 3.0, MIT), what a voice sounds like (WeSpeaker CAM++, CC BY
 * 4.0) and what else is to be heard (CED-mini, Apache 2.0). No sound leaves the device for it.
 */

ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = { wasm }
ort.env.logLevel = 'error'

const loading = new Map<string, Promise<ort.InferenceSession>>()
function model(name: string, load: () => Promise<{ default: string }>) {
  let s = loading.get(name)
  if (!s) {
    s = load().then((m) => ort.InferenceSession.create(m.default, { executionProviders: ['wasm'], logSeverityLevel: 3 }))
    s.catch(() => loading.delete(name))
    loading.set(name, s)
  }
  return s
}
async function run(s: ort.InferenceSession, data: Float32Array, dims: number[]) {
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', data, dims) })
  return out[s.outputNames[0]].data as Float32Array
}
const hear = async (sound: Float32Array) => run(await model('speaks', () => import('@/assets/speaks.onnx?url')), sound, [1, 1, sound.length])
const print = async (sound: Float32Array) => {
  const seen = pitches(sound)
  return unit(await run(await model('voice', () => import('@/assets/voice.onnx?url')), seen, [1, seen.length / BINS, BINS]))
}
const kinds = async (sound: Float32Array) => heardKinds(await run(await model('sounds', () => import('@/assets/sounds.onnx?url')), sound, [1, sound.length]))

/** The recording that is being listened to. */
class Hearing {
  private listener = new Listener({ hear, print })
  private telephone = new Telephone()
  private resample?: { rate: number; by: Resample }
  private kinds: Record<SoundKey, number>[] = []
  private left = new Float32Array(0)
  private length = 0

  async push(sound: Float32Array, rate: number) {
    if (this.resample?.rate !== rate) this.resample = { rate, by: new Resample(rate) }
    await this.take(this.resample.by.push(sound))
  }
  private async take(sound: Float32Array, last = false) {
    this.length += sound.length
    this.telephone.push(sound)
    await this.listener.push(sound)
    const all = new Float32Array(this.left.length + sound.length)
    all.set(this.left)
    all.set(sound, this.left.length)
    const wide = EAR * RATE, step = EVERY * RATE
    let at = 0
    for (; at + wide <= all.length || (last && (at === 0 ? !this.kinds.length : at + step < all.length)); at += step) {
      const part = new Float32Array(wide)
      part.set(all.subarray(at, at + wide))
      this.kinds.push(await kinds(part))
    }
    this.left = all.slice(at)
  }
  async end(): Promise<{ heard: Heard; prints: (Float32Array | null)[]; seconds: number }> {
    if (this.resample) await this.take(this.resample.by.end(), true)
    const seconds = this.length / RATE, { turns, prints } = await this.listener.finish(), found = noises(this.kinds, seconds)
    return {
      heard: { voices: packTurns(turns), ...(found.length ? { noises: found.map((n) => [n.kind, Math.round(n.from * 10), Math.round(n.to * 10)]) } : {}), ...(this.telephone.narrow ? { narrow: true } : {}) },
      prints,
      seconds,
    }
  }
}

/** Pieces of one recording after the other, then `end`; or `parts`: what the voices in these sound like, each together. */
export type VoiceJob = { n: number } & ({ sound: Float32Array; rate: number } | { end: true } | { parts: { sound: Float32Array; rate: number }[][] })
export type VoiceAnswer = { n: number; heard?: Heard; seconds?: number; /** one for each of the voices */ prints?: (Float32Array | null)[]; error?: string }

/** of parts that belong to the same voice */
async function printOf(parts: { sound: Float32Array; rate: number }[]) {
  let sum: Float32Array | null = null
  for (const { sound, rate } of parts) {
    const by = new Resample(rate), a = by.push(sound), b = by.end(), all = new Float32Array(a.length + b.length)
    all.set(a)
    all.set(b, a.length)
    if (all.length < RATE) continue
    const one = await print(all)
    sum = sum ? sum.map((x, i) => x + one[i]) : one
  }
  return sum && unit(sum)
}

let hearing: Hearing | null = null
self.onmessage = async ({ data }: MessageEvent<VoiceJob>) => {
  const { n } = data
  let answer: VoiceAnswer = { n }
  try {
    if ('sound' in data) await (hearing ??= new Hearing()).push(data.sound, data.rate)
    else if ('parts' in data) {
      const prints = []
      for (const p of data.parts) prints.push(await printOf(p))
      answer = { n, prints }
    } else {
      const done = await (hearing ?? new Hearing()).end()
      hearing = null
      answer = { n, ...done }
    }
  } catch (err) {
    hearing = null
    answer = { n, error: String(err) }
  }
  self.postMessage(answer)
}
