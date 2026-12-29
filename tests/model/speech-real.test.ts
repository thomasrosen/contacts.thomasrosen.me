import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { Speech, speechModels } from '../../src/archive/speech'
import { wordsToParts } from '../../src/model/aiTasks'

/*
 * The real models on this computer, 600 MB each: only with SPEECH=<folder to load them into>, after
 * `npx vite build --config vite.archive.ts` (.github/workflows/speech.yml, on Macs with both kinds of chips, Windows and Linux).
 */

const folder = process.env.SPEECH, bundle = join(process.cwd(), 'dist-archive/contacts-archiv.mjs')
const SAMPLE = 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0/test_wavs/de.wav'

it.skipIf(!folder).each(speechModels().map((m) => m.id))('%s writes down what is said', { timeout: 15 * 60_000 }, async (model) => {
  expect(existsSync(bundle)).toBe(true)
  // that is what it starts its own process with
  process.argv[1] = bundle
  const file = new Int16Array(await (await fetch(SAMPLE)).arrayBuffer(), 44), rate = 22_050
  const sound = Int16Array.from({ length: Math.floor((file.length / rate) * 16_000) }, (_, i) => file[Math.floor((i * rate) / 16_000)]).buffer
  const speech = await new Promise<Speech>((resolve, reject) => {
    const s: Speech = new Speech(folder!, model, () => (s.ready() ? resolve(s) : s.status().state === 'failed' && reject(new Error('Not loaded'))))
    if (s.ready()) resolve(s)
  })
  try {
    const took: number[] = []
    let words: { word: string; start: number; end: number }[] = []
    // the first one waits for the model
    for (let i = 0; i < 3; i++) {
      const t = Date.now()
      words = (await speech.hear(sound, i ? 'de' : undefined)).words
      took.push(Date.now() - t)
    }
    console.log(JSON.stringify({ on: `${process.platform}-${process.arch}`, model, seconds: sound.byteLength / 32_000, took, text: wordsToParts(words).map((p) => p.text).join(' | '), words: words.map((w) => `${w.word} ${w.start.toFixed(2)}`).join(' ') }, null, 1))
    // next to nothing must not end it
    expect((await speech.hear(new ArrayBuffer(0))).words).toBeInstanceOf(Array)
    expect(words.length).toBeGreaterThan(3)
    expect(words.every((w, i) => !i || w.start >= words[i - 1].start)).toBe(true)
    expect(words.at(-1)!.end).toBeLessThan(sound.byteLength / 32_000 + 1)
  } finally {
    speech.stop()
  }
})
