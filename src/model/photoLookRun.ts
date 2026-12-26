import * as ort from 'onnxruntime-web/wasm'
import look from '@/assets/look.onnx?url'
import vectors from '@/assets/look-words.bin?url'
import type { Seen } from './media'
import words from './photoWords.json' with { type: 'json' }

/*
 * What is in a picture: a model turns it into 384 numbers, which lie close to those of a sentence
 * that fits it. The sentences are turned into numbers beforehand (scripts/photo-words.py), so
 * only the half of the model that looks at pictures is here. Runs in seeing.worker.ts.
 */

const SIDE = 224, WIDTH = 384
const MEAN = [0.48145466, 0.4578275, 0.40821073], STD = [0.26862954, 0.26130258, 0.27577711]
/**
 * A word counts when it fits this much better than it does on ordinary photos (in standard
 * deviations), and has this share among all words. Measured on 1800 photos of COCO: 78 of 100
 * words were right, and 44 of 100 bigger things were found.
 */
const BETTER = 2.5, SHARE = 0.02
/** Words fit nearly everything a little; so much of it is taken off. */
const USUAL = 0.3

let loading: Promise<{ model: ort.InferenceSession; data: Float32Array }> | null = null
const start = () =>
  (loading ??= Promise.all([
    // the weights are bytes in the file and numbers in memory: much faster than calculating with bytes
    ort.InferenceSession.create(look, { executionProviders: ['wasm'], logSeverityLevel: 3, extra: { session: { disable_quant_qdq: '1' } } }),
    fetch(vectors).then(async (r) => {
      if (!r.ok) throw new Error(`words: ${r.status}`)
      return new Float32Array(await r.arrayBuffer())
    }),
  ])
    .then(([model, data]) => ({ model, data }))
    .catch((err) => {
      loading = null
      throw err
    }))

/** `from`: where the vector begins in the file. */
const fit = (print: Float32Array, data: Float32Array, from: number) => {
  let sum = 0
  for (let i = 0; i < WIDTH; i++) sum += print[i] * data[from + i]
  return sum
}

export async function lookAt(bitmap: ImageBitmap): Promise<Seen> {
  const { model, data } = await start()
  const canvas = new OffscreenCanvas(SIDE, SIDE), ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const k = SIDE / Math.min(bitmap.width, bitmap.height), w = bitmap.width * k, h = bitmap.height * k
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (SIDE - w) / 2, (SIDE - h) / 2, w, h)
  const px = ctx.getImageData(0, 0, SIDE, SIDE).data, n = SIDE * SIDE, input = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[c * n + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c]
  const print = (await model.run({ [model.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIDE, SIDE]) }))[model.outputNames[0]].data as Float32Array

  const row = WIDTH + 2, end = words.length * row
  const fits = words.map((_, i) => {
    const usual = data[i * row], s = fit(print, data, i * row + 2)
    return { i, better: (s - usual) / data[i * row + 1], e: Math.exp(100 * (s - USUAL * usual)) }
  })
  const all = fits.reduce((sum, f) => sum + f.e, 0)
  const found = fits.filter((f) => f.better > BETTER && f.e / all > SHARE).sort((a, b) => b.e - a.e)

  // for each number whether it is above the middle of all photos: enough to tell what looks alike
  const bits = new Uint8Array(WIDTH / 8)
  for (let i = 0; i < WIDTH; i++) if (print[i] > data[end + 2 * WIDTH + i]) bits[i >> 3] |= 1 << (i & 7)
  return { words: found.map((f) => words[f.i][0] as string), inside: fit(print, data, end) > fit(print, data, end + WIDTH), print: btoa(String.fromCharCode(...bits)) }
}
