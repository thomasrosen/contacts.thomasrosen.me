import * as ort from 'onnxruntime-web/wasm'
import look from '@/assets/look.onnx?url'
import vectors from '@/assets/look-groups.bin?url'
import type { Seen } from './media'
import type { AutoKey } from './mediaLabels'
import groups from './photoGroups.json' with { type: 'json' }
import { packVector } from './photoVector'

/*
 * What is in a picture: a model turns it into 384 numbers, which lie close to those of a sentence
 * that fits it. The sentences are turned into numbers beforehand (scripts/photo-words.py), so
 * only the half of the model that looks at pictures is here. Runs in seeing.worker.ts.
 *
 * It only answers a few questions, each by which of the sentences for it fit best (photoGroups.json):
 * inside or outside, day or night, nature or city, are there people, is it a photo or a piece of paper.
 * Where the answer is unsure there is none. Measured on 2200 photos of COCO: people 99 of 100 right,
 * nature 99, inside and outside about 97, night about 90, city about 80.
 */

const SIDE = 224, WIDTH = 384
const MEAN = [0.48145466, 0.4578275, 0.40821073], STD = [0.26862954, 0.26130258, 0.27577711]

/** `photo`: how likely it is a photo of something; `else`: what it is most likely if it isn't. */
export type Look = { seen: Seen; labels: AutoKey[]; photo: number; else: 'document' | 'receipt' | 'poster' | 'map' | 'screen' | 'drawing' }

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

type Groups = typeof groups
const ORDER = Object.entries(groups).flatMap(([g, of]) => Object.keys(of).map((k) => `${g}.${k}`))
/** How sure each answer to a question is, all together 1. */
function answers<G extends keyof Groups>(group: G, print: Float32Array, data: Float32Array): Record<keyof Groups[G], number> {
  const keys = Object.keys(groups[group]), fits = keys.map((k) => 100 * fit(print, data, ORDER.indexOf(`${group}.${k}`) * WIDTH)), most = Math.max(...fits)
  const e = fits.map((f) => Math.exp(f - most)), all = e.reduce((a, b) => a + b, 0)
  return Object.fromEntries(keys.map((k, i) => [k, e[i] / all])) as Record<keyof Groups[G], number>
}

/** Below this it is no photo of something, but something flat: then it has no weather and no surroundings. */
const FLAT = 0.05
/** Below this nobody is on it, whatever looks like a head: of photos with somebody large 1 in 100 is, of those with animals two in three. */
const NOBODY = 0.15
function labelsOf(print: Float32Array, data: Float32Array, people: number): AutoKey[] {
  const out: AutoKey[] = [], { inside } = answers('place', print, data), light = answers('light', print, data), land = answers('land', print, data)
  if (inside > 0.7) out.push('inside')
  else if (inside < 0.3) {
    out.push('outside')
    if (light.night > 0.7) out.push('night')
    else if (light.night < 0.3) out.push('day')
    if (land.nature > 0.5) out.push('nature')
    else if (land.city > 0.7) out.push('city')
  }
  if (people > 0.8) out.push('people')
  return out
}

export async function lookAt(bitmap: ImageBitmap): Promise<Look> {
  const { model, data } = await start()
  const canvas = new OffscreenCanvas(SIDE, SIDE), ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const k = SIDE / Math.min(bitmap.width, bitmap.height), w = bitmap.width * k, h = bitmap.height * k
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (SIDE - w) / 2, (SIDE - h) / 2, w, h)
  const px = ctx.getImageData(0, 0, SIDE, SIDE).data, n = SIDE * SIDE, input = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) input[c * n + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c]
  const print = (await model.run({ [model.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIDE, SIDE]) }))[model.outputNames[0]].data as Float32Array

  // for each number whether it is above the middle of all photos: enough to tell what looks alike
  const middle = ORDER.length * WIDTH, bits = new Uint8Array(WIDTH / 8), off = print.map((v, i) => v - data[middle + i])
  for (let i = 0; i < WIDTH; i++) if (off[i] > 0) bits[i >> 3] |= 1 << (i & 7)
  const { people } = answers('people', print, data)
  const { photo, ...others } = answers('kind', print, data), [what] = (Object.entries(others) as [Look['else'], number][]).sort((a, b) => b[1] - a[1])[0]
  return {
    seen: { print: btoa(String.fromCharCode(...bits)), vector: packVector(off), ...(what === 'map' && photo < 0.5 ? { map: true } : {}), ...(people < NOBODY ? { nobody: true } : {}) },
    labels: photo < FLAT ? [] : labelsOf(print, data, people),
    photo,
    else: what,
  }
}
